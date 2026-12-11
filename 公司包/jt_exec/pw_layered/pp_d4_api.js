/**
 * D4 第二通道交叉验证（DF-01 / DF-02 提单前置）
 *
 * 目的：UI 新增受联动限制（W70→仅370 / W80→仅360），但存量里存在 67 条非法组合。
 *       若 API 直调 addOrUpdate 能成功写入非法组合 → 证明「UI 限制、后端不校验」，
 *       DF-01 定性为「前后端校验不一致（后端缺校验）」，且可解释存量来源。
 *
 * 提交 5 个样本（各自独立日期窗，防判重）：
 *   S1 合法基准     W70 + 370  → 期望 200
 *   S2 合法基准     W80 + 360  → 期望 200
 *   S3 非法组合     W80 + 370  → 关键观测点
 *   S4 非法组合     W70 + 360  → 关键观测点
 *   S5 未文档化第三值 W80 + 380 → 期望被拒（或证明 380 后端可收）
 *
 * 判定纪律：只有 code==200 且后续 getPageList 能查到（真落库）才算「后端放行」；
 *           仅 code==200 但查不到 = 假成功，不计入放行。
 */
const { chromium } = require('playwright');
const fs = require('fs');
const GW = 'http://gateway-ll.test.ztoeco.com';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const OUT = { at: new Date().toISOString(), steps: [], results: [] };

async function call(page, path, body, token) {
  return page.evaluate(async ({ u, b, t }) => {
    const r = await fetch(u, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: t, authtoken: t, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' },
      body: JSON.stringify(b)
    });
    return await r.text();
  }, { u: GW + path, b: body, t: token });
}
const getToken = page => page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));

const DAY = 86400000;
const BASE = 2139000000000; // 2037-10 起，远离所有既有造数窗
// 每个样本独立窗，互不重叠
const WIN = i => ({ st: BASE + i * 40 * DAY, en: BASE + i * 40 * DAY + 10 * DAY });
function mkQuote(o) {
  const { st, en } = WIN(o.winIdx);
  const fmt = x => new Date(x).toISOString().slice(0, 10);
  const FLOW_NAME = { 360: '总部收业务仓', 370: '总部收操作仓', 380: '总部付操作仓' };
  return {
    quoteName: o.name,
    costCode: o.costCode,
    costName: o.costCode === 'W70' ? '流量管理费' : '业务管理费',
    settFlow: o.settFlow,
    settFlowName: FLOW_NAME[o.settFlow] || ('UNKNOWN_' + o.settFlow),
    specialAttributes: null,
    customerCode: null, customerName: null,
    businessWhCode: null, businessWhName: null,
    operateWhCode: null, operateWhName: null,
    startDate: st, endDate: en,
    dateRange: fmt(st) + ' 至 ' + fmt(en),
    detailModel: 'TIER', menuCode: 301,
    quoteDetailList: [{ beginValue: 0, endValue: 100, unitPrice: 1.5, orderIndex: 1, detailModel: 'TIER' }],
    remark: 'D4 通道交叉'
  };
}

const CASES = [
  { id: 'S1', name: 'D4S1_合法_W70_370', costCode: 'W70', settFlow: 370, expect: 'legal', winIdx: 1 },
  { id: 'S2', name: 'D4S2_合法_W80_360', costCode: 'W80', settFlow: 360, expect: 'legal', winIdx: 2 },
  { id: 'S3', name: 'D4S3_非法_W80_370', costCode: 'W80', settFlow: 370, expect: 'ILLEGAL_UI', winIdx: 3 },
  { id: 'S4', name: 'D4S4_非法_W70_360', costCode: 'W70', settFlow: 360, expect: 'ILLEGAL_UI', winIdx: 4 },
  { id: 'S5', name: 'D4S5_第三值_W80_380', costCode: 'W80', settFlow: 380, expect: 'THIRD_VALUE', winIdx: 5 },
  { id: 'S6', name: 'D4S6_第三值_W70_380', costCode: 'W70', settFlow: 380, expect: 'THIRD_VALUE', winIdx: 6 },
];

(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335', { timeout: 15000 });
  const ctx = browser.contexts()[0];
  // 优先复用已打开的 platformPrice 页（保证 token 与租户态一致）
  let page = ctx.pages().reverse().find(p => p.url().includes('platformPrice'));
  if (!page) page = await ctx.newPage();
  if (!page.url().includes('platformPrice')) {
    await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await sleep(8000);
  }
  const token = await getToken(page);
  if (!token) { console.error('NO_TOKEN'); process.exit(2); }
  console.log('token 已取, 长度', token.length);

  for (const c of CASES) {
    const body = mkQuote({ name: c.name, costCode: c.costCode, settFlow: c.settFlow, winIdx: c.winIdx });
    let res = { id: c.id, name: c.name, sent: { costCode: c.costCode, settFlow: c.settFlow }, expect: c.expect };
    let txt = '';
    try {
      txt = await call(page, '/phecda/api/cwbms/quotePlatformFee/addOrUpdate', body, token);
      const j = JSON.parse(txt);
      res.respCode = j.code;
      res.respMsg = j.message;
      res.respStatus = j.status;
      res.newId = j.data;
      res.accepted = j.code === '200' && j.status === true;
      // 真落库校验：按 id 查回
      if (res.accepted && j.data) {
        await sleep(1500);
        const q = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/getPageList',
          { page: 1, pageSize: 10, quoteName: c.name }, token));
        const rows = (q.data && (q.data.items || q.data.list || q.data.records || [])) || [];
        const hit = rows.find(r => r.quoteName === c.name);
        res.persisted = !!hit;
        if (hit) { res.persistedId = hit.id; res.persistedCode = hit.quoteCode; res.persistedFlow = hit.settFlow; res.persistedFlowName = hit.settFlowName; }
      }
    } catch (e) {
      res.error = e.message.slice(0, 200);
      res.raw = String(txt).slice(0, 300);
    }
    OUT.results.push(res);
    console.log(`\n[${c.id}] ${c.costCode}+${c.settFlow} (${c.expect})`);
    console.log(`  resp: code=${res.respCode} status=${res.respStatus} msg=${res.respMsg} id=${res.newId}`);
    console.log(`  accepted=${res.accepted} persisted=${res.persisted} ${res.persistedCode || ''} flow=${res.persistedFlow}/${res.persistedFlowName}`);
    if (res.error) console.log(`  ERR: ${res.error}\n  RAW: ${res.raw}`);
  }

  // 汇总判定
  console.log('\n\n================ D4 判定汇总 ================');
  const g = id => OUT.results.find(r => r.id === id) || {};
  const verdict = (r) => {
    if (!r.respCode) return '无响应(通道不可用)';
    if (r.accepted && r.persisted) return '✅ 后端放行且已落库';
    if (r.accepted && !r.persisted) return '⚠️ 返回成功但未落库(假成功)';
    return '🚫 后端拒绝 code=' + r.respCode;
  };
  OUT.results.forEach(r => console.log(`  ${r.id} ${r.name.padEnd(22)} ${verdict(r)}  msg=${r.respMsg || ''}`));

  const illegalAccepted = ['S3', 'S4'].filter(id => { const r = g(id); return r.accepted && r.persisted; });
  const thirdAccepted = ['S5', 'S6'].filter(id => { const r = g(id); return r.accepted && r.persisted; });
  OUT.conclusion = {
    legalBaselineOK: ['S1', 'S2'].every(id => { const r = g(id); return r.accepted && r.persisted; }),
    illegalAcceptedByApi: illegalAccepted,
    thirdValueAcceptedByApi: thirdAccepted,
  };
  console.log(`\n  合法基准两条均成功=${OUT.conclusion.legalBaselineOK}（基准有效性）`);
  console.log(`  非法组合被 API 放行=${JSON.stringify(illegalAccepted)} → ${illegalAccepted.length ? '后端不校验联动，DF-01 成立' : '后端也拦，DF-01 不成立(存量另有来源)'}`);
  console.log(`  第三值 380 被 API 放行=${JSON.stringify(thirdAccepted)}`);

  fs.writeFileSync('/tmp/pp_d4_api.json', JSON.stringify(OUT, null, 2));
  console.log('\n已写 /tmp/pp_d4_api.json');
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

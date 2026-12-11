/**
 * D4d 第三值 380 专项（DF-02 判定）
 *
 * 背景：D4c 中 S5/S6 因机构态自动漂移到「武汉直营仓」被跳过（skip 而非拒绝）。
 *      这是本轮新发现的工具层现象：会话机构会在若干个请求后自行漂移，
 *      必须每个样本前重新校验并恢复，否则会把「机构不对」误记成「后端拒绝」。
 *
 * 做法：每个样本前若机构非总部 → 自动调 pj_org_9335.js 切回总部 → 复验 → 再发请求。
 *       每样本最多恢复 2 次。
 */
const { chromium } = require('playwright');
const fs = require('fs');
const { execSync } = require('child_process');
const path = require('path');
const GW = 'http://gateway-ll.test.ztoeco.com';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const OUT = { at: new Date().toISOString(), results: [], orgTrail: [] };

async function call(page, p, body, token) {
  return page.evaluate(async ({ u, b, t }) => {
    const r = await fetch(u, { method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: t, authtoken: t, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' },
      body: JSON.stringify(b) });
    return await r.text();
  }, { u: GW + p, b: body, t: token });
}
const getToken = page => page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
async function orgNow(page, token, tag) {
  try {
    const j = JSON.parse(await call(page, '/uas/user/queryDetailInfo', { containsOrg: true }, token));
    const org = j.data && j.data.currentOrgName;
    OUT.orgTrail.push({ tag, org, at: new Date().toISOString() });
    return org;
  } catch (e) { return null; }
}
async function backToHQ(page, token, tag) {
  for (let i = 0; i < 2; i++) {
    const org = await orgNow(page, token, `${tag}-check${i}`);
    if (org === '总部') return true;
    console.log(`    机构=${org}，第 ${i + 1} 次切回总部…`);
    try {
      execSync(`node "${path.join(__dirname, 'pj_org_9335.js')}" switch 总部`, { encoding: 'utf8', timeout: 120000 });
    } catch (e) { console.log('    切换命令失败:', e.message.slice(0, 80)); }
    await sleep(6000);
  }
  return (await orgNow(page, token, `${tag}-final`)) === '总部';
}

const DAY = 86400000, BASE = 2163000000000; // 2038-07 起
const WIN = i => ({ st: BASE + i * 40 * DAY, en: BASE + i * 40 * DAY + 10 * DAY });
function mk(o) {
  const { st, en } = WIN(o.winIdx);
  const fmt = x => new Date(x).toISOString().slice(0, 10);
  const FN = { 360: '总部收业务仓', 370: '总部收操作仓', 380: '总部付操作仓' };
  return { quoteName: o.name, costCode: o.costCode,
    costName: o.costCode === 'W70' ? '流量管理费' : '业务管理费',
    settFlow: o.settFlow, settFlowName: FN[o.settFlow],
    specialAttributes: null, customerCode: null, customerName: null,
    businessWhCode: null, businessWhName: null, operateWhCode: null, operateWhName: null,
    startDate: st, endDate: en, dateRange: fmt(st) + ' 至 ' + fmt(en),
    detailModel: 'TIER', menuCode: 301,
    quoteDetailList: [{ beginValue: 0, endValue: 100, unitPrice: 1.5, orderIndex: 1, detailModel: 'TIER' }],
    remark: 'D4d 380专项' };
}

const CASES = [
  { id: 'T1', name: 'D4dT1_380_W80', costCode: 'W80', settFlow: 380, winIdx: 31 },
  { id: 'T2', name: 'D4dT2_380_W70', costCode: 'W70', settFlow: 380, winIdx: 32 },
  { id: 'T3', name: 'D4dT3_控制_合法_W80_360', costCode: 'W80', settFlow: 360, winIdx: 33 },
];

(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335', { timeout: 15000 });
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await sleep(12000);
  const token = await getToken(page);
  if (!token) { console.error('NO_TOKEN'); process.exit(2); }
  console.log('token', token.length, '| 起始机构', await orgNow(page, token, 'init'));

  for (const c of CASES) {
    const r = { id: c.id, name: c.name, combo: `${c.costCode}+${c.settFlow}` };
    const ready = await backToHQ(page, token, c.id);
    r.orgReady = ready;
    if (!ready) { r.skipped = '机构无法恢复总部'; OUT.results.push(r); console.log(`  [${c.id}] 跳过：机构无法恢复`); continue; }

    const txt = await call(page, '/phecda/api/cwbms/quotePlatformFee/addOrUpdate',
      mk({ name: c.name, costCode: c.costCode, settFlow: c.settFlow, winIdx: c.winIdx }), token);
    let j = {}; try { j = JSON.parse(txt); } catch (_) {}
    r.code = j.code; r.status = j.status; r.msg = j.message; r.newId = j.data;
    r.accepted = j.code === '200' && j.status === true;
    r.rawHead = String(txt).slice(0, 260);

    if (r.accepted && j.data) {
      await sleep(1500);
      const q = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 10, quoteName: c.name }, token));
      const rows = (q.data && (q.data.items || q.data.list || q.data.records || [])) || [];
      const hit = rows.find(x => x.quoteName === c.name);
      r.persisted = !!hit;
      if (hit) { r.persistedCode = hit.quoteCode; r.persistedFlow = hit.settFlow; r.persistedFlowName = hit.settFlowName; }
    }
    r.orgAfter = await orgNow(page, token, c.id + '-after');
    OUT.results.push(r);
    console.log(`  [${c.id}] ${r.combo} → code=${r.code} status=${r.status} accepted=${r.accepted} persisted=${r.persisted} ${r.persistedCode || ''} flow=${r.persistedFlow || '-'} | msg=${r.msg || ''}`);
    if (r.code === undefined || (r.msg && /只允许登录机构/.test(r.msg))) console.log(`     RAW: ${r.rawHead}`);
    await sleep(1000);
  }

  console.log('\n================ D4d 判定（380 第三值） ================');
  const g = id => OUT.results.find(r => r.id === id) || {};
  const t1 = g('T1'), t2 = g('T2'), t3 = g('T3');
  const acc380 = [t1, t2].filter(x => x.accepted && x.persisted);
  console.log(`  控制组 T3 合法 W80+360: accepted=${t3.accepted} persisted=${t3.persisted}  ${t3.accepted && t3.persisted ? '✅ 基准有效' : '⚠️ 基准无效'}`);
  console.log(`  380 组合: T1(W80+380) accepted=${t1.accepted} msg=${t1.msg || '-'}`);
  console.log(`            T2(W70+380) accepted=${t2.accepted} msg=${t2.msg || '-'}`);
  OUT.conclusion = { controlOK: !!(t3.accepted && t3.persisted), acc380: acc380.map(x => x.id) };
  if (OUT.conclusion.controlOK) {
    console.log(`  ⇒ DF-02 ${acc380.length ? '成立：380 第三值可被 API 写入（未文档化的第 3 个枚举值）' : '不成立：后端拒绝 380'}`);
  } else {
    console.log('  ⇒ 基准无效，本轮不作结论');
  }

  fs.writeFileSync('/tmp/pp_d4d_380.json', JSON.stringify(OUT, null, 2));
  console.log('\n已写 /tmp/pp_d4d_380.json');
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

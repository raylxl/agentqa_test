/**
 * D4c 通道交叉验证（修正版：总部视角，逐请求校验机构态）
 *
 * 前两轮教训：
 *   - D4 首轮：S1/S2 成功、S3~S6 被「只允许总部」拒 → 误以为后端拦非法组合
 *   - D4b 对照组：合法组合也被同样的文案拒 → 证明是机构态漂移（武汉直营仓），与组合无关
 *   ⇒ 铁律：每次发请求前必须先读机构态，非「总部」即中止；失败原因必须回读机构态佐证
 *
 * 本轮：先确认总部 → 每个样本前后各读一次机构态 → 覆盖 4 种组合 + 第三值
 */
const { chromium } = require('playwright');
const fs = require('fs');
const GW = 'http://gateway-ll.test.ztoeco.com';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const OUT = { at: new Date().toISOString(), results: [], orgTrail: [] };

async function call(page, path, body, token) {
  return page.evaluate(async ({ u, b, t }) => {
    const r = await fetch(u, { method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: t, authtoken: t, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' },
      body: JSON.stringify(b) });
    return await r.text();
  }, { u: GW + path, b: body, t: token });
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

const DAY = 86400000, BASE = 2155000000000; // 2038-04 起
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
    remark: 'D4c 总部视角' };
}

const CASES = [
  { id: 'S1', name: 'D4cS1_基准_W70_370', costCode: 'W70', settFlow: 370, kind: '合法基准', winIdx: 21 },
  { id: 'S2', name: 'D4cS2_基准_W80_360', costCode: 'W80', settFlow: 360, kind: '合法基准', winIdx: 22 },
  { id: 'S3', name: 'D4cS3_非法_W80_370', costCode: 'W80', settFlow: 370, kind: 'UI不可达组合', winIdx: 23 },
  { id: 'S4', name: 'D4cS4_非法_W70_360', costCode: 'W70', settFlow: 360, kind: 'UI不可达组合', winIdx: 24 },
  { id: 'S5', name: 'D4cS5_第三值_W80_380', costCode: 'W80', settFlow: 380, kind: '未文档化第三值', winIdx: 25 },
  { id: 'S6', name: 'D4cS6_第三值_W70_380', costCode: 'W70', settFlow: 380, kind: '未文档化第三值', winIdx: 26 },
];

(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335', { timeout: 15000 });
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await sleep(12000);  // 等 SPALogin/机构态完全就位
  let token = await getToken(page);
  if (!token) { console.error('NO_TOKEN'); process.exit(2); }

  let org = await orgNow(page, token, '开局');
  console.log('开局机构:', org, '| token', token.length);
  if (org !== '总部') {
    console.error(`!! 机构不是总部而是「${org}」，中止以免污染结论`);
    process.exit(3);
  }

  for (const c of CASES) {
    const r = { id: c.id, name: c.name, kind: c.kind, combo: `${c.costCode}+${c.settFlow}` };
    // 发前校验机构态（防中途漂移）
    const pre = await orgNow(page, token, c.id + '-pre');
    r.orgPre = pre;
    if (pre !== '总部') { r.skipped = '机构态漂移→' + pre; OUT.results.push(r); console.log(`  [${c.id}] 跳过: 机构态=${pre}`); continue; }

    const txt = await call(page, '/phecda/api/cwbms/quotePlatformFee/addOrUpdate',
      mk({ name: c.name, costCode: c.costCode, settFlow: c.settFlow, winIdx: c.winIdx }), token);
    let j = {}; try { j = JSON.parse(txt); } catch (_) {}
    r.code = j.code; r.status = j.status; r.msg = j.message; r.newId = j.data;
    r.accepted = j.code === '200' && j.status === true;

    if (r.accepted && j.data) {
      await sleep(1500);
      const q = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 10, quoteName: c.name }, token));
      const rows = (q.data && (q.data.items || q.data.list || q.data.records || [])) || [];
      const hit = rows.find(x => x.quoteName === c.name);
      r.persisted = !!hit;
      if (hit) { r.persistedCode = hit.quoteCode; r.persistedFlow = hit.settFlow; r.persistedFlowName = hit.settFlowName; }
    }
    // 发后机构态
    r.orgPost = await orgNow(page, token, c.id + '-post');

    OUT.results.push(r);
    console.log(`  [${c.id}] ${r.combo.padEnd(9)} ${c.kind.padEnd(12)} code=${r.code} status=${r.status} accepted=${r.accepted} persisted=${r.persisted} ${r.persistedCode || ''} | msg=${r.msg || ''}`);
    await sleep(800);
  }

  console.log('\n================ D4c 判定 ================');
  const g = id => OUT.results.find(r => r.id === id) || {};
  const ok = id => { const r = g(id); return r.accepted === true && r.persisted === true; };
  OUT.conclusion = {
    legalBaseline: ok('S1') && ok('S2'),
    illegalAccepted: ['S3', 'S4'].filter(ok),
    thirdAccepted: ['S5', 'S6'].filter(ok),
  };
  console.log(`  合法基准 S1&S2 均落库 = ${OUT.conclusion.legalBaseline}  ${OUT.conclusion.legalBaseline ? '(基准有效，结论可采信)' : '(基准无效，本轮结论不可用)'}`);
  console.log(`  非法组合 API 放行 = ${JSON.stringify(OUT.conclusion.illegalAccepted)}`);
  console.log(`  第三值 380 API 放行 = ${JSON.stringify(OUT.conclusion.thirdAccepted)}`);
  if (OUT.conclusion.legalBaseline) {
    console.log(`  ⇒ DF-01 ${OUT.conclusion.illegalAccepted.length ? '成立：UI 拦、API 放行（前后端校验不一致）' : '不成立：API 亦拦非法组合'}`);
    console.log(`  ⇒ DF-02 ${OUT.conclusion.thirdAccepted.length ? '成立：380 可被写入（未文档化值被后端接受）' : '不成立：380 被拒'}`);
  }

  fs.writeFileSync('/tmp/pp_d4c_api.json', JSON.stringify(OUT, null, 2));
  console.log('\n已写 /tmp/pp_d4c_api.json');
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

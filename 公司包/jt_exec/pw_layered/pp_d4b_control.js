/**
 * D4b 对照组：排除「连续请求后必被拦」的会话/频率因素
 *
 * 若第 3 个请求即使提交**合法组合**也被拦（同一条 org 文案），
 * 则 D4 首轮 S3~S6 的拦截与「组合是否非法」无关 → 不能作为后端拒绝的证据。
 *
 * 设计：
 *   A) 新开页面 → 第1个请求=非法 S3(W80+370)  → 若成功，证明不是"必须前两个合法"
 *   B) 紧接着同页 第2个请求=合法 W80+360      → 若被拦，证明"第2个就被拦"，与组合无关
 *   C) 隔 20s 再发一次非法 S3'                → 观察是否频率/时间相关
 *   D) 每步都读一次 queryDetailInfo 机构态    → 确认会话机构是否被踢
 */
const { chromium } = require('playwright');
const fs = require('fs');
const GW = 'http://gateway-ll.test.ztoeco.com';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const OUT = { at: new Date().toISOString(), log: [] };

async function call(page, path, body, token) {
  return page.evaluate(async ({ u, b, t }) => {
    const r = await fetch(u, { method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: t, authtoken: t, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' },
      body: JSON.stringify(b) });
    return await r.text();
  }, { u: GW + path, b: body, t: token });
}
const getToken = page => page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));

const DAY = 86400000, BASE = 2147000000000; // 2038-01 起，全新窗口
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
    remark: 'D4b 对照' };
}

async function orgState(page, token, tag) {
  try {
    const j = JSON.parse(await call(page, '/uas/user/queryDetailInfo', { containsOrg: true }, token));
    const s = { tag, org: j.data && j.data.currentOrgName, user: j.data && j.data.name };
    console.log(`  [机构态 ${tag}] ${s.user || '?'} @ ${s.org || '?'}`);
    OUT.log.push(s);
    return s;
  } catch (e) { console.log('  [机构态 ' + tag + '] 读取失败', e.message.slice(0, 60)); return null; }
}

async function send(page, token, c, tag) {
  const body = mk({ name: c.name, costCode: c.costCode, settFlow: c.settFlow, winIdx: c.winIdx });
  const txt = await call(page, '/phecda/api/cwbms/quotePlatformFee/addOrUpdate', body, token);
  let j = {}; try { j = JSON.parse(txt); } catch (_) {}
  const r = { tag, name: c.name, combo: c.costCode + '+' + c.settFlow, code: j.code, status: j.status, msg: j.message, id: j.data };
  console.log(`  [${tag}] ${r.combo} → code=${r.code} status=${r.status} msg=${r.msg} id=${r.id}`);
  OUT.log.push(r);
  return r;
}

(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335', { timeout: 15000 });
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await sleep(10000);
  const token = await getToken(page);
  if (!token) { console.error('NO_TOKEN'); process.exit(2); }
  console.log('新页 token 长度', token.length);

  await orgState(page, token, '开局');

  console.log('\n--- A) 第1个请求=非法 W80+370 ---');
  const a = await send(page, token, { name: 'D4bA_非法_W80_370', costCode: 'W80', settFlow: 370, winIdx: 11 }, 'A');
  await sleep(1200);

  console.log('\n--- B) 第2个请求=合法 W80+360 ---');
  const b = await send(page, token, { name: 'D4bB_合法_W80_360', costCode: 'W80', settFlow: 360, winIdx: 12 }, 'B');
  await sleep(1200);

  await orgState(page, token, 'A/B之后');

  console.log('\n--- C) 等 20s 后 第3个请求=非法 W70+360 ---');
  await sleep(20000);
  const c = await send(page, token, { name: 'D4bC_非法_W70_360', costCode: 'W70', settFlow: 360, winIdx: 13 }, 'C');
  await sleep(1200);

  console.log('\n--- D) 第4个请求=合法 W70+370（验证会话是否还活着）---');
  const d = await send(page, token, { name: 'D4bD_合法_W70_370', costCode: 'W70', settFlow: 370, winIdx: 14 }, 'D');

  await orgState(page, token, '收尾');

  // 落库核对
  console.log('\n--- 落库核对 ---');
  for (const x of [a, b, c, d]) {
    if (!x.id) { console.log(`  ${x.tag} 无 id，跳过`); continue; }
    await sleep(800);
    const q = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 10, quoteName: x.name }, token));
    const rows = (q.data && (q.data.items || q.data.list || q.data.records || [])) || [];
    const hit = rows.find(r => r.quoteName === x.name);
    x.persisted = !!hit;
    if (hit) x.persistedFlow = hit.settFlow;
    console.log(`  ${x.tag} ${x.combo} 落库=${x.persisted} ${hit ? hit.quoteCode + ' flow=' + hit.settFlow : ''}`);
  }

  console.log('\n================ D4b 判定 ================');
  console.log(`  A(第1发 非法) : ${a.status ? '放行' : '拒绝'} — ${a.status ? '证明非法组合第1发即被接受' : '第1发就拒，需看理由'}`);
  console.log(`  B(第2发 合法) : ${b.status ? '放行' : '拒绝'} — ${!b.status ? '★对照组命中：合法组合也被拒 ⇒ 拦截与组合无关' : ''}`);
  console.log(`  C(第3发 非法 延时20s): ${c.status ? '放行' : '拒绝'}`);
  console.log(`  D(第4发 合法) : ${d.status ? '放行' : '拒绝'}`);

  OUT.summary = { A: a, B: b, C: c, D: d };
  fs.writeFileSync('/tmp/pp_d4b_control.json', JSON.stringify(OUT, null, 2));
  console.log('\n已写 /tmp/pp_d4b_control.json');
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

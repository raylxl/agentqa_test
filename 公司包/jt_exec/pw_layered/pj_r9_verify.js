/** R9 复验器：单进程内完成 切总部→造数→切武汉→查可见→切总部→清理（避免多进程 CDP 竞争超时） */
const { chromium } = require('playwright');
const GW = 'http://gateway-ll.test.ztoeco.com';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ORGS = { HQ: '总部', A: '上海仓', B: '武汉直营仓' };

async function switchOrg(page, name) {
  // 页内 API 法：changeOrg + 轮询 queryDetailInfo 生效
  return page.evaluate(async ({ gw, name }) => {
    // 拿机构列表找 code
    const token = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    const det = await fetch(gw + '/uas/user/queryDetailInfo', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify({ containsOrg: true }) }).then(r => r.json());
    const org = (det.data.organizes || []).find(o => o.orgName === name);
    if (!org) return { ok: false, err: 'org-not-found:' + name };
    if (det.data.currentOrgName === name) return { ok: true, already: true };
    const sw = await fetch(gw + '/uas/auth/changeOrg/' + org.orgCode, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: '{}' }).then(r => r.text());
    // 轮询生效(最多 20s)
    for (let i = 0; i < 20; i++) {
      await new Promise(r => setTimeout(r, 1000));
      const d2 = await fetch(gw + '/uas/user/queryDetailInfo', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify({ containsOrg: true }) }).then(r => r.json());
      if (d2.data && d2.data.currentOrgName === name) return { ok: true, via: 'changeOrg+poll(' + (i + 1) + 's)' };
    }
    return { ok: false, err: 'org-poll-timeout', sw: sw.slice(0, 100) };
  }, { gw: GW, name });
}
async function call(page, path, body) {
  return page.evaluate(async ({ u, b }) => {
    const token = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify(b) });
    return await r.json();
  }, { u: GW + path, b: body });
}
async function fetchAll(page) {
  const all = [];
  for (let p = 1; p <= 5; p++) {
    const j = await call(page, '/phecda/api/cwbms/quotePlatformFee/getPageList', { page: p, pageSize: 100 });
    const rows = ((j.data || {}).items || []);
    all.push(...rows);
    if (rows.length < 100) break;
  }
  return all;
}

(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335', { timeout: 60000 });
  const page = browser.contexts()[0].pages().reverse().find(p => p.url().includes('platformPrice'));
  // 1. 总部
  console.log('切总部:', JSON.stringify(await switchOrg(page, ORGS.HQ)));
  // 2. 造数: C1301 同款(收业务仓/biz=上海)
  const mk = (name, biz, op) => ({
    quoteName: name, costCode: 'W70', costName: '流量管理费', settFlow: 360, settFlowName: '总部收业务仓',
    specialAttributes: null, customerCode: null, customerName: null,
    businessWhCode: biz || null, businessWhName: null, operateWhCode: op || null, operateWhName: null,
    startDate: 2121081600000, endDate: 2121945600000, dateRange: '2037-03-15 至 2037-03-25',
    detailModel: 'TIER', menuCode: 301,
    quoteDetailList: [{ beginValue: 0, endValue: 100, unitPrice: 1.5, orderIndex: 1, detailModel: 'TIER' }],
    remark: 'R9 复验'
  });
  const mk2 = (name, biz, op) => ({ ...mk(name, biz, op), costCode: 'W80', costName: '业务管理费', settFlow: 370, settFlowName: '总部收操作仓' });
  const seeds = [
    ['R9F01C1301', mk('R9F01C1301', 'ZTOSH001', null)],   // 收业务仓 biz=上海
    ['R9F01C1302', mk2('R9F01C1302', null, 'ZTOSH001')],  // 收操作仓 op=上海
    ['R9F02C1303', mk('R9F02C1303', 'ZTOSH001', null)],
    ['R9F02C1304', mk2('R9F02C1304', 'ZTOSH001', null)],
    ['R9F02C1305', mk('R9F02C1305', null, null)],
    ['R9F02C1306', mk2('R9F02C1306', null, null)],
  ];
  const ids = {};
  for (const [k, b] of seeds) {
    const j = await call(page, '/phecda/api/cwbms/quotePlatformFee/addOrUpdate', b);
    ids[k] = j.code === '200' ? j.data : 'FAIL:' + (j.message || '').slice(0, 30);
    console.log('造', k, ids[k]);
  }
  // 3. 总部全量
  const hqAll = await fetchAll(page);
  console.log('总部 total:', hqAll.length);
  // 4. 切武汉
  console.log('切武汉:', JSON.stringify(await switchOrg(page, ORGS.B)));
  const wAll = await fetchAll(page);
  console.log('武汉 total:', wAll.length);
  // 5. 判定
  const check = (rows, name) => !!rows.find(x => x.quoteName === name);
  const result = {
    C1301_收业务biz上海_武汉可见: check(wAll, 'R9F01C1301'),
    C1302_收操作op上海_武汉可见: check(wAll, 'R9F01C1302'),
    C1303_收业务biz上海_武汉可见: check(wAll, 'R9F02C1303'),
    C1304_收操作biz上海op空_武汉可见: check(wAll, 'R9F02C1304'),
    C1305_双空_武汉可见: check(wAll, 'R9F02C1305'),
    C1306_双空_武汉可见: check(wAll, 'R9F02C1306'),
  };
  console.log('武汉可见性:', JSON.stringify(result, null, 1));
  // 6. 切上海
  console.log('切上海:', JSON.stringify(await switchOrg(page, ORGS.A)));
  const shAll = await fetchAll(page);
  console.log('上海 total:', shAll.length);
  const resultA = {
    C1301_上海可见: check(shAll, 'R9F01C1301'),
    C1302_上海可见: check(shAll, 'R9F01C1302'),
  };
  console.log('上海可见性:', JSON.stringify(resultA));
  // 7. 回总部清理
  console.log('切总部:', JSON.stringify(await switchOrg(page, ORGS.HQ)));
  const delIds = Object.values(ids).filter(v => typeof v === 'number');
  const del = await call(page, '/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: delIds });
  console.log('清理', delIds.length, '条:', del.code);
  await browser.close();
})().catch(e => { console.error('FATAL:', e.message); process.exit(1); });

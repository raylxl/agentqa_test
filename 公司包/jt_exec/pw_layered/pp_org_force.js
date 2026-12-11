/**
 * 机构态急救：API 法强制切回总部（999999）
 * UI 法在 headerOrgText 拼接全部机构名时无法定位，故用 changeOrg 接口 + reload
 */
const { chromium } = require('playwright');
const PORT = process.env.CDP_PORT || '9334';
const GW = 'http://gateway-ll.test.ztoeco.com';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const TARGET = process.argv[2] || '999999';
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`, { timeout: 20000 });
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  page.setDefaultTimeout(45000);
  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(9000);

  let token = await page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
  const call = (p, b, t) => page.evaluate(async ({ u, bb, tt }) => {
    const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: tt, authtoken: tt, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify(bb) });
    return await r.text();
  }, { u: GW + p, bb: b, tt: t });
  const org = async t => { try { const j = JSON.parse(await call('/uas/user/queryDetailInfo', { containsOrg: true }, t)); return j.data && j.data.currentOrgName; } catch (e) { return null; } };

  console.log('切换前:', await org(token));
  const r = await call(`/uas/auth/changeOrg/${TARGET}`, {}, token);
  console.log('changeOrg 响应:', r.slice(0, 300));

  await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
  await sleep(12000);
  token = await page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
  const now = await org(token);
  console.log('切换后:', now);
  console.log(now === '总部' ? 'RESULT: org-ok' : 'RESULT: org-fail');
  process.exit(now === '总部' ? 0 : 1);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

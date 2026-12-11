/** 9334 修租户：切到智冷仓链(43) 并写回 token，然后验证列表可用 */
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9334', { timeout: 60000 });
  const page = browser.contexts()[0].pages().filter(p => p.url().includes('platformPrice'))[0];
  await page.bringToFront().catch(() => {});
  const GW = 'http://gateway-ll.test.ztoeco.com';
  const r = await page.evaluate(async ({ gw }) => {
    const token = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    const H = { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' };
    // 切租户拿完整 token
    const sw = await fetch(gw + '/uas/auth/changeTenant', { method: 'POST', headers: H, body: JSON.stringify({ platformCode: 'ZTOCC_PLATFORM_001', tenantId: 43 }) }).then(r => r.json());
    if (sw.code !== '200' || !sw.data || !sw.data.token) return { ok: false, err: JSON.stringify(sw).slice(0, 100) };
    localStorage.setItem('MICRO_APP_MAIN_TOKEN_KEY', sw.data.token);
    localStorage.removeItem('MICRO_APP_MAIN_MENU_LIST');
    localStorage.removeItem('MICRO_APP_MAIN_MICRO_ROUTES');
    // 验证
    const H2 = { 'Content-Type': 'application/json', Authorization: sw.data.token, authtoken: sw.data.token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' };
    const det = await fetch(gw + '/uas/user/queryDetailInfo', { method: 'POST', headers: H2, body: JSON.stringify({ containsOrg: true }) }).then(r => r.json());
    const list = await fetch(gw + '/phecda/api/cwbms/quotePlatformFee/getPageList', { method: 'POST', headers: H2, body: JSON.stringify({ page: 1, pageSize: 5 }) }).then(r => r.json());
    return { ok: true, tenant: det.data ? det.data.currentTenantName : null, org: det.data ? det.data.currentOrgName : null, orgs: det.data && det.data.organizes ? det.data.organizes.map(o => o.orgName) : [], listOk: list.code === '200', total: list.data ? list.data.total : null };
  }, { gw: GW });
  console.log(JSON.stringify(r, null, 1).slice(0, 600));
  await browser.close();
})().catch(e => console.log('FATAL:', e.message));

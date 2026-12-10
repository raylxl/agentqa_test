const { chromium } = require('playwright');
const GW = 'http://gateway-ll.test.ztoeco.com';
(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335', { timeout: 10000 });
  const page = browser.contexts()[0].pages().find(p => p.url().includes('jt-ll.test.ztoeco.com'));
  if (!page) throw new Error('no jt page');
  const res = await page.evaluate(async ({ gw }) => {
    const token = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    const r = await fetch(gw + '/uas/user/queryDetailInfo', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' },
      body: JSON.stringify({ containsOrg: true })
    });
    const j = await r.json();
    const d = j.data || {};
    return {
      current: { code: d.currentOrgCode, name: d.currentOrgName, id: d.currentOrgId },
      organizes: (d.organizes || []).map(o => ({ code: o.orgCode, name: o.orgName, type: o.orgTypeCode, isDefault: o.isDefault, parentId: o.parentId, pid: o.pid }))
    };
  }, { gw: GW });
  console.log(JSON.stringify(res, null, 1));
  await browser.close();
})().catch(e => { console.error('ERR:', e.message); process.exit(1); });

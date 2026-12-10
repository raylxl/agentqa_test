const { chromium } = require('playwright');
const GW = 'http://gateway-ll.test.ztoeco.com';
(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335', { timeout: 10000 });
  const page = browser.contexts()[0].pages().find(p => p.url().includes('jt-ll.test.ztoeco.com'));
  if (!page) throw new Error('no jt page');
  const res = await page.evaluate(async ({ gw }) => {
    const token = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    const out = {};
    // 平台价格表单里的业务仓/操作仓下拉实际用的机构接口——先从页面 XHR 抓。改用 uas 机构树通用接口
    for (const [name, body] of [
      ['queryOwnershipOrg', { platformCode: 'ZTOCC_PLATFORM_001' }],
      ['organizeTree', {}],
      ['queryDetailInfo', { containsOrg: true }]
    ]) {
      try {
        const r = await fetch(gw + '/uas/user/' + name, {
          method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' },
          body: JSON.stringify(body)
        });
        const j = await r.json().catch(() => ({}));
        out[name] = JSON.stringify(j).slice(0, 1200);
      } catch (e) { out[name] = 'ERR ' + e.message; }
    }
    return out;
  }, { gw: GW });
  console.log(JSON.stringify(res, null, 1));
  await browser.close();
})().catch(e => { console.error('ERR:', e.message); process.exit(1); });

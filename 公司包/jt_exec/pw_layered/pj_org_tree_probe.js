const { chromium } = require('playwright');
const GW = 'http://gateway-ll.test.ztoeco.com';
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335', { timeout: 10000 });
  const page = browser.contexts()[0].pages().find(p => p.url().includes('jt-ll.test.ztoeco.com'));
  if (!page) throw new Error('no jt page');
  // 先找平台价格页面里的机构选择数据源：查报价新增里的业务仓下拉能选到什么机构
  const res = await page.evaluate(async ({ gw }) => {
    const token = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    // 机构树接口（从页面 JS 常识 + 已知 queryInfo）
    const out = {};
    // 1. 查两个候选 A/B 仓的层级
    for (const code of ['ZTOSH001', 'ZTOWH001', 'ZTOBJCSWD001', 'WD240914001', 'ZTOBJ001']) {
      try {
        const r = await fetch(gw + '/merak/orgBranch/queryInfo', {
          method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' },
          body: JSON.stringify({ orgCode: code, tenantId: 43 })
        });
        const j = await r.json().catch(() => ({}));
        out[code] = j.data ? JSON.stringify(j.data).slice(0, 400) : JSON.stringify(j).slice(0, 200);
      } catch (e) { out[code] = 'ERR ' + e.message; }
    }
    return out;
  }, { gw: GW });
  console.log(JSON.stringify(res, null, 1));
  await browser.close();
})().catch(e => { console.error('ERR:', e.message); process.exit(1); });

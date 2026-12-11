const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9334', { timeout: 60000 });
  const page = browser.contexts()[0].pages().reverse().find(p => p.url().includes('platformPrice'));
  const GW = 'http://gateway-ll.test.ztoeco.com';
  const tok = await page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const before = page.frames().length;
  await page.evaluate(async ({ gw, t }) => {
    await fetch(gw + '/phecda/api/cwbms/quotePlatformFee/getPageList', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: t, authtoken: t, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify({ page: 1, pageSize: 2 }) });
  }, { gw: GW, t: tok });
  await sleep(2000);
  console.log('API 调用前后 frame 数:', before, '→', page.frames().length);
  for (const [i, f] of page.frames().entries()) {
    const vis = await f.evaluate(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent.trim() === '查询'); return !!(b && b.offsetParent !== null); }).catch(() => null);
    console.log(i, f.url().slice(30, 55), 'q可见:', vis);
  }
  await browser.close();
})().catch(e => console.log('ERR:', e.message.slice(0, 60)));

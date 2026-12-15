const { chromium } = require('playwright');
(async () => {
  const b = await chromium.connectOverCDP('http://127.0.0.1:9334', { timeout: 60000 });
  const ctx = b.contexts()[0];
  const pages = ctx.pages().filter(p => (p.url()||'').includes('jt-ll'));
  console.log('jt pages:', pages.length);
  const page = pages[0];
  const token = await page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
  console.log('token:', token ? token.slice(0,40)+'...' : null, 'len=', token?token.length:0);
  const r = await page.evaluate(async ({ tt }) => {
    const r = await fetch('http://gateway-ll.test.ztoeco.com/phecda/api/cwbms/quotePlatformFee/getPageList', {
      method:'POST', headers:{'Content-Type':'application/json', Authorization: tt, authtoken: tt, PlatformCode:'ZTOCC_PLATFORM_001','client-Type':'pc'},
      body: JSON.stringify({page:1,pageSize:10})
    });
    return await r.text();
  }, { tt: token });
  console.log('resp:', r.slice(0,300));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

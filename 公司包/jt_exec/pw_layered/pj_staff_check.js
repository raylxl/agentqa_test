/**
 * pj_staff_check.js — R2 代理点页面复核：长等后看 frame/th/body
 */
const PPL = require('./pj_exec_lib.js');
(async () => {
  const S = await PPL.setup({ purpose: 'R2代理点复核' });
  await S.page.goto('http://jt-ll.test.ztoeco.com/app/#/phecda/quote/staffPriceNew', { timeout: 30000, waitUntil: 'domcontentloaded' });
  await new Promise(r => setTimeout(r, 20000));
  for (const f of S.page.frames()) {
    const u = f.url();
    if (u.includes('staffPrice')) {
      const ths = await f.evaluate(() => Array.from(document.querySelectorAll('.el-table__header th, th')).map(e => (e.innerText || '').trim()).filter(Boolean)).catch(() => []);
      const body = await f.evaluate(() => document.body ? document.body.innerText.slice(0, 200) : '').catch(() => '');
      console.log('frame:', u.slice(0, 70));
      console.log('th数:', ths.length, '前10列:', ths.slice(0, 10).join('｜'));
      console.log('body:', body.replace(/\n/g, '⏎').slice(0, 120));
    }
  }
  process.exit(0);
})().catch(e => { console.log('ERR', e.message.slice(0, 80)); process.exit(1); });

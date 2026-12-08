/**
 * pj_col_check.js — R2 列序复核：打印 basePrice1 表头列 10~16 的列名
 */
const PPL = require('./pj_exec_lib.js');
(async () => {
  const S = await PPL.setup({ purpose: 'R2列序复核' });
  await S.page.goto('http://jt-ll.test.ztoeco.com/app/#/phecda/quote/basePrice1', { timeout: 30000, waitUntil: 'domcontentloaded' });
  let ths = [];
  for (let w = 0; w < 15; w++) {
    await new Promise(r => setTimeout(r, 2000));
    for (const f of S.page.frames()) {
      if (f.url().includes('basePrice1')) {
        ths = await f.evaluate(() => Array.from(document.querySelectorAll('.el-table__header th')).map(e => (e.innerText || '').trim())).catch(() => []);
      }
    }
    if (ths.length > 5) break;
  }
  ths.forEach((c, i) => { if (i >= 10 && i <= 16) console.log('列' + i + ': [' + c + ']'); });
  process.exit(0);
})().catch(e => { console.log('ERR', e.message.slice(0, 80)); process.exit(1); });

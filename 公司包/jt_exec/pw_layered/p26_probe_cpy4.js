const L = require('./p26_lib.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const { b, page } = await L.attach();
  const f0 = page.frames().find(f => f.url().includes('platformPrice')) || page.frames()[0];
  // 重新点查询
  await f0.locator('button:has-text("查询")').first().click({ timeout: 8000 }).catch(e => console.log('click', e.message));
  await sleep(3200);
  const tb = await f0.evaluate(() => {
    const tb = document.querySelector('.el-table__body');
    if (!tb) return 'no-table';
    return Array.from(tb.querySelectorAll('tr')).slice(0,5).map(tr => tr.innerText.replace(/\n/g,'|').slice(0,80));
  });
  console.log('TABLE:', JSON.stringify(tb).slice(0, 800));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

const L = require('./p26_lib.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const { b, page } = await L.attach();
  const reqs = [];
  page.on('request', r => { if (/getPageList/.test(r.url())) reqs.push(r.postData() || ''); });
  const ff = page.frames().find(f => f.url().includes('jt-ll.test.ztoeco.com/#/warehouse-menu') && !f.url().includes('/app/'));
  const qb = await ff.evaluate(() => {
    const bt = Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='查询');
    const r = bt.getBoundingClientRect(); return { x: r.x + r.width/2, y: r.y + r.height/2 };
  });
  await page.mouse.click(qb.x, qb.y);
  await sleep(3000);
  console.log('REQS:', JSON.stringify(reqs).slice(0, 600));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

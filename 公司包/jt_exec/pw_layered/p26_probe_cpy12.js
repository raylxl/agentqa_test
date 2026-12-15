const L = require('./p26_lib.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const { b, page } = await L.attach();
  const reqs = [];
  page.on('request', r => { if (/getPageList/.test(r.url())) reqs.push(r.postData() || ''); });
  const ff = page.frames().find(f => f.url().includes('jt-ll.test.ztoeco.com/#/warehouse-menu') && !f.url().includes('/app/'));
  // 点重置
  const rb = await ff.evaluate(() => {
    const bt = Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='重置');
    if (!bt) return null; const r = bt.getBoundingClientRect(); return { x: r.x+ r.width/2, y: r.y + r.height/2 };
  });
  if (rb) { await page.mouse.click(rb.x, rb.y); await sleep(2500); }
  // 再填名称 + 查询
  const box = await ff.evaluate(() => {
    const ins = Array.from(document.querySelectorAll('input[placeholder="请输入"]'));
    const e = ins[1].getBoundingClientRect(); return { x: e.x+e.width/2, y: e.y+e.height/2 };
  });
  await page.mouse.click(box.x, box.y); await sleep(300);
  await page.keyboard.press('Meta+A'); await page.keyboard.press('Backspace');
  await page.keyboard.type('P26复制保存C417503', { delay: 15 });
  await sleep(400);
  const qb = await ff.evaluate(() => { const bt = Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='查询'); const r = bt.getBoundingClientRect(); return { x: r.x+r.width/2, y: r.y+r.height/2 }; });
  await page.mouse.click(qb.x, qb.y);
  await sleep(3200);
  console.log('REQS:', JSON.stringify(reqs).slice(-400));
  const trows = await ff.evaluate(() => { const tb = document.querySelector('.el-table__body'); return tb ? Array.from(tb.querySelectorAll('tr')).slice(0,4).map(tr=>tr.innerText.replace(/\n/g,'|').slice(0,90)) : 'no-tb'; });
  console.log('TROWS:', JSON.stringify(trows).slice(0, 500));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

const L = require('./p26_lib.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const { b, page, call } = await L.attach();
  const nm = 'P26复制保存C417503';
  const ff = page.frames().find(f => f.url().includes('jt-ll.test.ztoeco.com/#/warehouse-menu') && !f.url().includes('/app/'));
  console.log('ff:', ff.url().slice(0,70));
  // 用坐标点击输入框，再键入
  const box = await ff.evaluate(() => {
    const ins = Array.from(document.querySelectorAll('input[placeholder="请输入"]'));
    const e = ins[1].getBoundingClientRect();
    return { x: e.x + e.width/2, y: e.y + e.height/2 };
  });
  console.log('box:', JSON.stringify(box));
  await page.mouse.click(box.x, box.y);
  await sleep(400);
  await page.keyboard.press('Meta+A').catch(()=>{});
  await page.keyboard.press('Backspace');
  await page.keyboard.type(nm, { delay: 20 });
  await sleep(500);
  const v = await ff.evaluate(() => Array.from(document.querySelectorAll('input[placeholder="请输入"]'))[1].value);
  console.log('typed value:', v);
  // 点查询（坐标）
  const qb = await ff.evaluate(() => {
    const bt = Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='查询');
    const r = bt.getBoundingClientRect(); return { x: r.x + r.width/2, y: r.y + r.height/2 };
  });
  await page.mouse.click(qb.x, qb.y);
  await sleep(3500);
  const trows = await ff.evaluate(() => {
    const tb = document.querySelector('.el-table__body');
    return tb ? Array.from(tb.querySelectorAll('tr')).slice(0,5).map(tr=>tr.innerText.replace(/\n/g,'|').slice(0,80)) : 'no-tb';
  });
  console.log('TROWS:', JSON.stringify(trows).slice(0, 600));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

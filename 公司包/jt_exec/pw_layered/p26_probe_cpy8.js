const L = require('./p26_lib.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const { b, page } = await L.attach();
  // 看两个 frame 体高度/可见性
  for (const f of page.frames()) {
    if (!f.url().includes('platformPrice')) continue;
    const info = await f.evaluate(() => {
      const tb = document.querySelector('.el-table__body');
      const trs = tb ? Array.from(tb.querySelectorAll('tr')) : [];
      const first = trs[0] ? trs[0].innerText.replace(/\n/g,'|').slice(0,60) : '';
      const bools = { bodyVisible: document.body.offsetParent !== null, bodyH: document.body.offsetHeight };
      return { n: trs.length, first, ...bools };
    }).catch(e => ({err:e.message}));
    console.log(f.url().slice(0,70), JSON.stringify(info).slice(0,200));
  }
  // /app/ frame 尝试查询
  const fa = page.frames().find(f => f.url().includes('/app/'));
  const r = await fa.evaluate(() => {
    const ins = Array.from(document.querySelectorAll('input[placeholder="请输入"]'));
    const setV = (el, v) => { const s = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set; s.call(el,v); el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true})); };
    if (ins.length >= 2) { setV(ins[0],''); setV(ins[1], 'P26复制保存C4'); }
    const bt = Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='查询');
    if (bt) bt.click();
    return { n: ins.length, clicked: !!bt };
  });
  console.log('/app/ query:', JSON.stringify(r));
  await sleep(3400);
  const trows = await fa.evaluate(() => {
    const tb = document.querySelector('.el-table__body');
    return tb ? Array.from(tb.querySelectorAll('tr')).slice(0,6).map(tr=>tr.innerText.replace(/\n/g,'|').slice(0,60)) : 'no-tb';
  });
  console.log('TROWS:', JSON.stringify(trows).slice(0, 600));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

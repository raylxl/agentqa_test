const L = require('./p26_lib.js');
(async () => {
  const { b, page } = await L.attach();
  const f0 = page.frames().find(f => f.url().includes('platformPrice')) || page.frames()[0];
  const inp = await f0.evaluate(() => {
    const r = [];
    for (const i of document.querySelectorAll('input')) {
      if (!i.offsetParent) continue;
      const rr = i.getBoundingClientRect();
      r.push({ ph: i.placeholder || '', v: (i.value||'').slice(0,12), x: Math.round(rr.x), y: Math.round(rr.y), w: Math.round(rr.width), cls: (i.className||'').slice(0,30) });
    }
    return r;
  });
  console.log(JSON.stringify(inp).slice(0, 1500));
  // 查询区结构
  const q = await f0.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('.el-row')).slice(0,6).map(r => r.innerText.replace(/\n/g,'|').slice(0,120));
    return rows;
  });
  console.log('ROW:', JSON.stringify(q).slice(0, 800));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

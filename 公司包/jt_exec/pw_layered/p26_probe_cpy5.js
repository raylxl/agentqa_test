const L = require('./p26_lib.js');
(async () => {
  const { b, page } = await L.attach();
  console.log('frames:', page.frames().map(f=>f.url().slice(0,100)));
  for (const f of page.frames()) {
    const tb = await f.evaluate(() => {
      const t = document.querySelectorAll('.el-table__body tr').length;
      return { t, txt: document.body.innerText.slice(0,80).replace(/\n/g,'|') };
    }).catch(e => ({err:e.message}));
    console.log('FRAME', f.url().slice(0,60), JSON.stringify(tb).slice(0,150));
  }
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

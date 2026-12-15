const L = require('./p26_lib.js');
(async () => {
  const { b, page } = await L.attach();
  for (const f of page.frames()) {
    const info = await f.evaluate(() => {
      const ins = document.querySelectorAll('input').length;
      const trs = document.querySelectorAll('.el-table__body tr').length;
      const q = !!Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='查询');
      const nameField = Array.from(document.querySelectorAll('input')).filter(i=>i.placeholder==='请输入').length;
      return { ins, trs, q, nameField, title: document.title, ls: (()=>{try{return !!localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY')}catch(e){return 'ERR'}})() };
    }).catch(e => ({err: e.message}));
    console.log(f.url().slice(0, 75), JSON.stringify(info));
  }
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

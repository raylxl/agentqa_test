const L = require('./p26_lib.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const { b, page } = await L.attach();
  const f0 = page.frames().find(f => f.url().includes('platformPrice')) || page.frames()[0];
  console.log('URL now:', page.url());
  const info = await f0.evaluate(() => {
    const dlg = Array.from(document.querySelectorAll('.el-dialog')).filter(d => d.offsetParent !== null);
    const inputs = Array.from(document.querySelectorAll('input, textarea')).filter(i => i.offsetParent !== null).slice(0, 30).map(i => i.placeholder || i.name || i.type);
    return { nDlg: dlg.length, dlgTitles: dlg.map(d => (d.querySelector('.el-dialog__title')||{}).innerText||''), texts: dlg.map(d => d.innerText.slice(0,300)), inputs };
  }).catch(e => ({err:e.message}));
  console.log(JSON.stringify(info).slice(0, 1500));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

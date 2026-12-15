const L = require('./p26_lib.js');
const E = require('./p26_edit.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const { b, page, call } = await L.attach();
  const q = await L.qry(call, { quoteName: 'P26复制保存C4', pageSize: 20 });
  console.log('rows:', JSON.stringify((q.data.items||[]).map(x=>[x.id,x.quoteName,x.auditStatus])));
  const f0 = page.frames().find(f => f.url().includes('platformPrice')) || page.frames()[0];
  const inputs = await f0.evaluate(() => Array.from(document.querySelectorAll('input')).slice(0,12).map((i,n)=>({n, ph:i.placeholder, v:i.value, vis: i.offsetParent!==null})));
  console.log('inputs:', JSON.stringify(inputs));
  const dlg = await f0.evaluate(() => Array.from(document.querySelectorAll('.el-dialog')).filter(d=>d.offsetParent!==null).map(d=>(d.querySelector('.el-dialog__title')||{}).innerText||''));
  console.log('open dlg:', JSON.stringify(dlg));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

const L = require('./p26_lib.js');
(async () => {
  const { b, page, call } = await L.attach();
  // 查未审核总数
  const q = await L.qry(call, { page:1, pageSize:1, auditStatus:0 });
  console.log('未审核 total:', (q.data||{}).total);
  const qa = await L.qry(call, { page:1, pageSize:1 });
  console.log('全量 total:', (qa.data||{}).total);
  // 页面上的角标
  const badge = await page.evaluate(()=>{
    const els=Array.from(document.querySelectorAll('.el-badge__content, sup.number, .el-badge'));
    return els.map(e=>({cls:e.className.slice(0,50), txt:(e.textContent||'').trim().slice(0,20), vis:e.offsetHeight>0}));
  });
  console.log('badge els:', JSON.stringify(badge).slice(0,600));
  await b.close();
})().catch(e=>{console.error('ERR',e.message);process.exit(1);});

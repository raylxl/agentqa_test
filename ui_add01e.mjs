import { connect, qframe, clickTab } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);
const names = ['存储费','操作/分拣','包装服务费','装卸/出入库','拦截费'];
const vis = (el)=> !!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
for (const name of names) {
  await clickTab(qf, name);
  await qf.waitForTimeout(1800);
  const r = await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const tbls = Array.from(document.querySelectorAll('table.el-table__body'));
    return tbls.map(t=>{
      if(!vis(t)) return null;
      const trs = Array.from(t.querySelectorAll('tbody tr'));
      return {visible:true, rows: trs.length, r0: trs[0]? trs[0].innerText.replace(/\s+/g,' ').slice(0,110):''};
    }).filter(Boolean);
  });
  console.log('TAB', name, '->', JSON.stringify(r));
}
await b.close();

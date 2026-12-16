import { biz, closeDlgs, openAdd } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf); await openAdd(qf,'装卸/出入库');
const r = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const tbl=d.querySelector('table');
  const html=(tbl?tbl.outerHTML:'').slice(0,4000);
  return {html};
});
console.log(r.html);
await closeDlgs(qf);
await b.close();

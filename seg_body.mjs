import { biz, closeDlgs, openAdd } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf); await openAdd(qf,'装卸/出入库');
const r = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const b = d.querySelector('table.el-table__body');
  const tr = b? b.querySelector('tbody tr'):null;
  return { hasBody: !!b, html: tr? tr.outerHTML.slice(0,3000): 'none'};
});
console.log(r.hasBody, r.html.slice(0,3000));
await closeDlgs(qf);
await b.close();

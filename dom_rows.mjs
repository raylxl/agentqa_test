import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
const r = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
  const tr=bs[0].querySelector('tbody tr');
  return {html: tr.outerHTML.slice(0,2000), tdCount: tr.querySelectorAll('td').length, cellTexts: Array.from(tr.querySelectorAll('td')).map(td=>td.innerText.replace(/\n/g,' ').trim()).slice(0,25)};
});
console.log(JSON.stringify(r,null,1).slice(0,2500));
await b.close();

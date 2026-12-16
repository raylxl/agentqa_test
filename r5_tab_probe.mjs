import { biz, clickTabJS } from './biz_ui.mjs';
const {b,qf} = await biz();
await clickTabJS(qf,'存储费');
const rows = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v);
  return Array.from(bs[0].querySelectorAll('tbody tr')).slice(0,3).map(tr=>Array.from(tr.querySelectorAll('td')).map(td=>td.innerText.replace(/\n/g,' ').trim()).slice(1));
});
console.log(JSON.stringify(rows,null,1));
await b.close();

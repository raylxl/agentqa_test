import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
const r = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const hs=Array.from(document.querySelectorAll('table.el-table__header')).filter(vis);
  const ths=hs.length? Array.from(hs[0].querySelectorAll('thead th')).map(e=>e.innerText.trim()).filter(Boolean):[];
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
  const rows=bs.length? Array.from(bs[0].querySelectorAll('tbody tr')).map(tr=>Array.from(tr.querySelectorAll('td')).map(td=>td.innerText.replace(/\n/g,' ').trim())):[];
  const i=ths.indexOf('创建时间'), i2=ths.indexOf('报价编码'), i3=ths.indexOf('修改时间');
  return {n:rows.length, createTimes: rows.map(r=>r[i]), codes: rows.map(r=>r[i2]), modTimes: rows.map(r=>r[i3])};
});
console.log(JSON.stringify(r,null,1));
await b.close();

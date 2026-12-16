import { biz } from './biz_ui.mjs';
import { readTable, setQuery, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
// 关弹窗
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); });
await qf.waitForTimeout(500);
// 勾选 + 审核通过
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
  const cb=bs[0].querySelector('tbody tr input[type=checkbox]');
  if(cb) cb.click();
});
await qf.waitForTimeout(400);
await clickBtn(qf,'审核通过');
await qf.waitForTimeout(1200);
const msgs=await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-message')).map(e=>e.innerText.replace(/\n/g,' ').trim()));
console.log('msgs:', JSON.stringify(msgs));
await clickQuery(qf); await qf.waitForTimeout(1200);
// 修改记录
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
  const ops=Array.from(bs[0].querySelector('tbody tr').querySelectorAll('td')).pop();
  const btn=Array.from(ops.querySelectorAll('button,a,span')).find(x=>x.innerText.trim()==='更多');
  if(btn) btn.click();
});
await qf.waitForTimeout(600);
await qf.evaluate(()=>{
  const it=Array.from(document.querySelectorAll('.el-dropdown-menu__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).find(e=>e.innerText.trim()==='修改记录');
  if(it) it.click();
});
await qf.waitForTimeout(2000);
const dlg=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const trs=Array.from(d.querySelectorAll('table.el-table__body tbody tr')).map(tr=>tr.innerText.replace(/\n/g,' | ').trim().slice(0,160));
  return {n:trs.length, rows:trs};
});
console.log('再审核通过后修改记录:', JSON.stringify(dlg));
await b.close();

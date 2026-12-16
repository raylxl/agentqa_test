import { biz } from './biz_ui.mjs';
import { readTable, setQuery, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
// 关闭 dialog
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); });
await qf.waitForTimeout(400);
await clickBtn(qf,'重置'); await qf.waitForTimeout(400);
await setQuery(qf,'quoteName','LOG-通过累加-01');
await clickQuery(qf);
// 重开修改记录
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
  const trs=Array.from(d.querySelectorAll('table.el-table__body tbody tr')).map(tr=>tr.innerText.replace(/\n/g,' | ').trim().slice(0,200));
  return {n:trs.length, rows:trs, empty:d.innerText.includes('暂无数据')};
});
console.log('复查修改记录:', JSON.stringify(dlg));
await b.close();

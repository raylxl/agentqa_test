import { biz } from './biz_ui.mjs';
import { readTable, setQuery, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); });
await qf.waitForTimeout(500);
async function recCount(name){
  await clickBtn(qf,'重置'); await qf.waitForTimeout(400);
  await setQuery(qf,'quoteName',name); await clickQuery(qf); await qf.waitForTimeout(800);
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
  await qf.waitForTimeout(1800);
  const d=await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
    return Array.from(d.querySelectorAll('table.el-table__body tbody tr')).map(tr=>tr.innerText.replace(/\n/g,' | ').trim().slice(0,120));
  });
  await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); });
  await qf.waitForTimeout(400);
  return d;
}
const N=await recCount('LOG-连续审核-01');
console.log('N =', N.length, JSON.stringify(N));
await b.close();

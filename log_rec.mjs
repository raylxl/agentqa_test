import { biz } from './biz_ui.mjs';
import { readTable, setQuery, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
export async function openRecords(qf, name){
  await clickBtn(qf,'重置'); await qf.waitForTimeout(400);
  await setQuery(qf,'quoteName',name);
  await clickQuery(qf);
  const t=await readTable(qf);
  if(!t.rows.length) return {error:'no row'};
  // 点首行 更多 -> 修改记录
  await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
    const tr=bs[0].querySelector('tbody tr');
    const ops=Array.from(tr.querySelectorAll('td')).pop();
    const btn=Array.from(ops.querySelectorAll('button,a,span')).find(x=>x.innerText.trim()==='更多');
    if(btn) btn.click();
  });
  await qf.waitForTimeout(600);
  await qf.evaluate(()=>{
    const it=Array.from(document.querySelectorAll('.el-dropdown-menu__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).find(e=>e.innerText.trim()==='修改记录');
    if(it) it.click();
  });
  await qf.waitForTimeout(1500);
  const dlg=await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
    if(!d) return null;
    const trs=Array.from(d.querySelectorAll('table.el-table__body tbody tr')).map(tr=>tr.innerText.replace(/\n/g,' | ').trim().slice(0,160));
    return {thtitle:(d.querySelector('.el-dialog__title')?.innerText||'').trim(), n:trs.length, rows:trs.slice(0,5), empty: d.innerText.includes('暂无数据')};
  });
  // close dialog
  await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); });
  await qf.waitForTimeout(400);
  return dlg;
}
// LOG-02: 新增未审核 → 修改记录应空
const r2=await openRecords(qf,'LOG-新增未审核-01');
console.log('LOG-02 修改记录:', JSON.stringify(r2));
await b.close();

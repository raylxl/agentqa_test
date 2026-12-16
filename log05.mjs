import { biz } from './biz_ui.mjs';
import { readTable, setQuery, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
const strip=r=>{const c=r.slice(); if(c[1]==='') c.splice(1,1); return c;};
async function openRec(name){
  await clickBtn(qf,'重置'); await qf.waitForTimeout(400);
  await setQuery(qf,'quoteName',name); await clickQuery(qf);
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
  await qf.waitForTimeout(1500);
  const dlg=await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
    const trs=Array.from(d.querySelectorAll('table.el-table__body tbody tr')).map(tr=>tr.innerText.replace(/\n/g,' | ').trim().slice(0,160));
    return {n:trs.length, rows:trs, empty:d.innerText.includes('暂无数据')};
  });
  await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); });
  await qf.waitForTimeout(400);
  return dlg;
}
// 先记 N（审核通过后应有1条）
const N1=await openRec('LOG-编辑时序-01');
console.log('N =', N1.n, JSON.stringify(N1.rows));
// 列表修改人/修改时间
await clickQuery(qf); await qf.waitForTimeout(800);
const t=await readTable(qf); const c=strip(t.rows[0]);
console.log('编辑前 修改人/修改时间:', JSON.stringify([c[t.ths.indexOf('修改人')], c[t.ths.indexOf('修改时间')]]));
// 点编辑
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
  const ops=Array.from(bs[0].querySelector('tbody tr').querySelectorAll('td')).pop();
  const btn=Array.from(ops.querySelectorAll('button,a,span')).find(x=>x.innerText.trim()==='编辑');
  if(btn) btn.click();
});
await qf.waitForTimeout(1800);
const dlgTxt=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  return d? d.innerText.replace(/\n/g,' | ').slice(0,600):null;
});
console.log('编辑弹窗:', (dlgTxt||'').slice(0,500));
await b.close();

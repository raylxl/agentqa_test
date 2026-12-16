import { biz } from './biz_ui.mjs';
import { readTable, setQuery, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
await clickBtn(qf,'重置'); await qf.waitForTimeout(400);
await setQuery(qf,'quoteName','LOG-驳回无记录-01');
await clickQuery(qf);
const t=await readTable(qf);
const ths=t.ths;
const iModBy=ths.indexOf('修改人'), iModTime=ths.indexOf('修改时间'), iAud=ths.indexOf('审核状态');
const strip=r=>{const c=r.slice(); if(c[1]==='') c.splice(1,1); return c;};
const row0=strip(t.rows[0]);
console.log('驳回前 审核状态:', row0[iAud], '修改人:', JSON.stringify(row0[iModBy]), '修改时间:', JSON.stringify(row0[iModTime]));
// 勾选并点审核驳回
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
  const cb=bs[0].querySelector('tbody tr input[type=checkbox]');
  if(cb) cb.click();
});
await qf.waitForTimeout(400);
await clickBtn(qf,'审核驳回');
await qf.waitForTimeout(1000);
const box=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const x=Array.from(document.querySelectorAll('.el-message-box')).filter(vis)[0];
  return x? x.innerText.replace(/\n/g,' | ').slice(0,150):null;
});
console.log('驳回确认框:', box);
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const x=Array.from(document.querySelectorAll('.el-message-box')).filter(vis)[0];
  if(x){ const btn=Array.from(x.querySelectorAll('button')).find(y=>y.innerText.trim()==='确认'); if(btn) btn.click(); }
});
await qf.waitForTimeout(1500);
const msgs=await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-message')).map(e=>e.innerText.replace(/\n/g,' ').trim()));
console.log('msgs:', JSON.stringify(msgs));
await clickQuery(qf);
const t2=await readTable(qf);
const r2=strip(t2.rows[0]);
console.log('驳回后 审核状态:', r2[iAud], '修改人:', JSON.stringify(r2[iModBy]), '修改时间:', JSON.stringify(r2[iModTime]));
await b.close();

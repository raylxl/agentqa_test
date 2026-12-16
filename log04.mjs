import { biz } from './biz_ui.mjs';
import { readTable, setQuery, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
await clickBtn(qf,'重置'); await qf.waitForTimeout(400);
await setQuery(qf,'quoteName','LOG-通过累加-01');
await clickQuery(qf);
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
  const cb=bs[0].querySelector('tbody tr input[type=checkbox]');
  if(cb) cb.click();
});
await qf.waitForTimeout(400);
await clickBtn(qf,'审核通过');
await qf.waitForTimeout(1000);
const box=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const x=Array.from(document.querySelectorAll('.el-message-box')).filter(vis)[0];
  return x? x.innerText.replace(/\n/g,' | ').slice(0,150):null;
});
console.log('通过确认框:', box);
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const x=Array.from(document.querySelectorAll('.el-message-box')).filter(vis)[0];
  if(x){ const btn=Array.from(x.querySelectorAll('button')).find(y=>y.innerText.trim()==='确认'); if(btn) btn.click(); }
});
await qf.waitForTimeout(1500);
const msgs=await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-message')).map(e=>e.innerText.replace(/\n/g,' ').trim()));
console.log('msgs:', JSON.stringify(msgs));
await clickQuery(qf);
const t=await readTable(qf);
const strip=r=>{const c=r.slice(); if(c[1]==='') c.splice(1,1); return c;};
console.log('审核状态:', strip(t.rows[0])[t.ths.indexOf('审核状态')]);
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
await qf.waitForTimeout(1500);
const dlg=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const trs=Array.from(d.querySelectorAll('table.el-table__body tbody tr')).map(tr=>tr.innerText.replace(/\n/g,' | ').trim().slice(0,200));
  return {ths:Array.from(d.querySelectorAll('table th')).map(e=>e.innerText.trim()).filter(Boolean), n:trs.length, rows:trs};
});
console.log('通过后修改记录:', JSON.stringify(dlg));
await b.close();

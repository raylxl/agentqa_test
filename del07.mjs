import { biz } from './biz_ui.mjs';
import { readTable, setQuery, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
await clickBtn(qf,'重置'); await qf.waitForTimeout(400);
await setQuery(qf,'quoteName','SELF-DEL07');
await clickQuery(qf);
const before=await readTable(qf);
console.log('删除前行数:', before.rows.length, JSON.stringify(before.rows.map(r=>r[2]+'|'+r[3])));
// 表头全选复选框
const allck=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const hs=Array.from(document.querySelectorAll('table.el-table__header')).filter(vis);
  const cb=hs[0].querySelector('thead input[type=checkbox]');
  if(cb){ cb.click(); return true; }
  return false;
});
console.log('全选:', allck);
await qf.waitForTimeout(600);
await clickBtn(qf,'删除');
await qf.waitForTimeout(1000);
const box=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const x=Array.from(document.querySelectorAll('.el-message-box')).filter(vis)[0];
  return x? x.innerText.replace(/\n/g,' | ').slice(0,150):null;
});
console.log('确认框:', box);
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const x=Array.from(document.querySelectorAll('.el-message-box')).filter(vis)[0];
  const btn=Array.from(x.querySelectorAll('button')).find(y=>y.innerText.trim()==='确认');
  if(btn) btn.click();
});
await qf.waitForTimeout(1500);
const msgs=await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-message')).map(e=>e.innerText.replace(/\n/g,' ').trim()));
console.log('msgs:', JSON.stringify(msgs));
await clickQuery(qf);
const after=await readTable(qf);
console.log('删除后行数:', after.rows.length, 'total:', after.total);
await b.close();

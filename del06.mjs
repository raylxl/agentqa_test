import { biz } from './biz_ui.mjs';
import { readTable, setQuery, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
await clickBtn(qf,'重置'); await qf.waitForTimeout(400);
await setQuery(qf,'quoteName','SELF-DEL06-1216');
await clickQuery(qf);
const before=await readTable(qf);
console.log('删除前行:', before.rows.length, JSON.stringify(before.rows[0]?.slice(0,14)));
// 勾选
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
  const cb=bs[0].querySelector('tbody tr input[type=checkbox]');
  if(cb) cb.click();
});
await qf.waitForTimeout(400);
await clickBtn(qf,'删除');
await qf.waitForTimeout(1000);
const boxTxt=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const x=Array.from(document.querySelectorAll('.el-message-box')).filter(vis)[0];
  return x? x.innerText.replace(/\n/g,' | ').slice(0,150):null;
});
console.log('确认框:', boxTxt);
// 点取消
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const x=Array.from(document.querySelectorAll('.el-message-box')).filter(vis)[0];
  const btn=Array.from(x.querySelectorAll('button')).find(y=>y.innerText.trim()==='取消');
  if(btn) btn.click();
});
await qf.waitForTimeout(1200);
const msgs=await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-message')).map(e=>e.innerText.replace(/\n/g,' ').trim()));
console.log('取消后msgs:', JSON.stringify(msgs));
await clickQuery(qf);
const after=await readTable(qf);
console.log('取消后行数:', after.rows.length, JSON.stringify(after.rows[0]?.slice(0,14)));
await b.close();

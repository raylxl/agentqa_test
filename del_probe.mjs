import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
import { readTable, setQuery, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
await closeDlgs(qf);
await clickTabJS(qf,'操作/分拣');
await clickBtn(qf,'重置'); await qf.waitForTimeout(500);
await setQuery(qf,'quoteName','SELF-DEL03-1216');
await clickQuery(qf);
const t=await readTable(qf);
console.log('命中:', JSON.stringify(t.rows.map(r=>r.join('|')).slice(0,2)));
// 勾选第一行复选框
const ck=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
  const tr=bs[0].querySelector('tbody tr');
  const cb=tr.querySelector('input[type=checkbox]');
  if(cb){ cb.click(); return true; }
  return false;
});
console.log('勾选:', ck);
await qf.waitForTimeout(500);
// 点删除
const d=await clickBtn(qf,'删除');
console.log('点删除:', d);
await qf.waitForTimeout(1200);
const box=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const x=Array.from(document.querySelectorAll('.el-message-box')).filter(vis)[0];
  return x? {txt:x.innerText.replace(/\n/g,' | ').slice(0,200)}:null;
});
console.log('确认框:', JSON.stringify(box));
await b.close();

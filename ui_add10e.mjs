import { connect, qframe } from './ui_lib.mjs';
import { clickTabJS } from './ui_clicktab.mjs';
const {b, p} = await connect();
const qf = qframe(p);

await clickTabJS(qf, '操作/分拣');
await qf.waitForTimeout(800);
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btns = Array.from(document.querySelectorAll('button')).filter(vis);
  const x = btns.find(x=>x.innerText.trim()==='新增');
  if(x) x.click();
});
await qf.waitForTimeout(1800);
// 打开费用名称下拉（第1个 select 的 wrapper）
const n = await qf.evaluate(()=>{
  const d = document.querySelector('.el-dialog');
  if(!d) return -1;
  const sels = Array.from(d.querySelectorAll('.el-select'));
  if(!sels.length) return -2;
  const s = sels[0];
  const w = s.querySelector('.el-select__wrapper') || s.querySelector('.el-input__wrapper') || s;
  w.click();
  return sels.length;
});
console.log('selects:', n);
await qf.waitForTimeout(1200);
const opts = await qf.evaluate(()=>{
  const items = Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>e.offsetWidth||e.offsetHeight);
  return items.map(e=>e.innerText.trim());
});
console.log('OPTIONS:', JSON.stringify(opts));
await b.close();

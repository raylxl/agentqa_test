import { connect, qframe } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);

// 打开费用名称下拉，选分拣费
await qf.evaluate(()=>{
  const d = document.querySelector('.el-dialog');
  const sels = Array.from(d.querySelectorAll('.el-select'));
  const s = sels[0];
  const w = s.querySelector('.el-select__wrapper') || s.querySelector('.el-input__wrapper') || s;
  w.click();
});
await qf.waitForTimeout(1000);
await qf.evaluate(()=>{
  const items = Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>e.offsetWidth||e.offsetHeight);
  const it = items.find(e=>e.innerText.trim()==='分拣费');
  if(it) it.click();
});
await qf.waitForTimeout(1200);
const st = await qf.evaluate(()=>{
  const d = document.querySelector('.el-dialog');
  const sels = Array.from(d.querySelectorAll('.el-select')).map(s=>({
    txt: (s.querySelector('.el-select__selected-item')?.innerText || s.innerText).replace(/\s+/g,' ').slice(0,14)
  }));
  return sels;
});
console.log('分拣费选定后:', JSON.stringify(st));
// 再切回操作费
await qf.evaluate(()=>{
  const d = document.querySelector('.el-dialog');
  const sels = Array.from(d.querySelectorAll('.el-select'));
  const s = sels[0];
  const w = s.querySelector('.el-select__wrapper') || s.querySelector('.el-input__wrapper') || s;
  w.click();
});
await qf.waitForTimeout(1000);
await qf.evaluate(()=>{
  const items = Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>e.offsetWidth||e.offsetHeight);
  const it = items.find(e=>e.innerText.trim()==='操作费');
  if(it) it.click();
});
await qf.waitForTimeout(1200);
const st2 = await qf.evaluate(()=>{
  const d = document.querySelector('.el-dialog');
  const sels = Array.from(d.querySelectorAll('.el-select')).map(s=>({
    txt: (s.querySelector('.el-select__selected-item')?.innerText || s.innerText).replace(/\s+/g,' ').slice(0,14)
  }));
  return sels;
});
console.log('切回操作费:', JSON.stringify(st2));
await b.close();

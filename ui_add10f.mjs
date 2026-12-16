import { connect, qframe } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);

// 当前应已展开下拉（操作费/分拣费）。先选 操作费
await qf.evaluate(()=>{
  const items = Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>e.offsetWidth||e.offsetHeight);
  const it = items.find(e=>e.innerText.trim()==='操作费');
  if(it) it.click();
});
await qf.waitForTimeout(1200);
const st1 = await qf.evaluate(()=>{
  const d = document.querySelector('.el-dialog');
  const sels = Array.from(d.querySelectorAll('.el-select')).map(s=>({
    txt: (s.querySelector('.el-select__selected-item')?.innerText || s.innerText).replace(/\s+/g,' ').slice(0,14)
  }));
  return sels;
});
console.log('操作费选定后:', JSON.stringify(st1));
await b.close();

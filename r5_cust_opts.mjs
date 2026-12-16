import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
const n = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const col = Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="customerCode"]')).filter(v)[0];
  const w = col.querySelector('.el-select__wrapper') || col.querySelector('input.el-input__inner');
  if(w) w.click();
  return true;
});
await qf.waitForTimeout(1500);
const list = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).map(x=>x.innerText.trim()));
console.log('count=', list.length);
console.log(JSON.stringify(list.slice(0,200)));
await b.close();

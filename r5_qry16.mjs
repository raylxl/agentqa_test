import { biz } from './biz_ui.mjs';
import { readTable, setQuery, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
// 取一个存在的客户名（从首行详情拿不到，改从查询下拉选）
// 找客户下拉选项
const opts = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const col = Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="customerCode"]')).filter(v)[0];
  return col? col.innerText.trim().slice(0,50): null;
});
console.log('customerCol:', JSON.stringify(opts));
// 点开客户输入框看下拉
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const col = Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="customerCode"]')).filter(v)[0];
  const w = col.querySelector('.el-select__wrapper') || col.querySelector('input.el-input__inner');
  if(w) w.click();
});
await qf.waitForTimeout(1200);
const list = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).map(x=>x.innerText.trim()).slice(0,10));
console.log('客户OPTS前10:', JSON.stringify(list));
await b.close();

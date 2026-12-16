import { biz } from './biz_ui.mjs';
import { readTable, setQuery, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
// 步骤1：客户=TESTQ7A 查询（原生下拉需选值；这里先验证能否用输入过滤）
await clickBtn(qf,'重置'); await qf.waitForTimeout(400);
const ok = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const col = Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="customerCode"]')).filter(vis)[0];
  if(!col) return 'no col';
  const s=col.querySelector('.el-select');
  (s.querySelector('.el-select__wrapper')||s).dispatchEvent(new MouseEvent('click',{bubbles:true}));
  return 'opened';
});
console.log('open customer sel:', ok);
await qf.waitForTimeout(800);
const opts = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).map(e=>e.innerText.replace(/\n/g,'/').trim()).slice(0,10));
console.log('customer options sample:', JSON.stringify(opts));
await qf.evaluate(()=>{ const t=document.querySelector('.el-tabs__header'); if(t) t.dispatchEvent(new MouseEvent('mousedown',{bubbles:true})); });
await b.close();

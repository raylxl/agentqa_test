import { biz, clickTabJS } from './biz_ui.mjs';
const {b,qf} = await biz();
await clickTabJS(qf,'操作/分拣');
// 用 evaluate 点击 .el-select__wrapper，然后看下拉
const r1 = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const col = Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="costCode"]')).filter(vis)[0];
  const info = col ? col.outerHTML.slice(0,300) : 'no col';
  const w = col ? (col.querySelector('.el-select__wrapper')||col.querySelector('.el-select')) : null;
  if(w) { w.dispatchEvent(new MouseEvent('click',{bubbles:true})); }
  return {info: info.slice(0,300), hasW: !!w};
});
console.log(JSON.stringify(r1,null,1));
await qf.waitForTimeout(1000);
const r2 = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const all = Array.from(document.querySelectorAll('.el-select-dropdown__item'));
  const visible = all.filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length));
  return {allCount: all.length, visCount: visible.length, texts: visible.slice(0,20).map(e=>e.innerText.trim()), html: all.slice(0,3).map(e=>e.className)};
});
console.log(JSON.stringify(r2,null,1));
await b.close();

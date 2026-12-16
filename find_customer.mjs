import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
const r=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="customerCode"]')).filter(vis)[0];
  if(!col) return 'no col';
  const s=col.querySelector('.el-select');
  (s.querySelector('.el-select__wrapper')||s).dispatchEvent(new MouseEvent('click',{bubbles:true}));
  return 'ok';
});
console.log(r);
await qf.waitForTimeout(700);
// 输入 TESTQ7A 过滤
await qf.evaluate(()=>{
  const inp=Array.from(document.querySelectorAll('.el-select__input')).find(x=>!!(x.offsetWidth||x.offsetHeight));
  if(inp){ inp.value='TESTQ7A'; inp.dispatchEvent(new Event('input',{bubbles:true})); }
});
await qf.waitForTimeout(1500);
const opts=await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).map(e=>e.innerText.replace(/\n/g,'/').trim()));
console.log('opts:', JSON.stringify(opts.slice(0,10)));
await b.close();

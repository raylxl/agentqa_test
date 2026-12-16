import { biz } from './biz_ui.mjs';
const {b,p,qf}=await biz();
const reqs=[];
p.on('request', r=>{ reqs.push(r.method()+' '+r.url().slice(0,150)); });
// 点开客户下拉，然后输入
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="customerCode"]')).filter(vis)[0];
  const s=col.querySelector('.el-select');
  (s.querySelector('.el-select__wrapper')||s).dispatchEvent(new MouseEvent('click',{bubbles:true}));
});
await qf.waitForTimeout(800);
await qf.evaluate(()=>{
  const inp=Array.from(document.querySelectorAll('.el-select__input')).find(x=>!!(x.offsetWidth||x.offsetHeight));
  if(inp){ inp.focus(); inp.value='TEST'; inp.dispatchEvent(new Event('input',{bubbles:true})); }
});
await qf.waitForTimeout(1800);
console.log(JSON.stringify(reqs.filter(u=>u.includes('gateway')||u.includes('search')||u.includes('customer')).slice(0,10),null,1));
console.log('all count', reqs.length);
await b.close();

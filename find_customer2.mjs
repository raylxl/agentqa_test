import { biz } from './biz_ui.mjs';
const {b,p,qf}=await biz();
const reqs=[];
p.on('request', r=>{ const u=r.url(); if(u.includes('gateway')||u.includes('cwbms')) reqs.push(r.method()+' '+u.slice(-90)); });
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="customerCode"]')).filter(vis)[0];
  const s=col.querySelector('.el-select');
  (s.querySelector('.el-select__wrapper')||s).dispatchEvent(new MouseEvent('click',{bubbles:true}));
});
await qf.waitForTimeout(1200);
console.log(JSON.stringify(reqs,null,1).slice(0,1500));
await b.close();

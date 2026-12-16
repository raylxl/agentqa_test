import { biz } from './biz_ui.mjs';
const {b,p,qf} = await biz();
// 监听网络请求
const urls=[];
p.on('request', r=>{ const u=r.url(); if(u.includes('gateway-ll')||u.includes('cwbms')) urls.push(u.slice(0,160)); });
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btn=Array.from(document.querySelectorAll('button')).filter(vis).find(x=>x.innerText.trim()==='查询');
  if(btn) btn.click();
});
await qf.waitForTimeout(2500);
console.log(JSON.stringify([...new Set(urls)].slice(0,20),null,1));
await b.close();

import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
import { clickBtn, readTable, setQuery, clickQuery } from './qry_lib.mjs';
const {b,p,qf} = await biz();
await closeDlgs(qf);
await clickTabJS(qf,'操作/分拣');
await qf.waitForTimeout(1500);
const st = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const b=Array.from(document.querySelectorAll('button')).filter(vis).find(x=>x.innerText.trim()==='导出');
  return b? {cls:b.className, dis:b.disabled, txt:b.innerText.trim()}:null;
});
console.log('导出按钮:', JSON.stringify(st));
const reqs=[];
p.on('request', r=>{ const u=r.url(); if(u.includes('gateway-ll')||u.includes('cwbms')) reqs.push(r.method()+' '+u.slice(-80)); });
await clickBtn(qf,'导出');
await qf.waitForTimeout(1500);
const mb=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const x=Array.from(document.querySelectorAll('.el-message-box')).filter(vis)[0];
  return x? x.innerText.replace(/\n/g,' | ').slice(0,120):null;
});
console.log('确认框:', mb);
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const x=Array.from(document.querySelectorAll('.el-message-box')).filter(vis)[0];
  if(x){ const btn=Array.from(x.querySelectorAll('button')).find(y=>y.innerText.trim()==='确认'); if(btn) btn.click(); }
});
await qf.waitForTimeout(3000);
console.log('reqs:', JSON.stringify(reqs.slice(0,15),null,1));
const msgs=await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-message')).map(e=>e.innerText.replace(/\n/g,' ').trim()));
console.log('msgs:', JSON.stringify(msgs));
await b.close();

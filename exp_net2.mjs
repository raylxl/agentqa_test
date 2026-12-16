import { biz } from './biz_ui.mjs';
const {b,p,qf} = await biz();
const reqs=[];
p.on('request', r=>{ const u=r.url(); if(u.includes('gateway-ll')||u.includes('cwbms')) reqs.push(r.method()+' '+u.slice(0,150)); });
// 当前状态检查
const st = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const b=Array.from(document.querySelectorAll('button')).filter(vis).find(x=>x.innerText.trim()==='导出');
  return {exp: b? {txt:b.innerText, cls:b.className, dis:b.disabled}:null,
    boxes: Array.from(document.querySelectorAll('.el-message-box')).filter(vis).map(e=>e.innerText.replace(/\n/g,' | ').slice(0,100)),
    msgs: Array.from(document.querySelectorAll('.el-message')).map(e=>e.innerText.replace(/\n/g,' ').trim())};
});
console.log('state:', JSON.stringify(st));
await b.close();

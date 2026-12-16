import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
const r = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btns=Array.from(document.querySelectorAll('button')).filter(vis).map(x=>({t:x.innerText.trim(), cls:x.className.slice(0,50), dis:x.disabled})).filter(x=>x.t);
  return btns;
});
console.log(JSON.stringify(r,null,1));
const msg=await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-message,.el-message-box')).map(e=>e.innerText.replace(/\n/g,' ').trim()));
console.log('msg:', JSON.stringify(msg));
await b.close();

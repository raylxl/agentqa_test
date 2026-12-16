import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
const r = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const mb=Array.from(document.querySelectorAll('.el-message-box')).filter(vis)[0];
  return mb? {txt: mb.innerText.replace(/\n/g,' | ').slice(0,400), title: mb.querySelector('.el-message-box__title')?.innerText||'', html: mb.outerHTML.slice(0,600)} : null;
});
console.log(JSON.stringify(r,null,1).slice(0,1200));
await b.close();

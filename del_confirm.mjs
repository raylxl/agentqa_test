import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
const r=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const x=Array.from(document.querySelectorAll('.el-message-box')).filter(vis)[0];
  if(!x) return 'no box';
  const btn=Array.from(x.querySelectorAll('button')).find(y=>y.innerText.trim()==='确认');
  if(btn){ btn.click(); return 'clicked'; }
  return 'no btn';
});
console.log(r);
await qf.waitForTimeout(2000);
const msgs=await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-message')).map(e=>e.innerText.replace(/\n/g,' ').trim()));
console.log('msgs:', JSON.stringify(msgs));
await b.close();

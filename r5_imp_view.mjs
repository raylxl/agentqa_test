import { biz } from './biz_ui.mjs';
const {b,p,qf} = await biz();
const has = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-message-box')).map(x=>x.innerText.replace(/\n/g,' | ')));
console.log('BOX:', JSON.stringify(has));
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const box=Array.from(document.querySelectorAll('.el-message-box')).filter(v).pop();
  if(!box) return;
  const btn=Array.from(box.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='确定');
  if(btn) btn.click();
});
await qf.waitForTimeout(3500);
console.log('pages:', p.context().pages().map(x=>x.url().slice(0,120)));
console.log('frames:', p.frames().map(f=>f.url().slice(0,110)));
const txt = await qf.evaluate(()=>document.body.innerText.slice(0,1500));
console.log('BODY:', txt.replace(/\n/g,' | ').slice(0,1500));
await b.close();

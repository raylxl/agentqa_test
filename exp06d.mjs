import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
// 点击确认
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const mb=Array.from(document.querySelectorAll('.el-message-box')).filter(vis)[0];
  const btn=Array.from(mb.querySelectorAll('button')).find(x=>x.innerText.trim()==='确认');
  if(btn) btn.click();
});
await qf.waitForTimeout(2500);
const r = await qf.evaluate(()=>{
  return {msgs:Array.from(document.querySelectorAll('.el-message')).map(e=>e.innerText.replace(/\n/g,' ').trim()),
    boxes:Array.from(document.querySelectorAll('.el-message-box')).filter(e=>!!(e.offsetWidth||e.offsetHeight)).map(e=>e.innerText.replace(/\n/g,' | ').slice(0,200))};
});
console.log(JSON.stringify(r,null,1));
await b.close();

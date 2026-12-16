import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
const r=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const inps=Array.from(d.querySelectorAll('input')).map(i=>({ph:i.placeholder, cls:i.className.slice(0,50), ty:i.type, val:i.value}));
  // 日期相关容器
  const dateCls=Array.from(d.querySelectorAll('[class*=date], [class*=picker]')).map(e=>e.className.slice(0,60)).slice(0,8);
  return {inps: inps.slice(0,25), dateCls};
});
console.log(JSON.stringify(r,null,1).slice(0,1500));
await b.close();

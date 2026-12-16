import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
// 点业务仓选择器（第 13 或 11 个 modelItem）
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const items=Array.from(d.querySelectorAll('.modelItem,.el-form-item,[dataindex]')).filter(x=>{
    const t=(x.innerText||'').trim().split('\n')[0];
    return t==='业务仓' && x.querySelector('.el-select');
  });
  const it=items[0];
  const s=it.querySelector('.el-select');
  (s.querySelector('.el-select__wrapper')||s).dispatchEvent(new MouseEvent('click',{bubbles:true}));
});
await qf.waitForTimeout(700);
const opts=await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).map(e=>e.innerText.replace(/\n/g,'/').trim()).slice(0,8));
console.log('业务仓 opts:', JSON.stringify(opts));
await qf.evaluate(()=>{
  const o=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length))[0];
  if(o) o.click();
});
await qf.waitForTimeout(700);
const st=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  return d.innerText.replace(/\n/g,' | ').slice(0,400);
});
console.log('选业务仓后:', st);
await b.close();

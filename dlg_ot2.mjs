import { biz, closeDlgs, openAdd } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf); await openAdd(qf,'操作/分拣');
// 操作费时订单类型：是否 disabled 的 select
const info = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const items=Array.from(d.querySelectorAll('.modelItem,.el-form-item,[dataindex]'));
  const it=items.find(x=>(x.innerText||'').trim().split('\n')[0]==='订单类型');
  const s=it.querySelector('.el-select');
  const inner=s.innerHTML;
  return {cls:s.className, hasDisabled: /is-disabled|disabled/.test(s.className), inner: inner.slice(0,300), txt:s.innerText.trim()};
});
console.log('操作费 订单类型控件:', JSON.stringify(info,null,1));
await closeDlgs(qf);

// 拦截费 订单类型
await openAdd(qf,'拦截费');
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const items=Array.from(d.querySelectorAll('.modelItem,.el-form-item,[dataindex]'));
  const it=items.find(x=>(x.innerText||'').trim().split('\n')[0]==='订单类型');
  const s=it.querySelector('.el-select'); (s.querySelector('.el-select__wrapper')||s).dispatchEvent(new MouseEvent('click',{bubbles:true}));
});
await qf.waitForTimeout(700);
console.log('拦截费 订单类型 下拉:', JSON.stringify(await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).map(e=>e.innerText.trim()))));
await closeDlgs(qf);
await b.close();

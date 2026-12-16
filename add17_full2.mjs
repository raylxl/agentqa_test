import { biz, clickTabJS, closeDlgs, openAdd } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf);
await clickTabJS(qf,'包装服务费'); await closeDlgs(qf);
await openAdd(qf,'包装服务费');
// 填 报价名称
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const inp=d.querySelector('input[placeholder="请输入报价名称"]') || d.querySelector('.modelItem input.el-input__inner');
  if(inp){ inp.value='包装_包材_0125'; inp.dispatchEvent(new Event('input',{bubbles:true})); inp.dispatchEvent(new Event('change',{bubbles:true})); }
});
// 结算流向 + 生效/失效日期
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const items=Array.from(d.querySelectorAll('.modelItem,.el-form-item,[dataindex]'));
  const it=items.find(x=>(x.innerText||'').trim().split('\n')[0].includes('结算流向'));
  const s=it.querySelector('.el-select'); (s.querySelector('.el-select__wrapper')||s).dispatchEvent(new MouseEvent('click',{bubbles:true}));
});
await qf.waitForTimeout(700);
const opts=await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).map(e=>e.innerText.trim()));
console.log('结算流向 opts:', JSON.stringify(opts));
await qf.evaluate(()=>{
  const o=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).find(e=>e.innerText.trim().includes('总部收业务仓'));
  if(o) o.click();
});
await qf.waitForTimeout(600);
// 日期
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const inps=Array.from(d.querySelectorAll('input'));
  // 找 placeholder 含 日期
  const dates=inps.filter(i=>i.placeholder.includes('日期'));
  if(dates[0]){ dates[0].value='2027-01-05'; dates[0].dispatchEvent(new Event('input',{bubbles:true})); dates[0].dispatchEvent(new Event('change',{bubbles:true})); }
  if(dates[1]){ dates[1].value='2027-01-25'; dates[1].dispatchEvent(new Event('input',{bubbles:true})); dates[1].dispatchEvent(new Event('change',{bubbles:true})); }
});
await qf.waitForTimeout(600);
const st=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  return d.innerText.replace(/\n/g,' | ').slice(0,500);
});
console.log('填后:', st);
await b.close();

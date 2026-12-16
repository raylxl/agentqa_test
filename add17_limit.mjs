import { biz, clickTabJS, closeDlgs, openAdd } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf);
await clickTabJS(qf,'包装服务费'); await closeDlgs(qf);
await openAdd(qf,'包装服务费');
// 选第一行包材（第一个下拉默认先选）
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const sels=Array.from(d.querySelectorAll('.el-select')).filter(vis);
  const s=sels[sels.length-1];
  (s.querySelector('.el-select__wrapper')||s).dispatchEvent(new MouseEvent('click',{bubbles:true}));
});
await qf.waitForTimeout(700);
await qf.evaluate(()=>{
  const o=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length))[0];
  if(o) o.click();
});
await qf.waitForTimeout(700);
// 单价输入：第3列 input
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const tr=d.querySelector('table.el-table__body tbody tr');
  const inps=tr.querySelectorAll('input');
  const priceInp=inps[2]||inps[inps.length-1];
  priceInp.value='1000000'; priceInp.dispatchEvent(new Event('input',{bubbles:true})); priceInp.dispatchEvent(new Event('change',{bubbles:true}));
});
await qf.waitForTimeout(500);
// 点确定
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const btn=Array.from(d.querySelectorAll('button')).find(x=>x.innerText.trim()==='确定');
  if(btn) btn.click();
});
await qf.waitForTimeout(2000);
const r=await qf.evaluate(()=>{
  return {msgs:Array.from(document.querySelectorAll('.el-message,.el-form-item__error,.el-message-box')).map(e=>e.innerText.replace(/\n/g,' ').trim()).slice(0,5),
    dlgOpen: !!Array.from(document.querySelectorAll('.el-dialog')).filter(e=>!!(e.offsetWidth||e.offsetHeight)).length};
});
console.log('越界提交结果:', JSON.stringify(r));
await b.close();

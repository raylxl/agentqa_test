import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
// 改基础价格：idx 2 (基础价格) 由1→2；续价 idx3 也改 2 保持一致? 用例说单价由1改为2
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const tr=d.querySelector('table.el-table__body tbody tr');
  const inps=tr.querySelectorAll('input');
  inps[2].value='2'; inps[2].dispatchEvent(new Event('input',{bubbles:true})); inps[2].dispatchEvent(new Event('change',{bubbles:true}));
});
await qf.waitForTimeout(500);
// 点确定
const ok=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const btn=Array.from(d.querySelectorAll('button')).find(x=>x.innerText.trim()==='确定');
  if(btn){ btn.click(); return true; }
  return false;
});
console.log('click 确定:', ok);
await qf.waitForTimeout(2000);
const msgs=await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-message')).map(e=>e.innerText.replace(/\n/g,' ').trim()));
console.log('msgs:', JSON.stringify(msgs));
await b.close();

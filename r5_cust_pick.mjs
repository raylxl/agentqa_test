import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
// 点选项
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const it=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).find(x=>x.innerText.includes('契约自测客户172'));
  if(it) it.click();
});
await qf.waitForTimeout(1200);
const r = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  return Array.from(dlg.querySelectorAll('.modelFormClass')).map(x=>{
    const lb=(x.querySelector('.leftColon')?.innerText||'').trim();
    return lb+':'+(x.innerText||'').replace(/\n/g,' ').trim().slice(0,40);
  }).join(' | ');
});
console.log(r.slice(0,800));
await b.close();

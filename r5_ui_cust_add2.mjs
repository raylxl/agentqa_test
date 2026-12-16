import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf);
await clickTabJS(qf,'操作/分拣');
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='新增');
  if(btn) btn.click();
});
await qf.waitForTimeout(2400);
// 费用名称 -> 分拣费
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  dlg.querySelector('.modelFormClass[dataindex="costCode"] .el-select__wrapper').click();
});
await qf.waitForTimeout(800);
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).find(x=>x.innerText.trim()==='分拣费'); if(it) it.click(); });
await qf.waitForTimeout(1200);
const st1 = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  return Array.from(dlg.querySelectorAll('.modelFormClass')).map(x=>{
    const lb=(x.querySelector('.leftColon')?.innerText||'').trim();
    return lb+':'+(x.innerText||'').replace(/\n/g,' ').trim().slice(0,30);
  }).join(' | ');
});
console.log('切分拣费后:', st1.slice(0,500));
await b.close();

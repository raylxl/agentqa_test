import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf);
await clickTabJS(qf,'装卸/出入库');
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='新增');
  if(btn) btn.click();
});
await qf.waitForTimeout(2200);
const read = async ()=>await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const out={};
  for(const c of dlg.querySelectorAll('.modelFormClass')){
    const lb=(c.querySelector('.leftColon')?.innerText||'').trim();
    const val=(c.querySelector('.el-form-item__content, .input-with-tooltip')?.innerText||'').replace(/\n/g,' ').trim().slice(0,60);
    const inp=c.querySelector('input');
    out[lb]= val || (inp? inp.value : '');
  }
  return out;
});
console.log('初始:', JSON.stringify(await read()));
// 打开费用名称下拉
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const c=dlg.querySelector('.modelFormClass[dataindex="costCode"] .el-select__wrapper');
  if(c) c.click();
});
await qf.waitForTimeout(1200);
const opts = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).map(x=>x.innerText.trim()));
console.log('费用名称OPTS:', JSON.stringify(opts));
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).find(x=>x.innerText.trim()==='卸车费'); if(it) it.click(); });
await qf.waitForTimeout(1500);
console.log('选卸车费后:', JSON.stringify(await read()));
await b.close();

import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); dlg.querySelector('.modelFormClass[dataindex="businessWhCode"] .el-select__wrapper').click(); });
await qf.waitForTimeout(800);
const all = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).map(x=>x.innerText.trim()));
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); dlg.querySelector('.el-dialog__title').dispatchEvent(new MouseEvent('mousedown',{bubbles:true})); });
await qf.waitForTimeout(500);
let found=null;
for(const wh of all){
  if(wh==='系统配置仓（不开放使用）') continue;
  await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); dlg.querySelector('.modelFormClass[dataindex="businessWhCode"] .el-select__wrapper').click(); });
  await qf.waitForTimeout(400);
  const ok = await qf.evaluate((w)=>{ const it=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).find(x=>x.innerText.trim()===w); if(it){ it.click(); return true;} return false; }, wh);
  await qf.waitForTimeout(500);
  await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); const btn=Array.from(dlg.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='确定'); if(btn) btn.click(); });
  await qf.waitForTimeout(1500);
  const r = await qf.evaluate(()=>({msgs:Array.from(document.querySelectorAll('.el-message')).map(x=>x.innerText.replace(/\n/g,' ').slice(0,60)), open: !!Array.from(document.querySelectorAll('.el-dialog')).filter(x=>x.offsetWidth).length}));
  const miss = r.msgs.join('').includes('不一致');
  if(!miss){ found=wh; console.log('HIT', wh, JSON.stringify(r)); break; }
}
console.log('found=', found);
await b.close();

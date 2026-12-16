import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf);
await clickTabJS(qf,'操作/分拣');
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='新增'); if(btn) btn.click(); });
await qf.waitForTimeout(2400);
// 选 特殊属性=贴单即发? 先看有无
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); dlg.querySelector('.modelFormClass[dataindex="specialAttributes"] .el-select__wrapper').click(); });
await qf.waitForTimeout(700);
const sa = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).map(x=>x.innerText.trim()));
console.log('特殊属性OPTS:', JSON.stringify(sa));
await b.close();

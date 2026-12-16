import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
// 取业务仓全部选项
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); dlg.querySelector('.modelFormClass[dataindex="businessWhCode"] .el-select__wrapper').click(); });
await qf.waitForTimeout(900);
const all = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).map(x=>x.innerText.trim()));
console.log('n=',all.length);
console.log(JSON.stringify(all));
await b.close();

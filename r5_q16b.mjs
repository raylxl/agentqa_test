import { biz, clickTabJS } from './biz_ui.mjs';
import { readTable, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
await clickTabJS(qf,'操作/分拣');
await clickBtn(qf,'重置'); await qf.waitForTimeout(500);
// 用客户下拉选 契约自测客户172（真实客户）
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="customerCode"]')).filter(v)[0]; const w=col.querySelector('.el-select__wrapper'); if(w) w.click(); });
await qf.waitForTimeout(700);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="customerCode"]')).filter(v)[0]; const i=col.querySelector('input'); i.focus(); i.value='契约'; i.dispatchEvent(new InputEvent('input',{bubbles:true,data:'契约',inputType:'insertText'})); });
await qf.waitForTimeout(1500);
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).find(x=>x.innerText.includes('契约自测客户172')); if(it) it.click(); });
await qf.waitForTimeout(900);
await clickQuery(qf);
let t = await readTable(qf);
console.log('步骤1(客户=契约自测客户172):', t.total, JSON.stringify(t.rows.slice(0,3).map(r=>r.slice(2,12))));
// 清空客户条件
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="customerCode"]')).filter(v)[0]; const clr=col.querySelector('.el-input__clear, .el-select__clear'); if(clr) clr.click(); const i=col.querySelector('input'); if(i){ i.value=''; i.dispatchEvent(new Event('input',{bubbles:true})); } });
await qf.waitForTimeout(800);
await clickQuery(qf);
t = await readTable(qf);
console.log('步骤2(清空客户):', t.total, 'rows=', t.rows.length, JSON.stringify(t.rows.slice(0,3).map(r=>r.slice(2,12))));
await b.close();

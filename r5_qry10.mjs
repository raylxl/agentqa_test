import { biz, clickTabJS } from './biz_ui.mjs';
import { readTable, setQuery, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.waitForTimeout(400);
await clickTabJS(qf,'操作/分拣');
await clickBtn(qf,'重置'); await qf.waitForTimeout(500);
// 组合：订单类型 B2C出库 / 特殊属性 贴单即发 / 客户 契约自测客户172 / 业务仓 成都直营仓 / 操作仓 (空)
// 这些是 el-select 查询控件，需要走下拉选择
const pick = async(id, text)=>{
  await qf.evaluate((i)=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="'+i+'"]')).filter(v)[0]; const w=col.querySelector('.el-select__wrapper'); if(w) w.click(); }, id);
  await qf.waitForTimeout(600);
  const ok = await qf.evaluate((t)=>{ const it=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).find(x=>x.innerText.trim()===t||x.innerText.includes(t)); if(it){ it.click(); return true; } return false; }, text);
  await qf.waitForTimeout(700);
  return ok;
};
console.log('订单类型:', await pick('orderType','B2C出库'));
console.log('特殊属性:', await pick('specialAttributes','贴单即发'));
console.log('客户:', await pick('customerCode','契约自测客户172'));
console.log('业务仓:', await pick('businessWhCode','成都直营仓'));
await clickQuery(qf);
let t = await readTable(qf);
console.log('五条件组合:', t.total, JSON.stringify(t.rows.map(r=>r.slice(2,12))));
await b.close();

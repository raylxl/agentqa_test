import { biz } from './biz_ui.mjs';
import { readTable, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
// 直接重置整体清空（不重置业务仓），只清特殊属性：用 重置 然后重设其它

// 方式B：点 重置 清空所有 -> 重选 订单类型B2B / 客户 / 业务仓（不选特殊属性）
await clickBtn(qf,'重置'); await qf.waitForTimeout(600);
const pick = async(id, text)=>{
  await qf.evaluate((i)=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="'+i+'"]')).filter(v)[0]; const w=col.querySelector('.el-select__wrapper'); if(w) w.click(); }, id);
  await qf.waitForTimeout(600);
  await qf.evaluate((t)=>{ const it=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).find(x=>x.innerText.trim()===t||x.innerText.includes(t)); if(it) it.click(); }, text);
  await qf.waitForTimeout(700);
};
await pick('orderType','B2B出库');
await pick('customerCode','契约自测客户172');
await pick('businessWhCode','成都直营仓');
await clickQuery(qf);
const t = await readTable(qf);
console.log('无特殊属性条件(B2B+客户+业务仓):', t.total, JSON.stringify(t.rows.map(r=>r.slice(2,14))));
await b.close();

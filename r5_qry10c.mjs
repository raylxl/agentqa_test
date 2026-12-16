import { biz, clickTabJS } from './biz_ui.mjs';
import { readTable, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
await clickTabJS(qf,'操作/分拣');
await clickBtn(qf,'重置'); await qf.waitForTimeout(500);
const pick = async(id, text)=>{
  await qf.evaluate((i)=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="'+i+'"]')).filter(v)[0]; const w=col.querySelector('.el-select__wrapper'); if(w) w.click(); }, id);
  await qf.waitForTimeout(600);
  await qf.evaluate((t)=>{ const it=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).find(x=>x.innerText.trim()===t||x.innerText.includes(t)); if(it) it.click(); }, text);
  await qf.waitForTimeout(700);
};
await pick('orderType','B2B出库');
await pick('specialAttributes','贴单即发');
await pick('customerCode','契约自测客户172');
await pick('businessWhCode','成都直营仓');
await clickQuery(qf);
const t = await readTable(qf);
console.log('四条件组合(B2B+贴单即发+客户+业务仓):', t.total, JSON.stringify(t.rows.map(r=>r.slice(2,14))));
await b.close();

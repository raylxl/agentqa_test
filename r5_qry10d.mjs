import { biz } from './biz_ui.mjs';
import { readTable, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
// 清空特殊属性（点 特殊属性 的 clear）
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const col=Array.from(document.querySelectorAll('.ztocc-search-div [dataindex="specialAttributes"]')).filter(v)[0]; const clr=col.querySelector('.el-input__clear,.el-select__clear,.el-icon'); if(clr) clr.click(); });
await qf.waitForTimeout(700);
await clickQuery(qf);
const t = await readTable(qf);
console.log('清空特殊属性后:', t.total, JSON.stringify(t.rows.map(r=>r.slice(2,14))));
await b.close();

import { biz, clickTabJS } from './biz_ui.mjs';
import { readTable, setQuery, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.waitForTimeout(400);
await clickTabJS(qf,'操作/分拣');
await clickBtn(qf,'重置'); await qf.waitForTimeout(500);
// 步骤1：客户=TESTQ7A
await setQuery(qf,'customerCode','TESTQ7A');
await clickQuery(qf);
let t = await readTable(qf);
console.log('步骤1(客户=TESTQ7A):', t.total, JSON.stringify(t.rows.slice(0,3).map(r=>r.slice(2,12))));
// 步骤2：清空客户，全部条件为空
await setQuery(qf,'customerCode','');
await clickQuery(qf);
t = await readTable(qf);
console.log('步骤2(全空):', t.total, 'rows=', t.rows.length, JSON.stringify(t.rows.slice(0,3).map(r=>r.slice(2,12))));
// 看查询区是否都空
const q = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  return Array.from(document.querySelectorAll('.ztocc-search-div [dataindex]')).filter(v).map(x=>x.getAttribute('dataindex')+'='+((x.querySelector('input')||{}).value||''));
});
console.log('查询区:', JSON.stringify(q));
await b.close();

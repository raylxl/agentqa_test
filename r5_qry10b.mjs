import { biz, clickTabJS } from './biz_ui.mjs';
import { readTable, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
// 订单类型=B2C出库 时，特殊属性贴单即发 的报价只有 Q16-02；但 Q16-02 订单类型=B2B出库
// -> 这次组合应命中 TESTQ7A-P09 的等价物，先看当前条件
const q = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  return Array.from(document.querySelectorAll('.ztocc-search-div [dataindex]')).filter(v).map(x=>x.getAttribute('dataindex')+'='+((x.querySelector('input')||{}).value||'')+'|'+(x.innerText||'').replace(/\n/g,' ').trim().slice(0,20));
});
console.log(JSON.stringify(q));
await b.close();

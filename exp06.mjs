import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
import { readTable, setQuery, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
await closeDlgs(qf);
await clickTabJS(qf,'操作/分拣');
// 用不存在报价编码制造空态
await clickBtn(qf,'重置'); await qf.waitForTimeout(400);
await setQuery(qf,'quoteCode','NOPE-XYZ-NODATA');
await clickQuery(qf);
const t=await readTable(qf);
console.log('空态列表:', JSON.stringify({n:t.rows.length, total:t.total, empty: await qf.evaluate(()=>document.body.innerText.includes('暂无数据'))}));
// 点导出
await clickBtn(qf,'导出');
await qf.waitForTimeout(1200);
const dlg=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  if(!d) return null;
  return {title:(d.querySelector('.el-dialog__title')?.innerText||'').trim(), txt:d.innerText.replace(/\n/g,' | ').slice(0,300)};
});
console.log('导出弹窗:', JSON.stringify(dlg));
await b.close();

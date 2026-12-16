// SEC-07：在 A 仓（成都直营仓）视角查看操作区按钮可见性与可用性
import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000); }
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()==='操作/分拣'); if(it) it.click(); });
await qf.waitForTimeout(1500);
// 读主操作区按钮的可见+disabled
const btns = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const all=Array.from(document.querySelectorAll('button')).filter(v);
  const names=['新增','删除','审核通过','审核驳回','导入','导出','查询','重置'];
  return names.map(n=>{ const bs=all.filter(x=>x.innerText.trim()===n); return {n, cnt:bs.length, dis:bs.map(x=>x.disabled||x.classList.contains('is-disabled')).slice(0,3)}; });
});
console.log(JSON.stringify(btns));
// 读表格行操作按钮是否可见
const rowops = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v); if(!bs.length) return 'no table'; const tr=bs[0].querySelector('tbody tr'); return tr? Array.from(tr.querySelectorAll('button')).filter(v).map(x=>x.innerText.trim()).filter(Boolean):'no tr'; });
console.log('row ops:', JSON.stringify(rowops));
await b.close();

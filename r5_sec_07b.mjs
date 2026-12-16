// 成都直营仓视角：勾选行 -> 看按钮状态；点「新增」看是否被拦截
import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000); }
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()==='操作/分拣'); if(it) it.click(); });
await qf.waitForTimeout(1500);
// 勾选第一行 checkbox
const chk = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v); const tr=bs[0].querySelector('tbody tr'); const cb=tr.querySelector('input[type=checkbox], .el-checkbox'); if(cb){ (cb.querySelector('input')||cb).click(); return 'checked'; } return 'no cb'; });
console.log('checkbox:', chk);
await qf.waitForTimeout(800);
const btns = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const all=Array.from(document.querySelectorAll('button')).filter(v);
  const names=['新增','删除','审核通过','审核驳回','导入','导出'];
  return names.map(n=>{ const bs=all.filter(x=>x.innerText.trim()===n); return {n, cnt:bs.length, dis:bs.map(x=>x.disabled||x.classList.contains('is-disabled')).slice(0,3)}; });
});
console.log('after check:', JSON.stringify(btns));
// 点「新增」看是否弹窗
const c = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const all=Array.from(document.querySelectorAll('button')).filter(v); const b=all.find(x=>x.innerText.trim()==='新增'); if(b){ b.click(); return 'clicked'; } return 'none'; });
console.log('click 新增:', c);
await qf.waitForTimeout(2000);
const res = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const ds=Array.from(document.querySelectorAll('.el-dialog')).filter(v); const msgs=Array.from(document.querySelectorAll('.el-message, .el-message-box')).filter(v).map(x=>x.innerText.trim().slice(0,120)); return {dlg: ds.length, dlgTitle: ds.length? (ds.pop().querySelector('.el-dialog__header')?.innerText.trim()||''):'', msgs}; });
console.log(JSON.stringify(res).slice(0,400));
await b.close();

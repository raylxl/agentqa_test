// 成都直营仓视角：逐个尝试 编辑/复制/删除/审核通过/审核驳回/导入
import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000); }
let qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
const clean = async ()=>{ await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); }); await qf.waitForTimeout(300); };
const clickOp = async (name)=>{
  await clean();
  const r = await qf.evaluate((n)=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const all=Array.from(document.querySelectorAll('button')).filter(v); const b=all.find(x=>x.innerText.trim()===n); if(!b) return 'no-btn'; if(b.disabled||b.classList.contains('is-disabled')) return 'disabled'; b.click(); return 'clicked'; }, name);
  await qf.waitForTimeout(1800);
  const res = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const ds=Array.from(document.querySelectorAll('.el-dialog')).filter(v); const msgs=Array.from(document.querySelectorAll('.el-message, .el-message-box')).filter(v).map(x=>x.innerText.trim().replace(/\n/g,' | ').slice(0,150)); return {dlg: ds.length, msgs}; });
  return {r, res};
};
await clean();
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()==='操作/分拣'); if(it) it.click(); });
await qf.waitForTimeout(1500);
// 勾选第一行
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v); const tr=bs[0]&&bs[0].querySelector('tbody tr'); if(tr){ const cb=tr.querySelector('.el-checkbox'); if(cb) cb.click(); } });
await qf.waitForTimeout(600);
for (const n of ['删除','审核通过','审核驳回']) {
  await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v); const tr=bs[0]&&bs[0].querySelector('tbody tr'); if(tr){ const cb=tr.querySelector('.el-checkbox'); if(cb && !cb.classList.contains('is-checked')) cb.click(); } });
  await qf.waitForTimeout(300);
  const o = await clickOp(n);
  console.log(n, JSON.stringify(o).slice(0,300));
}
for (const n of ['编辑','复制']) {
  await clean();
  const r = await qf.evaluate((nn)=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v); const tr=bs[0]&&bs[0].querySelector('tbody tr'); if(!tr) return 'no tr'; const btn=Array.from(tr.querySelectorAll('button')).find(x=>x.innerText.trim()===nn); if(!btn) return 'no-btn'; if(btn.disabled||btn.classList.contains('is-disabled')) return 'disabled'; btn.click(); return 'clicked'; }, n);
  await qf.waitForTimeout(1800);
  const res = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const ds=Array.from(document.querySelectorAll('.el-dialog')).filter(v); const msgs=Array.from(document.querySelectorAll('.el-message, .el-message-box')).filter(v).map(x=>x.innerText.trim().replace(/\n/g,' | ').slice(0,150)); return {dlg: ds.length, msgs}; });
  console.log('row '+n, r, JSON.stringify(res).slice(0,300));
}
await b.close();

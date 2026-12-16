// IMP-12：成都直营仓视角 包装服务费页签 总数 → 点导入 → 拦截 → 总数
import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000); }
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()==='包装服务费'); if(it) it.click(); });
await qf.waitForTimeout(1500);
const t1 = await qf.evaluate(()=>document.body.innerText.match(/共\s*(\d+)\s*条/)?.[0]||'');
console.log('导入前 包装服务费 总数:', t1);
const r = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const bs=Array.from(document.querySelectorAll('button')).filter(v); const b=bs.find(x=>x.innerText.trim()==='导入'); if(!b) return 'no-btn'; return {dis:b.disabled, cls:b.className.slice(0,60)}; });
console.log('导入按钮:', JSON.stringify(r));
const c = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const b=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='导入'); if(!b) return 'no-btn'; b.click(); return 'clicked'; });
await qf.waitForTimeout(1800);
const res = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const ds=Array.from(document.querySelectorAll('.el-dialog')).filter(v); const msgs=Array.from(document.querySelectorAll('.el-message, .el-message-box')).filter(v).map(x=>x.innerText.trim().replace(/\n/g,' | ').slice(0,120)); return {dlg:ds.length, msgs}; });
console.log('click:', c, JSON.stringify(res));
const t2 = await qf.evaluate(()=>document.body.innerText.match(/共\s*(\d+)\s*条/)?.[0]||'');
console.log('导入后 包装服务费 总数:', t2);
await b.close();

import { chromium } from 'playwright';
import fs from 'fs';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000); }
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
const reqs=[];
p.on('request', r=>{ const u=r.url(); if(u.includes('export')||u.includes('wbasic')) reqs.push({m:r.method(),u:u.slice(0,140),post:(r.postData()||'').slice(0,300)}); });
p.on('response', async r=>{ if(r.url().includes('quoteOperateSort/export')){ try { console.log('RESP:', (await r.text()).slice(0,400)); } catch(e){} } });
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.waitForTimeout(400);
// 切到 拦截费 页签再导出
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()==='拦截费'); if(it) it.click(); });
await qf.waitForTimeout(1500);
console.log('tab now:', await qf.evaluate(()=>document.querySelector('.el-tabs__item.is-active')?.innerText.trim()));
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='导出'); if(btn) btn.click(); });
await qf.waitForTimeout(1200);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const x=Array.from(document.querySelectorAll('.el-message-box')).filter(v)[0]; if(x){ const btn=Array.from(x.querySelectorAll('button')).find(y=>y.innerText.trim()==='确认'); if(btn) btn.click(); } });
await qf.waitForTimeout(4000);
console.log(JSON.stringify(reqs,null,1).slice(0,2000));
await b.close();

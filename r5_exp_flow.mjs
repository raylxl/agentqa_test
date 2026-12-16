import { chromium } from 'playwright';
import fs from 'fs';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const tag = process.argv[2] || 'x';
const outDir = '/tmp/exp';
fs.mkdirSync(outDir,{recursive:true});
// 强制回到业务页
await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'});
await p.waitForTimeout(4000);
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.waitForTimeout(600);
// 点导出
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='导出'); if(btn) btn.click(); });
await qf.waitForTimeout(1500);
const mb = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const x=Array.from(document.querySelectorAll('.el-message-box')).filter(v)[0]; return x? x.innerText.replace(/\n/g,' | ').slice(0,150):null; });
console.log('导出确认框:', mb);
// 点确认
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const x=Array.from(document.querySelectorAll('.el-message-box')).filter(v)[0]; if(x){ const btn=Array.from(x.querySelectorAll('button')).find(y=>y.innerText.trim()==='确认'); if(btn) btn.click(); } });
await qf.waitForTimeout(4000);
console.log('导出后 url:', p.url().slice(0,110));
// 找导出任务页签内容（外壳 frame）
const outer = p.frames()[0];
const taskTxt = await outer.evaluate(()=>document.body.innerText.replace(/\n+/g,' | ').slice(0,1200));
console.log('outer txt:', taskTxt.slice(0,600));
await b.close();

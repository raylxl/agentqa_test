// 成都直营仓视角：确认导出 -> 看是否跳任务页 / 能否下载
import { chromium } from 'playwright';
import fs from 'fs';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
// 目前应当有导出确认框
const box = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const x=Array.from(document.querySelectorAll('.el-message-box')).filter(v)[0]; return x? x.innerText.replace(/\n/g,' | ').slice(0,100):'no box'; });
console.log('box before:', box);
let cap=null;
p.on('response', async r=>{ if(r.url().includes('excelTask/queryPage')){ try{ cap=await r.json(); }catch(e){} } });
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const x=Array.from(document.querySelectorAll('.el-message-box')).filter(v)[0]; if(x){ const b=Array.from(x.querySelectorAll('button')).find(y=>y.innerText.trim()==='确认'); if(b) b.click(); } });
await p.waitForTimeout(5000);
console.log('url:', p.url());
const outer = p.frames()[0];
const txt = await outer.evaluate(()=>document.body.innerText.replace(/\n/g,' | ').slice(0,300));
console.log('outer txt:', txt.slice(0,200));
// 等 queryPage
await outer.waitForTimeout(2000);
const items = cap?.result?.items||[];
console.log('items[0]:', items[0] && JSON.stringify({f:items[0].fileName, d:items[0].dataNum, s:items[0].status}));
await b.close();

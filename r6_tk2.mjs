// 从最近一次 getPageList 请求里抓 authorization 头
import { chromium } from 'playwright';
import fs from 'fs';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000); }
let tk=null;
p.on('request', r=>{ if(r.url().includes('getPageList')){ const h=r.headers(); if(h['authorization']) tk=h['authorization']; } });
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
// 触发一次查询
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(btn) btn.click(); });
await p.waitForTimeout(3000);
if(tk){ fs.writeFileSync('/tmp/tk.txt', tk); console.log('TK saved len', tk.length, tk.slice(0,30)); } else console.log('no header captured');
await b.close();

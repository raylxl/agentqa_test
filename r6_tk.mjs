import { chromium } from 'playwright';
import fs from 'fs';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4000); }
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
const t = await qf.evaluate(()=>{ const o={}; for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); const v=localStorage.getItem(k); if(/token|auth/i.test(k)) o[k]=v.slice(0,40)+'...'; } return o; });
console.log(JSON.stringify(t,null,1));
// 找 token 值
const tk = await qf.evaluate(()=>{ for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); const v=localStorage.getItem(k); if(/^eyJ/.test(v||'')) return v; } return null; });
if(tk){ fs.writeFileSync('/tmp/tk.txt', tk); console.log('TK saved len', tk.length); } else console.log('no JWT found');
await b.close();

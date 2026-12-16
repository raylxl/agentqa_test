import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
if(!p.url().includes('warehouseOperationPrice')){ await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(4500); }
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); });
await qf.evaluate((t)=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()===t); if(it) it.click(); }, '操作/分拣');
await qf.waitForTimeout(1500);
const cols = await qf.evaluate(()=>Array.from(document.querySelectorAll('.ztocc-search-div [dataindex]')).map(x=>({di:x.getAttribute('dataindex'), label:(x.innerText||'').split('\n')[0].slice(0,20), tag:x.querySelector('input')?'input':(x.querySelector('.el-select')?'select':'other')})));
console.log(JSON.stringify(cols,null,1));
await b.close();

import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const reqs=[];
p.on('request', r=>{ const u=r.url(); if(/import|Import/.test(u)) reqs.push(r.method()+' '+u.slice(0,200)); });
await p.waitForTimeout(1500);
console.log('initial url', p.url());
await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'});
await p.waitForTimeout(4000);
reqs.length=0;
// 再打开导入任务页签？先看外壳有无“导入任务”页签入口
const outer = p.frames()[0];
const tabs = await outer.evaluate(()=>Array.from(document.querySelectorAll('.el-tabs__item')).map(x=>x.innerText.trim()));
console.log('outer tabs:', JSON.stringify(tabs));
console.log('reqs', JSON.stringify(reqs));
await b.close();

import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const reqs=[];
p.on('request', r=>{ const u=r.url(); if(/import/i.test(u)&&!u.includes('ai-assistant')) reqs.push(r.method()+' '+u.slice(0,220)); });
// 点导入任务页签
const outer = p.frames()[0];
await outer.evaluate(()=>{ const t=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()==='导入任务'); if(t) t.click(); });
await p.waitForTimeout(4000);
console.log('reqs:', reqs.join('\n'));
await b.close();

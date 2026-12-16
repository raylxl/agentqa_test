import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const reqs=[];
p.on('request', r=>{ const u=r.url(); if(u.includes('ztoeco.com')&&!u.includes('ai-assistant')) reqs.push(r.method()+' '+u.slice(0,170)); });
await p.reload({waitUntil:'domcontentloaded'});
await p.waitForTimeout(5000);
console.log(reqs.join('\n').slice(0,4000));
await b.close();

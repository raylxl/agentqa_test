import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
console.log('url=', p.url());
console.log(p.frames().map((f,i)=>i+': '+f.url().slice(0,120)).join('\n'));
await b.close();

import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const ctx = b.contexts()[0];
console.log('pages:', ctx.pages().length);
for(const [i,pg] of ctx.pages().entries()) console.log(i, pg.url().slice(0,120));
await b.close();

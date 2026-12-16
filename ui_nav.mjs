import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = b.contexts()[0].pages();
const p = pages.find(x => x.url().includes('jt-ll')) || pages[0];
// 导航到仓内作业价格
const url = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice';
await p.goto(url, {waitUntil:'domcontentloaded'});
await p.waitForTimeout(6000);
console.log('URL:', p.url());
const txt = await p.evaluate(() => document.body.innerText.slice(0,600));
console.log('TEXT:', txt.replace(/\n/g,' | ').slice(0,500));
// tabs
const tabs = await p.evaluate(() => Array.from(document.querySelectorAll('.el-tabs__item, [role=tab]')).map(e=>e.innerText.trim()).filter(Boolean));
console.log('TABS:', JSON.stringify(tabs));
await b.close();

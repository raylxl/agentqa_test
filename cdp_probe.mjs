import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = b.contexts()[0].pages();
for (const p of pages) {
  const url = p.url();
  let txt = '';
  try { txt = await p.evaluate(() => document.body.innerText.slice(0,400)); } catch(e){ txt='ERR '+e.message; }
  console.log('PAGE:', url);
  console.log('TEXT:', txt.replace(/\n/g,' | ').slice(0,300));
  console.log('---');
}
await b.close();

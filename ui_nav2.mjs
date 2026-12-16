import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = b.contexts()[0].pages();
const p = pages.find(x => x.url().includes('jt-ll')) || pages[0];
await p.waitForTimeout(4000);
const frames = p.frames();
console.log('FRAMES:', frames.length);
for (const f of frames) {
  console.log(' FRAME:', f.url().slice(0,120));
}
// 找 iframe 里的内容
for (const f of frames) {
  try {
    const t = await f.evaluate(()=>document.body.innerText.slice(0,200));
    console.log('  F-TEXT:', f.url().slice(0,60),'->', t.replace(/\n/g,' ').slice(0,150));
  } catch(e){}
}
await b.close();

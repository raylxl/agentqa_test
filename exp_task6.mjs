import { chromium } from 'playwright';
const b=await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages=b.contexts()[0].pages();
const p=pages.find(x=>x.url().includes('jt-ll.test.ztoeco.com/app'));
const f=p.mainFrame();
await f.waitForTimeout(5000);
const r=await f.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const tbs=Array.from(document.querySelectorAll('table')).filter(vis);
  const pane=document.querySelector('.el-tab-pane:not([style*="display:none"])');
  return {n:tbs.length, txt: document.body.innerText.replace(/\n/g,' | ').slice(0,600), frames: window.frames.length};
});
console.log(JSON.stringify(r,null,1).slice(0,1200));
await b.close();

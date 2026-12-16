import { chromium } from 'playwright';
const b=await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages=b.contexts()[0].pages();
const p=pages.find(x=>x.url().includes('jt-ll.test.ztoeco.com/app'));
const f=p.mainFrame();
await f.waitForTimeout(3000);
const r=await f.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  return {txt: document.body.innerText.replace(/\n/g,' | ').slice(0,500), rowsAll: document.querySelectorAll('tr').length,
    visTr: Array.from(document.querySelectorAll('tr')).filter(vis).length,
    hasOpSort: document.body.innerText.includes('操作分拣费')};
});
console.log(JSON.stringify(r,null,1));
await b.close();

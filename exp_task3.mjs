import { chromium } from 'playwright';
const b=await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages=b.contexts()[0].pages();
const p=pages.find(x=>x.url().includes('jt-ll.test.ztoeco.com/app'));
const f=p.mainFrame();
await f.waitForTimeout(1500);
const r=await f.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const pane = document.querySelector('.el-tab-pane:not([style*="display: none"])') || document.body;
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
  const rows=bs.length?Array.from(bs[0].querySelectorAll('tbody tr')).map(tr=>tr.innerText.replace(/\n/g,' | ').slice(0,250)):[];
  const ths=bs.length?Array.from(document.querySelectorAll('table.el-table__header')).filter(vis).flatMap(t=>Array.from(t.querySelectorAll('th')).map(e=>e.innerText.trim())):[];
  return {n:rows.length, rows:rows.slice(0,8), ths, txt: document.body.innerText.replace(/\n/g,' | ').slice(0,400)};
});
console.log(JSON.stringify(r,null,1).slice(0,2500));
await b.close();

import { chromium } from 'playwright';
const b=await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages=b.contexts()[0].pages();
const p=pages.find(x=>x.url().includes('jt-ll.test.ztoeco.com/app'));
const f=p.mainFrame();
const r=await f.evaluate(()=>{
  const rows=Array.from(document.querySelectorAll('.el-table-v2__row'));
  return {count:rows.length, sample: rows.slice(0,2).map(x=>x.innerText.replace(/\n/g,' | ').slice(0,150)),
   hasName: document.body.innerText.includes('操作分拣费20261216094637491')};
});
console.log(JSON.stringify(r,null,1));
await b.close();

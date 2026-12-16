import { chromium } from 'playwright';
const b=await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages=b.contexts()[0].pages();
const p=pages.find(x=>x.url().includes('jt-ll.test.ztoeco.com/app'));
const f=p.mainFrame();
const r=await f.evaluate(()=>{
  const rows=Array.from(document.querySelectorAll('.el-table-v2__row')).filter(x=>x.innerText.includes('操作分拣费20261216094637491'));
  if(!rows.length) return {rows:0};
  const row=rows[0];
  return {html: row.outerHTML.slice(0,2500)};
});
console.log(r.rows===0?'no rows':r.html);
await b.close();

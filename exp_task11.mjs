import { chromium } from 'playwright';
const b=await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages=b.contexts()[0].pages();
const p=pages.find(x=>x.url().includes('jt-ll.test.ztoeco.com/app'));
const f=p.mainFrame();
const r=await f.evaluate(()=>{
  const rows=Array.from(document.querySelectorAll('.el-table-v2__row')).filter(x=>x.innerText.includes('操作分拣费20261216094637491'));
  if(!rows.length) return {rows:0};
  const row=rows[0];
  const items=Array.from(row.querySelectorAll('button,span,div')).filter(x=>x.innerText.trim()==='下载' || x.innerText.trim()==='删除').map(x=>({t:x.innerText.trim(), tag:x.tagName, cls:x.className.slice(0,40)}));
  return {rows:rows.length, rowTxt: row.innerText.replace(/\n/g,' | ').slice(0,200), items};
});
console.log(JSON.stringify(r,null,1));
await b.close();

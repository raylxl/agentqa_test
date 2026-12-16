import { chromium } from 'playwright';
const b=await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages=b.contexts()[0].pages();
const p=pages.find(x=>x.url().includes('jt-ll.test.ztoeco.com/app'));
const f=p.mainFrame();
const r=await f.evaluate(()=>{
  const cells=Array.from(document.querySelectorAll('.el-table-v2__row-cell'));
  const dl=cells.filter(c=>c.innerText.trim()==='下载');
  const placeholder=Array.from(document.querySelectorAll('.el-table-v2__row-cell--placeholder'));
  // 所有含“下载”文本的元素
  const txtDl=Array.from(document.querySelectorAll('*')).filter(e=>e.children.length===0 && e.innerText && e.innerText.trim()==='下载').length;
  return {cells: cells.length, dlCells: dl.length, placeholders: placeholder.length, txtDl,
     headers: Array.from(document.querySelectorAll('.el-table-v2__header-cell')).map(h=>h.innerText.trim())};
});
console.log(JSON.stringify(r,null,1));
await b.close();

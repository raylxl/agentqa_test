import { chromium } from 'playwright';
const b=await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages=b.contexts()[0].pages();
const p=pages.find(x=>x.url().includes('jt-ll.test.ztoeco.com/app'));
const f=p.mainFrame();
const r=await f.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  // 找导出任务 pane：取包含“文件名称”的 pane
  const panes=Array.from(document.querySelectorAll('.el-tab-pane')).filter(vis);
  const pane=panes.find(x=>x.innerText.includes('文件名称')) || panes[0];
  if(!pane) return null;
  const rows=Array.from(pane.querySelectorAll('tbody tr')).map(tr=>Array.from(tr.querySelectorAll('td')).map(td=>td.innerText.replace(/\n/g,' ').trim()).join(' | '));
  const ths=Array.from(pane.querySelectorAll('thead th')).map(e=>e.innerText.trim()).filter(Boolean);
  return {ths, rows:rows.slice(0,5), n:rows.length, paneTxt:pane.innerText.replace(/\n/g,' | ').slice(0,300)};
});
console.log(JSON.stringify(r,null,1).slice(0,1500));
await b.close();

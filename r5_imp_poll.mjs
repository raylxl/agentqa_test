// 在导入结果页等待最新记录出现（刷新结果页）
import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const f = p.frames().find(x=>x.url().includes('wquote/importFile'));
for(let i=0;i<6;i++){
  const rows = await f.evaluate(()=>{
    const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v);
    if(!bs.length) return [];
    return Array.from(bs[0].querySelectorAll('tbody tr')).slice(0,2).map(tr=>Array.from(tr.querySelectorAll('td')).map(td=>td.innerText.replace(/\n/g,' ').trim()));
  });
  console.log(i, JSON.stringify(rows[0]));
  // click 查询 to refresh
  await f.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(btn) btn.click(); });
  await p.waitForTimeout(2000);
}
await b.close();

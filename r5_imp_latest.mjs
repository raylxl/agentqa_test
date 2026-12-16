// 抓取导入结果页最新一条记录的完整字段（含错误信息）
import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const f = p.frames().find(x=>x.url().includes('wquote/importFile'));
const rows = await f.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v);
  const trs=Array.from(bs[0].querySelectorAll('tbody tr')).slice(0,3);
  return trs.map(tr=>Array.from(tr.querySelectorAll('td')).map(td=>td.innerText.replace(/\n/g,' ').trim()));
});
for(const r of rows) console.log(JSON.stringify(r));
// 尝试点最新行「下载」捕获getImportErrorFileUrl 响应参数
await b.close();

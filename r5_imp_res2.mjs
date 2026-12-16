import { biz } from './biz_ui.mjs';
const {b,p} = await biz();
const f = p.frames().find(x=>x.url().includes('wquote/importFile'));
const r = await f.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v);
  const rows=Array.from(bs[0].querySelectorAll('tbody tr')).slice(0,3).map(tr=>Array.from(tr.querySelectorAll('td')).map(td=>td.innerText.replace(/\n/g,' ').trim()));
  return rows;
});
console.log(JSON.stringify(r,null,1));
await b.close();

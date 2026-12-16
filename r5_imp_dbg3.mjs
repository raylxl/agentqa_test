import { biz } from './biz_ui.mjs';
const {b,p} = await biz();
const f = p.frames().find(x=>x.url().includes('wquote/importFile'));
const info = await f.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v);
  const rows=Array.from(bs[0].querySelectorAll('tbody tr'));
  const r0=rows[0];
  const tds=Array.from(r0.querySelectorAll('td'));
  const last=tds[tds.length-1];
  return {tdCount: tds.length, lastHtml: last? last.outerHTML.slice(0,800):null};
});
console.log(JSON.stringify(info,null,1));
await b.close();

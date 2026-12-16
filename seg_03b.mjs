import { biz, closeDlgs, openAdd } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf); await openAdd(qf,'装卸/出入库');
const r = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const t=d.querySelector('table');
  const hdr = t? Array.from(t.querySelectorAll('th')).map(th=>th.innerText.trim()):[];
  const rows = t? Array.from(t.querySelectorAll('tbody tr')).map(tr=>tr.innerText.replace(/\n/g,' | ').trim()):[];
  // 明细区文字
  const block = d.innerText.replace(/\n/g,' | ');
  return {hdr, rows, block: block.slice(0,800)};
});
console.log(JSON.stringify(r,null,1));
await closeDlgs(qf);
await b.close();

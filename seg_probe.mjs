import { biz, closeDlgs, openAdd } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf); await openAdd(qf,'装卸/出入库');
const r = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const trs=Array.from(d.querySelectorAll('tbody tr')).filter(vis);
  return trs.map(tr=>{
    const tds=Array.from(tr.querySelectorAll('td')).map(td=>({
      txt:td.innerText.replace(/\n/g,' ').trim().slice(0,30),
      inputs: Array.from(td.querySelectorAll('input')).map(i=>({ty:i.type, dis:i.disabled, val:i.value, ph:i.placeholder.slice(0,10), cls:i.className.slice(0,30)}))
    }));
    return tds;
  });
});
console.log(JSON.stringify(r,null,1).slice(0,2500));
await closeDlgs(qf);
await b.close();

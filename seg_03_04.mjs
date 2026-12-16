import { biz, closeDlgs, openAdd } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf); await openAdd(qf,'装卸/出入库');

// 找「新增行」按钮
const btns = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  return Array.from(d.querySelectorAll('button')).filter(vis).map(x=>x.innerText.trim()).filter(Boolean);
});
console.log('dialog buttons:', JSON.stringify(btns));

// 填第1段结束重量=10
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const tr=d.querySelector('tbody tr');
  const inp=tr.querySelectorAll('td')[0].querySelector('input');
  inp.value='10'; inp.dispatchEvent(new Event('input',{bubbles:true})); inp.dispatchEvent(new Event('change',{bubbles:true}));
});
await qf.waitForTimeout(500);
// 点新增行
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const btn=Array.from(d.querySelectorAll('button')).filter(vis).find(x=>x.innerText.trim().includes('新增行'));
  if(btn) btn.click();
});
await qf.waitForTimeout(800);
const after = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  return Array.from(d.querySelectorAll('tbody tr')).filter(vis).map(tr=>Array.from(tr.querySelectorAll('td')).map(td=>td.innerText.replace(/\n/g,' ').trim().slice(0,40)));
});
console.log('after 新增行:', JSON.stringify(after,null,1));
await closeDlgs(qf);
await b.close();

import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
// 填 1000000（越界）
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const tr=d.querySelector('table.el-table__body tbody tr');
  const inps=tr.querySelectorAll('input');
  const priceInp=inps[inps.length-1];
  priceInp.value='1000000'; priceInp.dispatchEvent(new Event('input',{bubbles:true})); priceInp.dispatchEvent(new Event('change',{bubbles:true}));
});
await qf.waitForTimeout(500);
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const btn=Array.from(d.querySelectorAll('button')).find(x=>x.innerText.trim()==='确定');
  if(btn) btn.click();
});
await qf.waitForTimeout(2000);
const r=await qf.evaluate(()=>({msgs:Array.from(document.querySelectorAll('.el-message')).map(e=>e.innerText.replace(/\n/g,' ').trim()).slice(0,5), dlg: !!Array.from(document.querySelectorAll('.el-dialog')).filter(e=>!!(e.offsetWidth||e.offsetHeight)).length}));
console.log('越界1000000提交:', JSON.stringify(r));
await b.close();

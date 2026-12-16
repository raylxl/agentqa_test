import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
// 关闭弹窗
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); });
await qf.waitForTimeout(500);
// 点编辑
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
  const ops=Array.from(bs[0].querySelector('tbody tr').querySelectorAll('td')).pop();
  const btn=Array.from(ops.querySelectorAll('button,a,span')).find(x=>x.innerText.trim()==='编辑');
  if(btn) btn.click();
});
await qf.waitForTimeout(2000);
// 明细表里找单价输入框（基础价格或单价）
const r=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const tr=d.querySelector('table.el-table__body tbody tr');
  const inps=Array.from(tr?tr.querySelectorAll('input'):[]).map((i,idx)=>({idx, ty:i.type, val:i.value, cls:i.className.slice(0,30)}));
  return {ths:Array.from(d.querySelectorAll('table.el-table__header th')).map(e=>e.innerText.trim()), inps, dlgHead:d.innerText.replace(/\n/g,' | ').slice(0,200)};
});
console.log(JSON.stringify(r,null,1).slice(0,1200));
await b.close();

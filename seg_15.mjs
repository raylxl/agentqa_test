import { biz, closeDlgs, openAdd } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf); await openAdd(qf,'存储费');
// 存储费弹窗 计费维度默认托盘；看托盘明细字段
const r = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const ths=Array.from(d.querySelectorAll('table.el-table__header th')).map(e=>e.innerText.trim());
  const trs=Array.from(d.querySelectorAll('table.el-table__body tbody tr')).map(tr=>Array.from(tr.querySelectorAll('td')).map(td=>({t:td.innerText.replace(/\n/g,' ').trim().slice(0,30), inp: td.querySelector('input')?{v:td.querySelector('input').value, ph:td.querySelector('input').placeholder.slice(0,6)}:null})));
  return {ths, trs};
});
console.log('托盘维度:', JSON.stringify(r,null,1).slice(0,2000));
await closeDlgs(qf);
await b.close();

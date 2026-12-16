import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
// 再打开一次修改记录（可能上一次弹窗是旧的）
// 直接看当前是否有 dialog
let dlg=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  return d? {title:d.querySelector('.el-dialog__title')?.innerText, txt:d.innerText.replace(/\n/g,' | ').slice(0,300)}:null;
});
console.log('当前弹窗:', JSON.stringify(dlg));
await b.close();

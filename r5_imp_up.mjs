import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
const {b,p,qf} = await biz();
const tab = process.argv[2] || '操作/分拣';
const file = process.argv[3];
await closeDlgs(qf);
await clickTabJS(qf, tab);
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btn=Array.from(document.querySelectorAll('button')).filter(vis).find(x=>x.innerText.trim()==='导入');
  if(btn) btn.click();
});
await qf.waitForTimeout(1200);
// set input file
await qf.locator('input[type=file]').first().setInputFiles(file);
await qf.waitForTimeout(1200);
const st = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d = Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  return d? d.innerText.replace(/\n/g,' | ').slice(0,600):null;
});
console.log('AFTER FILE:', st);
// click 确定 in dialog
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d = Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  if(!d) return;
  const btn=Array.from(d.querySelectorAll('button')).filter(vis).find(x=>x.innerText.trim()==='确定');
  if(btn) btn.click();
});
await qf.waitForTimeout(3000);
const res = await qf.evaluate(()=>{
  const msgs = Array.from(document.querySelectorAll('.el-message, .el-message-box, .el-notification')).map(x=>x.innerText.replace(/\n/g,' | ').slice(0,500));
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d = Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  return {msgs, dlg: d? d.innerText.replace(/\n/g,' | ').slice(0,800): null};
});
console.log('RESULT:', JSON.stringify(res,null,1));
await b.close();

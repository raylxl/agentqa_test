import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
const {b,p,qf} = await biz();
const tab = process.argv[2] || '操作/分拣';
const file = process.argv[3];
const vis = ()=>true;
await closeDlgs(qf);
await clickTabJS(qf, tab);
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='导入');
  if(btn) btn.click();
});
await qf.waitForTimeout(1500);
const inp = await qf.$('.el-dialog input[type=file]');
console.log('inp?', !!inp);
await inp.setInputFiles(file);
await qf.waitForTimeout(1200);
const st = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d = Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  return d? d.innerText.replace(/\n/g,' | ').slice(0,600):null;
});
console.log('AFTER FILE:', st);
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d = Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  if(!d) return;
  const btn=Array.from(d.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='确定');
  if(btn) btn.click();
});
await qf.waitForTimeout(4000);
const res = await qf.evaluate(()=>{
  const msgs = Array.from(document.querySelectorAll('.el-message, .el-message-box, .el-notification')).map(x=>x.innerText.replace(/\n/g,' | ').slice(0,800));
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d = Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  return {msgs, dlg: d? d.innerText.replace(/\n/g,' | ').slice(0,900): null};
});
console.log('RESULT:', JSON.stringify(res,null,1));
await b.close();

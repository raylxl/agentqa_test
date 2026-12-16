import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf);
await clickTabJS(qf,'操作/分拣');
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='新增');
  if(btn) btn.click();
});
await qf.waitForTimeout(2500);
const ds = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  return Array.from(document.querySelectorAll('.el-dialog')).map(x=>({vis:v(x), cls:x.className.slice(0,60), title:x.querySelector('.el-dialog__title')?.innerText}));
});
console.log(JSON.stringify(ds));
const keys = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  return dlg? Array.from(dlg.querySelectorAll('[dataindex]')).map(x=>x.getAttribute('dataindex')).slice(0,30):[];
});
console.log('dataindex:', JSON.stringify(keys));
await b.close();

import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
const {b,p,qf} = await biz();
await closeDlgs(qf);
await clickTabJS(qf,'操作/分拣');
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btn=Array.from(document.querySelectorAll('button')).filter(vis).find(x=>x.innerText.trim()==='导入');
  if(btn) btn.click();
});
await qf.waitForTimeout(1500);
const info = await qf.evaluate(()=>{
  const d=Array.from(document.querySelectorAll('.el-dialog')).pop();
  return {
   nDlg: document.querySelectorAll('.el-dialog').length,
   dlgHtml: d? d.innerHTML.slice(0,1500):null,
   nFile: document.querySelectorAll('input[type=file]').length,
   allInputs: Array.from(document.querySelectorAll('.el-dialog input')).map(i=>({t:i.type,cls:i.className}))
  };
});
console.log(JSON.stringify(info,null,1).slice(0,3000));
await b.close();

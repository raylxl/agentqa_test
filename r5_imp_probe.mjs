import { biz, clickTabJS } from './biz_ui.mjs';
const {b,qf} = await biz();
await clickTabJS(qf,'操作/分拣');
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btn=Array.from(document.querySelectorAll('button')).filter(vis).find(x=>x.innerText.trim()==='导入');
  if(btn) btn.click();
});
await qf.waitForTimeout(1500);
const info = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d = Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const inputs = Array.from(document.querySelectorAll('input[type=file]')).map(i=>({acc:i.accept, hidden:!vis(i), cls:i.className}));
  return {dlg: d? d.innerText.replace(/\n/g,' | ').slice(0,800):null, inputs: inputs.slice(0,5), nDlg: document.querySelectorAll('.el-dialog').length};
});
console.log(JSON.stringify(info,null,1));
await b.close();

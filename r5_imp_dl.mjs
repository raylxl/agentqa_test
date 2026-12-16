import { biz, clickTabJS } from './biz_ui.mjs';
import fs from 'fs';
const {b,p,qf} = await biz();
await clickTabJS(qf,'操作/分拣');
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btn=Array.from(document.querySelectorAll('button')).filter(vis).find(x=>x.innerText.trim()==='导入');
  if(btn) btn.click();
});
await qf.waitForTimeout(1500);
const links = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  return Array.from(document.querySelectorAll('.el-dialog a, .el-dialog span')).filter(vis).map(x=>({tag:x.tagName, txt:x.innerText.trim().slice(0,40), href:x.getAttribute('href')||''}));
});
console.log(JSON.stringify(links,null,1).slice(0,1200));
await b.close();

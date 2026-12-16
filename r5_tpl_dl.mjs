import { biz, clickTabJS } from './biz_ui.mjs';
import fs from 'fs';
const {b,p,qf} = await biz();
const ctx = b.contexts()[0];
const outDir = '/tmp/tpl';
fs.mkdirSync(outDir,{recursive:true});
const dl = async (name)=>{
  const [d] = await Promise.all([
    p.waitForEvent('download',{timeout:15000}).catch(()=>null),
    qf.evaluate((n)=>{
      const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
      const el=Array.from(document.querySelectorAll('.el-dialog span')).filter(vis).find(x=>x.innerText.trim()===n);
      if(el) el.click();
    }, name)
  ]);
  if(!d){ console.log('FAIL dl', name); return; }
  const path = outDir+'/'+d.suggestedFilename();
  await d.saveAs(path);
  console.log('OK', name, '->', path, fs.statSync(path).size);
};
await clickTabJS(qf,'操作/分拣');
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btn=Array.from(document.querySelectorAll('button')).filter(vis).find(x=>x.innerText.trim()==='导入');
  if(btn) btn.click();
});
await qf.waitForTimeout(1200);
await dl('分拣费导入模版.xlsx');
await dl('操作费导入模版.xlsx');
await b.close();

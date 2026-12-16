import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
import fs from 'fs';
const {b,p,qf} = await biz();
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
  if(!d){ console.log('FAIL', name); return; }
  const path = outDir+'/'+d.suggestedFilename();
  await d.saveAs(path);
  console.log('OK', name, fs.statSync(path).size);
};
for(const tab of ['存储费','包装服务费','装卸/出入库','拦截费']){
  await closeDlgs(qf);
  await clickTabJS(qf, tab);
  await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const btn=Array.from(document.querySelectorAll('button')).filter(vis).find(x=>x.innerText.trim()==='导入');
    if(btn) btn.click();
  });
  await qf.waitForTimeout(1200);
  const names = await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    return Array.from(document.querySelectorAll('.el-dialog span')).filter(vis).map(x=>x.innerText.trim()).filter(x=>x.endsWith('.xlsx')||x.endsWith('.xls'));
  });
  console.log(tab, JSON.stringify(names));
  for(const n of names) await dl(n);
}
await b.close();

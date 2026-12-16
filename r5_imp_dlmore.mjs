import { biz } from './biz_ui.mjs';
import fs from 'fs';
const {b,p} = await biz();
const f = p.frames().find(x=>x.url().includes('wquote/importFile'));
const [d] = await Promise.all([
  p.waitForEvent('download',{timeout:25000}).catch(()=>null),
  f.evaluate(()=>{
    const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v);
    const rows=Array.from(bs[0].querySelectorAll('tbody tr'));
    // rows[17] / rows[18]
    const r=rows[18];
    const btn=Array.from(r.querySelectorAll('button')).find(x=>x.innerText.trim()==='下载');
    if(btn) btn.click();
  })
]);
if(!d){ console.log('no download'); process.exit(1); }
const path='/tmp/tpl/imp_old.xlsx';
await d.saveAs(path);
console.log('saved', fs.statSync(path).size);
await b.close();

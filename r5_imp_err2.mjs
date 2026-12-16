import { chromium } from 'playwright';
import fs from 'fs';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const f = p.frames().find(x=>x.url()==='http://jt-ll.test.ztoeco.com/#/wquote/importFile');
const [d] = await Promise.all([
  p.waitForEvent('download',{timeout:25000}).catch(()=>null),
  f.evaluate(()=>{
    const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v);
    const r0=Array.from(bs[0].querySelectorAll('tbody tr'))[0];
    const btn=Array.from(r0.querySelectorAll('button')).find(x=>x.innerText.trim()==='下载');
    if(btn) btn.click();
  })
]);
if(d){ await d.saveAs('/tmp/tpl/err_last.xlsx'); console.log('saved', fs.statSync('/tmp/tpl/err_last.xlsx').size); }
await b.close();

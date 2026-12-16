import { chromium } from 'playwright';
import fs from 'fs';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const outer = p.frames()[0];
const out = '/tmp/exp/last.xlsx';
let body=null;
p.on('response', async r=>{ if(r.url().includes('getFileUrl')){ try{ body=await r.json(); }catch(e){ body='non-json'; } } });
// 找第一行下载按钮（span 下载）
const ok = await outer.evaluate(()=>{
  const spans=Array.from(document.querySelectorAll('span')).filter(x=>x.innerText.trim()==='下载');
  if(spans[0]){ (spans[0].closest('button')||spans[0]).click(); return true; }
  return false;
});
console.log('click download:', ok);
await outer.waitForTimeout(4000);
console.log('getFileUrl:', JSON.stringify(body).slice(0,400));
let url = null;
try{ url = body && (body.result || (body.data && body.data.url) || body.data) }catch(e){}
if(typeof url==='string' && url.startsWith('http')){
  const r = await fetch(url);
  const buf = Buffer.from(await r.arrayBuffer());
  fs.writeFileSync(out, buf);
  console.log('saved', out, buf.length);
} else {
  console.log('no url parsed');
}
await b.close();

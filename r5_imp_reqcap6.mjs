import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
let rq=null, cap=null;
p.on('request', r=>{ if(r.url().includes('findImportFileList')) rq=r.postData(); });
p.on('response', async r=>{ if(r.url().includes('findImportFileList')){ try{ cap=await r.text(); }catch(e){} } });
const f = p.frames().find(x=>x.url()==='http://jt-ll.test.ztoeco.com/#/wquote/importFile');
await f.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='查询'); if(btn) btn.click(); });
await p.waitForTimeout(3000);
console.log('REQ:', rq);
try{ const j=JSON.parse(cap); const its=j.result.items.slice(0,6).map(x=>({f:x.originFileName,st:x.statusDesc,line:x.importLineSize,t:x.importSuccessTime,id:x.id})); console.log(JSON.stringify(its,null,1)); }catch(e){ console.log((cap||'').slice(0,600)); }
await b.close();

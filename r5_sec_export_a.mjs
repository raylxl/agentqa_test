// 成都直营仓视角 导出：监听所有网络，看导出到底发没发
import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const logs=[];
p.on('request', r=>{ const u=r.url(); if(!/\.(js|css|png|jpg|svg|woff2?|gif|ico)/.test(u) && /export|excelTask|quoteOperateSort|cwbms/i.test(u)) logs.push('[REQ] '+r.method()+' '+u.slice(0,150)+' '+(r.postData()||'').slice(0,120)); });
p.on('response', async r=>{ const u=r.url(); if(/export|excelTask|quoteOperateSort|cwbms/i.test(u)){ try{ const t=(await r.text()).slice(0,200); logs.push('[RESP] '+r.status()+' '+u.split('/').slice(-2).join('/')+' '+t); }catch(e){} } });
p.on('requestfailed', r=>{ if(/export|excelTask|cwbms/i.test(r.url())) logs.push('[FAIL] '+r.url().slice(0,120)+' '+(r.failure()?.errorText||'')); });
// 刷新页面（reload）
await p.reload({waitUntil:'domcontentloaded'});
await p.waitForTimeout(5000);
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
if(!qf){ console.log('no qf'); await b.close(); process.exit(0); }
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()==='操作/分拣'); if(it) it.click(); });
await qf.waitForTimeout(1500);
const st = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const bs=Array.from(document.querySelectorAll('button')).filter(v).filter(x=>['导出','新增','导入'].includes(x.innerText.trim())); return bs.map(x=>({t:x.innerText.trim(), cls:x.className.slice(0,60), dis:x.disabled})); });
console.log('btn states:', JSON.stringify(st));
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const b=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='导出'); if(b) b.click(); });
await qf.waitForTimeout(2500);
const box = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const x=Array.from(document.querySelectorAll('.el-message-box')).filter(v)[0]; return x? x.innerText.replace(/\n/g,' | ').slice(0,100):'no box'; });
console.log('box:', box);
console.log(logs.slice(-10).join('\n'));
await b.close();

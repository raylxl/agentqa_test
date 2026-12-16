import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
p.on('request', r=>{ if(/export|excelTask|quoteOperateSort/i.test(r.url())) console.log('[REQ]', r.method(), r.url().slice(0,150)); });
p.on('response', async r=>{ if(/export|excelTask|quoteOperateSort/i.test(r.url())){ try{ console.log('[RESP]', r.status(), r.url().split('/').slice(-2).join('/'), (await r.text()).slice(0,200)); }catch(e){} } });
p.on('requestfailed', r=>{ if(/export|excelTask/i.test(r.url())) console.log('[FAIL]', r.url().slice(0,100), r.failure()?.errorText); });
// 直接触发导出（按钮已是 loading，点也可能不灵）→ 刷新页面重置状态
await p.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/warehouseOperationPrice',{waitUntil:'domcontentloaded'});
await p.waitForTimeout(5000);
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-tabs__item')).find(x=>x.innerText.trim()==='操作/分拣'); if(it) it.click(); });
await qf.waitForTimeout(1500);
const st = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const b=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='导出'); return b? {dis:b.disabled, cls:b.className.slice(0,80)}:'no'; });
console.log('export btn:', JSON.stringify(st));
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const b=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='导出'); if(b) b.click(); });
await qf.waitForTimeout(1500);
console.log('box:', await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const x=Array.from(document.querySelectorAll('.el-message-box')).filter(v)[0]; return x? x.innerText.replace(/\n/g,' | ').slice(0,100):'no box'; }));
await b.close();

// 成都视角：详情弹窗是否带 url 参数？打开详情时看 url
import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
// 当前应已查到 CSF097548
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v); const tr=bs[0]&&bs[0].querySelector('tbody tr'); if(tr){ const btn=Array.from(tr.querySelectorAll('button')).find(x=>x.innerText.trim()==='详情'); if(btn) btn.click(); } });
await qf.waitForTimeout(1800);
console.log('url after detail:', p.url());
console.log('frame url:', qf.url());
// 看弹窗内是否有 a/link
const links = await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const ds=Array.from(document.querySelectorAll('.el-dialog')).filter(v); if(!ds.length) return 'no dlg'; const dl=ds.pop(); return Array.from(dl.querySelectorAll('a')).map(a=>a.href).slice(0,5); });
console.log('links:', JSON.stringify(links));
await b.close();

import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const p = b.contexts()[0].pages()[0];
const qf = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
// 点确定跳结果页
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const box=Array.from(document.querySelectorAll('.el-message-box')).filter(v).pop();
  if(box){ const btn=Array.from(box.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='确定'); if(btn) btn.click(); }
});
await p.waitForTimeout(4000);
const f = p.frames().find(x=>x.url()==='http://jt-ll.test.ztoeco.com/#/wquote/importFile');
if(!f){ console.log('no frame', p.url()); }
else {
  const rows = await f.evaluate(()=>{
    const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v);
    return Array.from(bs[0].querySelectorAll('tbody tr')).slice(0,4).map(tr=>Array.from(tr.querySelectorAll('td')).map(td=>td.innerText.replace(/\n/g,' ').trim()));
  });
  console.log(JSON.stringify(rows,null,1));
}
await b.close();

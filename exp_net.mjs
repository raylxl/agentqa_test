import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
import { clickBtn } from './qry_lib.mjs';
const {b,p,qf} = await biz();
await closeDlgs(qf);
await clickTabJS(qf,'操作/分拣');
const reqs=[];
p.on('request', r=>{ const u=r.url(); if(u.includes('gateway-ll')||u.includes('cwbms')||u.includes('download')) reqs.push(r.method()+' '+u.slice(0,140)); });
// 点导出
await clickBtn(qf,'导出');
await qf.waitForTimeout(1200);
// 点确认
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const mb=Array.from(document.querySelectorAll('.el-message-box')).filter(vis)[0];
  if(mb){ const btn=Array.from(mb.querySelectorAll('button')).find(x=>x.innerText.trim()==='确认'); if(btn) btn.click(); }
});
await qf.waitForTimeout(3000);
console.log(JSON.stringify(reqs,null,1).slice(0,2000));
await b.close();

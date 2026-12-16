import { biz, clickTabJS, closeDlgs, openAdd } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf);
await clickTabJS(qf,'包装服务费');
await closeDlgs(qf);
await openAdd(qf,'包装服务费');
// 填 报价名称
const info = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const items=Array.from(d.querySelectorAll('.modelItem,.el-form-item,[dataindex]'));
  const out={};
  for(const it of items){
    const first=(it.innerText||'').trim().split('\n')[0];
    out[first]= { hasInput: !!it.querySelector('input'), hasSel: !!it.querySelector('.el-select') };
  }
  return out;
});
console.log(JSON.stringify(info,null,1).slice(0,1200));
await b.close();

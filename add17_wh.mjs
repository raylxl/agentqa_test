import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
// 在弹窗里选业务仓（第一个 .el-select 类的业务仓）
const info=await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const items=Array.from(d.querySelectorAll('.modelItem,.el-form-item,[dataindex]'));
  return items.map((x,i)=>({i, t:(x.innerText||'').trim().split('\n')[0].slice(0,20)}));
});
console.log(JSON.stringify(info.slice(0,20)));
await b.close();

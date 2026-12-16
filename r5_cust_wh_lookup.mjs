import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
// 读接口响应: 客户下拉搜索时请求哪个接口带出归属仓
const p = qf.page();
const seen=[];
p.on('response', async r=>{
  if(/customer/i.test(r.url())){ try{ const t=await r.text(); if(t.length<3000) seen.push(r.url()+' :: '+t.slice(0,500)); }catch(e){} }
});
// 触发客户搜索
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); const w=dlg.querySelector('.modelFormClass[dataindex="customerCode"] .el-select__wrapper'); if(w) w.click(); });
await qf.waitForTimeout(500);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); const i=dlg.querySelector('.modelFormClass[dataindex="customerCode"] input'); i.focus(); i.value='契约'; i.dispatchEvent(new InputEvent('input',{bubbles:true,data:'契约',inputType:'insertText'})); });
await qf.waitForTimeout(2500);
console.log(seen.join('\n---\n').slice(0,1500));
await b.close();

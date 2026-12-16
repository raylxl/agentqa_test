import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
const p = qf.page();
const urls=[];
p.on('request', r=>{ if(/ztoeco/i.test(r.url())) urls.push(r.method()+' '+r.url().slice(0,160)); });
// 触发客户搜索
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); const w=dlg.querySelector('.modelFormClass[dataindex="customerCode"] .el-select__wrapper'); if(w) w.click(); });
await qf.waitForTimeout(500);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); const i=dlg.querySelector('.modelFormClass[dataindex="customerCode"] input'); i.focus(); i.value='契约'; i.dispatchEvent(new InputEvent('input',{bubbles:true,data:'契约',inputType:'insertText'})); });
await qf.waitForTimeout(2500);
console.log(urls.join('\n').slice(0,2000));
await b.close();

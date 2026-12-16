import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
// 点确定看是否报错（客户+上海仓 是否判归属不一致）
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const btn=Array.from(dlg.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='确定');
  if(btn) btn.click();
});
await qf.waitForTimeout(2500);
const msgs = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-message')).map(x=>x.innerText.replace(/\n/g,' | ').slice(0,200)));
console.log('MSG:', JSON.stringify(msgs));
await b.close();

import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
const {b,qf} = await biz();
await closeDlgs(qf);
await clickTabJS(qf,'包装服务费');
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='新增');
  if(btn) btn.click();
});
await qf.waitForTimeout(2200);
// 点击包材选择框
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const w=d.querySelector('.material-select .el-select__wrapper');
  if(w) w.click();
});
await qf.waitForTimeout(1200);
const opts1 = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).map(x=>x.innerText.trim()).slice(0,30));
console.log('点击后OPTS:', JSON.stringify(opts1));
// 输入 "邮政"
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const inp=d.querySelector('.material-select input.el-select__input');
  if(inp){ inp.value='邮政'; inp.dispatchEvent(new Event('input',{bubbles:true})); }
});
await qf.waitForTimeout(1500);
const opts2 = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).map(x=>x.innerText.trim()).slice(0,30));
console.log('输入邮政OPTS:', JSON.stringify(opts2));
await b.close();

import { biz, clickTabJS } from './biz_ui.mjs';
const {b,qf} = await biz();
await clickTabJS(qf,'包装服务费');
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='新增');
  if(btn) btn.click();
});
await qf.waitForTimeout(2000);
// 找包材耗材输入框
const info = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const rows=Array.from(d.querySelectorAll('table.el-table__body tbody tr'));
  const r0=rows[0];
  const tds=Array.from(r0.querySelectorAll('td'));
  return {tdCount: tds.length, r0: tds.map(td=>({txt:td.innerText.trim().slice(0,30), hasInp: !!td.querySelector('input'), ph: td.querySelector('input')?.placeholder||'', dis: td.querySelector('input')?.disabled})), ths: Array.from(d.querySelectorAll('thead th')).map(x=>x.innerText.trim())};
});
console.log(JSON.stringify(info,null,1).slice(0,2000));
// 选择业务仓松江仓先, 然后在包材输入"邮政"
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const inp=Array.from(d.querySelectorAll('table.el-table__body tbody tr td input')).find(x=>x.placeholder&&x.placeholder.includes('包材'));
  if(inp){ inp.focus(); inp.click(); inp.value='邮政'; inp.dispatchEvent(new Event('input',{bubbles:true})); }
});
await qf.waitForTimeout(1500);
const opts = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).map(x=>x.innerText.trim()).slice(0,20));
console.log('OPTS:', JSON.stringify(opts));
await b.close();

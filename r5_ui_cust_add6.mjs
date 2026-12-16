import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
// 填价格明细两行
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const rows=Array.from(dlg.querySelectorAll('table.el-table__body tbody tr'));
  const fill=(td,val)=>{ const i=td.querySelector('input'); i.value=val; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); };
  const r0=Array.from(rows[0].querySelectorAll('td'));
  fill(r0[1],'0.31'); fill(r0[2],'5');
  const r1=Array.from(rows[1].querySelectorAll('td'));
  fill(r1[1],'0.21'); fill(r1[2],'1');
});
await qf.waitForTimeout(800);
// 点确定
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const btn=Array.from(dlg.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='确定');
  if(btn) btn.click();
});
await qf.waitForTimeout(2500);
const r = await qf.evaluate(()=>({
  msgs: Array.from(document.querySelectorAll('.el-message')).map(x=>x.innerText.replace(/\n/g,' | ').slice(0,200)),
  dlgOpen: !!Array.from(document.querySelectorAll('.el-dialog')).filter(x=>x.offsetWidth).length
}));
console.log(JSON.stringify(r));
await b.close();

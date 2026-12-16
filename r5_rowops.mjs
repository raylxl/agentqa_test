import { biz } from './biz_ui.mjs';
import { setQuery, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.waitForTimeout(500);
const name = process.argv[2];
const op = process.argv[3] || '详情';
await clickBtn(qf,'重置'); await qf.waitForTimeout(400);
await setQuery(qf,'quoteName',name);
await clickQuery(qf);
if(op==='更多'){
  await qf.evaluate(()=>{
    const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v);
    const r0=Array.from(bs[0].querySelectorAll('tbody tr'))[0];
    const btn=Array.from(r0.querySelectorAll('button,span,a')).find(x=>x.innerText.trim()==='更多');
    if(btn) btn.click();
  });
  await qf.waitForTimeout(800);
  const menu = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-dropdown-menu__item')).filter(x=>x.offsetWidth).map(x=>x.innerText.trim()));
  console.log('菜单:', JSON.stringify(menu));
  await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-dropdown-menu__item')).filter(x=>x.offsetWidth).find(x=>x.innerText.trim()==='修改记录'); if(it) it.click(); });
  await qf.waitForTimeout(1500);
} else {
  await qf.evaluate((o)=>{
    const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(v);
    const r0=Array.from(bs[0].querySelectorAll('tbody tr'))[0];
    const btn=Array.from(r0.querySelectorAll('button,span,a')).find(x=>x.innerText.trim()===o);
    if(btn) btn.click();
  }, op);
  await qf.waitForTimeout(1800);
}
const d = await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const ds=Array.from(document.querySelectorAll('.el-dialog')).filter(v);
  const dlg=ds.pop();
  if(!dlg) return null;
  const hs=Array.from(dlg.querySelectorAll('table.el-table__header'));
  const ths=hs.length? Array.from(hs[0].querySelectorAll('thead th')).map(e=>e.innerText.trim()).filter(Boolean):[];
  const bs=Array.from(dlg.querySelectorAll('table.el-table__body'));
  const rows=bs.length? Array.from(bs[0].querySelectorAll('tbody tr')).map(tr=>Array.from(tr.querySelectorAll('td')).map(td=>td.innerText.replace(/\n/g,' ').trim())):[];
  const inputs=Array.from(dlg.querySelectorAll('input,textarea')).map(i=>({t:i.type||'textarea', dis:i.disabled, ro:i.readOnly, val:i.value}));
  const selects=Array.from(dlg.querySelectorAll('.el-select')).length;
  return {title: dlg.querySelector('.el-dialog__title')?.innerText?.trim(), ths, rows, inputs, selects, txt: dlg.innerText.replace(/\n+/g,' | ').slice(0,600)};
});
console.log(JSON.stringify(d,null,1).slice(0,2500));
await b.close();

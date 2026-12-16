import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
import { readTable, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
await closeDlgs(qf);
await clickTabJS(qf,'操作/分拣');
// 点第一行「更多」
const r = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const bs=Array.from(document.querySelectorAll('table.el-table__body')).filter(vis);
  const tr=bs[0].querySelector('tbody tr');
  const cells=Array.from(tr.querySelectorAll('td'));
  // 操作列是最后一列
  const ops=cells[cells.length-1];
  const btn=Array.from(ops.querySelectorAll('button, a, span')).find(x=>x.innerText.trim()==='更多');
  if(btn) btn.click();
  return {opsTxt: ops.innerText.replace(/\n/g,' | ').trim(), clicked: !!btn};
});
console.log('ops cell:', JSON.stringify(r));
await qf.waitForTimeout(700);
const menu = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  return Array.from(document.querySelectorAll('.el-dropdown-menu__item')).filter(vis).map(e=>e.innerText.trim());
});
console.log('dropdown menu:', JSON.stringify(menu));
// 点击 修改记录
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const it=Array.from(document.querySelectorAll('.el-dropdown-menu__item')).filter(vis).find(e=>e.innerText.trim()==='修改记录');
  if(it) it.click();
});
await qf.waitForTimeout(1500);
const dlg = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const ds=Array.from(document.querySelectorAll('.el-dialog,.el-drawer')).filter(vis);
  return ds.map(d=>({
    cls:d.className.slice(0,60),
    title:(d.querySelector('.el-dialog__title,.el-drawer__title')?.innerText||'').trim(),
    ths:Array.from(d.querySelectorAll('table th')).map(e=>e.innerText.trim()).filter(Boolean),
    nrows:d.querySelectorAll('table.el-table__body tbody tr').length,
    txt:d.innerText.replace(/\n/g,' | ').slice(0,400)
  }));
});
console.log('记录弹窗:', JSON.stringify(dlg,null,1).slice(0,1500));
await closeDlgs(qf);
await b.close();

// 通用：UI新增一条带客户的分拣费（客户=契约自测客户172, 业务仓=成都直营仓, 特殊属性=贴单即发可选）
import { biz, clickTabJS, closeDlgs } from './biz_ui.mjs';
const {b,qf} = await biz();
const qn = process.argv[2];
const wh = process.argv[3] || '成都直营仓';
const special = process.argv[4] || '';
await closeDlgs(qf);
await clickTabJS(qf,'操作/分拣');
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const btn=Array.from(document.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='新增'); if(btn) btn.click(); });
await qf.waitForTimeout(2400);
const sel = async(id, text)=>{
  await qf.evaluate((i)=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); dlg.querySelector('.modelFormClass[dataindex="'+i+'"] .el-select__wrapper').click(); }, id);
  await qf.waitForTimeout(700);
  await qf.evaluate((t)=>{ const it=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).find(x=>x.innerText.trim()===t||x.innerText.includes(t)); if(it) it.click(); }, text);
  await qf.waitForTimeout(900);
};
// 报价名称
await qf.evaluate((n)=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); const i=dlg.querySelector('.modelFormClass[dataindex="quoteName"] input'); i.value=n; i.dispatchEvent(new Event('input',{bubbles:true})); }, qn);
await sel('costCode','分拣费');
await sel('settFlow','总部收业务仓');
if(special) await sel('specialAttributes', special);
// 客户
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); dlg.querySelector('.modelFormClass[dataindex="customerCode"] .el-select__wrapper').click(); });
await qf.waitForTimeout(600);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); const i=dlg.querySelector('.modelFormClass[dataindex="customerCode"] input'); i.focus(); i.value='契约'; i.dispatchEvent(new InputEvent('input',{bubbles:true,data:'契约',inputType:'insertText'})); });
await qf.waitForTimeout(1800);
await qf.evaluate(()=>{ const it=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).find(x=>x.innerText.includes('契约自测客户172')); if(it) it.click(); });
await qf.waitForTimeout(900);
await sel('businessWhCode', wh);
// 日期
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); const e=dlg.querySelector('[dataindex="endDate"] input'); e.value='2031-06-30'; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true})); });
await qf.waitForTimeout(500);
// 价格明细
await qf.evaluate(()=>{
  const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop();
  const rows=Array.from(dlg.querySelectorAll('table.el-table__body tbody tr'));
  const fill=(td,val)=>{ const i=td.querySelector('input'); i.value=val; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); };
  const r0=Array.from(rows[0].querySelectorAll('td')); fill(r0[1],'0.41'); fill(r0[2],'5');
  const r1=Array.from(rows[1].querySelectorAll('td')); fill(r1[1],'0.31'); fill(r1[2],'1');
});
await qf.waitForTimeout(600);
await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); const btn=Array.from(dlg.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='确定'); if(btn) btn.click(); });
await qf.waitForTimeout(2500);
const r = await qf.evaluate(()=>({msgs:Array.from(document.querySelectorAll('.el-message')).map(x=>x.innerText.replace(/\n/g,' ').slice(0,80)), open: !!Array.from(document.querySelectorAll('.el-dialog')).filter(x=>x.offsetWidth).length}));
console.log(qn, JSON.stringify(r));
await b.close();

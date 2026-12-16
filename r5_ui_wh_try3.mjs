import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
const whs = ['陆潇雷上海青浦仓','陆潇雷总部直营仓','陆潇雷总部直营仓二','陆潇雷总部直营仓上海','陆潇雷上海青浦直营仓'];
for(const wh of whs){
  await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); dlg.querySelector('.modelFormClass[dataindex="businessWhCode"] .el-select__wrapper').click(); });
  await qf.waitForTimeout(600);
  const ok = await qf.evaluate((w)=>{ const it=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(x=>x.offsetWidth).find(x=>x.innerText.trim()===w); if(it){ it.click(); return true;} return false; }, wh);
  await qf.waitForTimeout(700);
  await qf.evaluate(()=>{ const v=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length); const dlg=Array.from(document.querySelectorAll('.el-dialog')).filter(v).pop(); const btn=Array.from(dlg.querySelectorAll('button')).filter(v).find(x=>x.innerText.trim()==='确定'); if(btn) btn.click(); });
  await qf.waitForTimeout(1800);
  const r = await qf.evaluate(()=>({msgs:Array.from(document.querySelectorAll('.el-message')).map(x=>x.innerText.replace(/\n/g,' ').slice(0,60)), open: !!Array.from(document.querySelectorAll('.el-dialog')).filter(x=>x.offsetWidth).length}));
  console.log(wh, ok, JSON.stringify(r));
  if(!r.open) break;
}
await b.close();

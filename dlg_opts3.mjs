import { biz, closeDlgs, openAdd } from './biz_ui.mjs';
const {b,qf} = await biz();
// 操作/分拣：费用名称切分拣费后看订单类型与计费维度
await closeDlgs(qf); await openAdd(qf,'操作/分拣');
await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const items=Array.from(d.querySelectorAll('.modelItem,.el-form-item,[dataindex]'));
  const it=items.find(x=>(x.innerText||'').trim().split('\n')[0].includes('费用名称'));
  const s=it.querySelector('.el-select'); (s.querySelector('.el-select__wrapper')||s).dispatchEvent(new MouseEvent('click',{bubbles:true}));
});
await qf.waitForTimeout(800);
await qf.evaluate(()=>{
  const o=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).find(e=>e.innerText.trim()==='分拣费');
  if(o) o.click();
});
await qf.waitForTimeout(800);
const after = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  return {orderType: d.innerText.replace(/\n/g,' | ').match(/订单类型\s*\|?\s*([^|]*)/)?.[1]?.trim(), txt: d.innerText.replace(/\n/g,' | ').slice(0,400)};
});
console.log('AFTER 分拣费:', JSON.stringify(after));
// 读订单类型文案
const ot = await qf.evaluate(()=>{
  const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
  const items=Array.from(d.querySelectorAll('.modelItem,.el-form-item,[dataindex]'));
  const out={};
  for(const it of items){
    const first=(it.innerText||'').trim().split('\n')[0];
    if(['订单类型','计费维度'].includes(first)){
      const s=it.querySelector('.el-select');
      out[first]= s? s.innerText.replace(/\n/g,' ').trim():null;
    }
  }
  return out;
});
console.log('分拣费 下拉值:', JSON.stringify(ot));
console.log('分拣费 计费维度选项:', JSON.stringify(await (async()=>{
  await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
    const items=Array.from(d.querySelectorAll('.modelItem,.el-form-item,[dataindex]'));
    const it=items.find(x=>(x.innerText||'').trim().split('\n')[0].includes('计费维度'));
    const s=it.querySelector('.el-select'); (s.querySelector('.el-select__wrapper')||s).dispatchEvent(new MouseEvent('click',{bubbles:true}));
  });
  await qf.waitForTimeout(700);
  const o=await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).map(e=>e.innerText.trim()));
  await qf.evaluate(()=>{const t=document.querySelector('.el-dialog__title'); if(t) t.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));});
  return o;
})()));
await closeDlgs(qf);

// 装卸/出入库：切卸车费/入库费看订单类型
for (const fe of ['卸车费','入库费']){
  await closeDlgs(qf); await openAdd(qf,'装卸/出入库');
  await qf.evaluate((v)=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
    const items=Array.from(d.querySelectorAll('.modelItem,.el-form-item,[dataindex]'));
    const it=items.find(x=>(x.innerText||'').trim().split('\n')[0].includes('费用名称'));
    const s=it.querySelector('.el-select'); (s.querySelector('.el-select__wrapper')||s).dispatchEvent(new MouseEvent('click',{bubbles:true}));
  }, fe);
  await qf.waitForTimeout(700);
  await qf.evaluate((v)=>{
    const o=Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).find(e=>e.innerText.trim()===v);
    if(o) o.click();
  }, fe);
  await qf.waitForTimeout(700);
  const ot2 = await qf.evaluate(()=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const d=Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
    const items=Array.from(d.querySelectorAll('.modelItem,.el-form-item,[dataindex]'));
    const it=items.find(x=>(x.innerText||'').trim().split('\n')[0]==='订单类型');
    const s=it? it.querySelector('.el-select'):null;
    return s? s.innerText.replace(/\n/g,' ').trim():null;
  });
  console.log(fe, '订单类型值:', JSON.stringify(ot2));
  await closeDlgs(qf);
}
await b.close();

import { biz, closeDlgs, openAdd } from './biz_ui.mjs';
const {b,qf} = await biz();

async function selOptsByText(qf, label){
  await qf.evaluate((lb)=>{
    const vis=(el)=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
    const d = Array.from(document.querySelectorAll('.el-dialog')).filter(vis).pop();
    // 找包含 label 文本的 modelItem，再取其内 el-select
    const items = Array.from(d.querySelectorAll('.modelItem, .el-form-item, [dataindex]'));
    let target=null;
    for(const it of items){
      const t=(it.innerText||'').trim().split('\n')[0];
      if(t===lb){ target=it; break; }
    }
    if(!target) return;
    const s = target.querySelector('.el-select');
    if(!s) return;
    (s.querySelector('.el-select__wrapper')||s).dispatchEvent(new MouseEvent('click',{bubbles:true}));
  }, label);
  await qf.waitForTimeout(800);
  const opts = await qf.evaluate(()=>Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)).map(e=>e.innerText.trim()));
  await qf.evaluate(()=>{ const t=document.querySelector('.el-dialog__title'); if(t) t.dispatchEvent(new MouseEvent('mousedown',{bubbles:true})); });
  await qf.waitForTimeout(300);
  return opts;
}

// 存储费
await closeDlgs(qf); await openAdd(qf,'存储费');
console.log('存储费 温层', JSON.stringify(await selOptsByText(qf,'温层')));
console.log('存储费 计费维度', JSON.stringify(await selOptsByText(qf,'计费维度')));
await closeDlgs(qf);

// 操作/分拣 费用名称/订单类型/计费维度
await openAdd(qf,'操作/分拣');
console.log('操作费-费用名称', JSON.stringify(await selOptsByText(qf,'费用名称')));
console.log('操作费-订单类型', JSON.stringify(await selOptsByText(qf,'订单类型')));
console.log('操作费-计费维度', JSON.stringify(await selOptsByText(qf,'计费维度')));
await closeDlgs(qf);

// 装卸/出入库
await openAdd(qf,'装卸/出入库');
console.log('装车费-费用名称', JSON.stringify(await selOptsByText(qf,'费用名称')));
console.log('装车费-订单类型', JSON.stringify(await selOptsByText(qf,'订单类型')));
await closeDlgs(qf);

// 拦截费
await openAdd(qf,'拦截费');
console.log('拦截费-订单类型', JSON.stringify(await selOptsByText(qf,'订单类型')));
console.log('拦截费-特殊属性', JSON.stringify(await selOptsByText(qf,'特殊属性')));
await closeDlgs(qf);

await b.close();

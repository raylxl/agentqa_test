const L = require('./p26_lib.js');
const sleep = ms => new Promise(r=>setTimeout(r,ms));
(async () => {
  const { b, page } = await L.attach();
  for (let i=0;i<6;i++){
    await page.keyboard.press('Escape').catch(()=>{});
    await sleep(400);
    const v = await page.evaluate(()=>Array.from(document.querySelectorAll('.el-overlay')).filter(o=>{const r=o.getBoundingClientRect();return r.height>0&&r.width>0}).length);
    console.log('esc',i,'vis overlays=',v);
    if (v===0) break;
  }
  // 仍可见的 overlay 强制隐藏（点取消）
  await page.evaluate(()=>{
    document.querySelectorAll('.el-overlay').forEach(o=>{
      const r=o.getBoundingClientRect(); if(r.height>0&&r.width>0){
        const btn=Array.from(o.querySelectorAll('button')).find(x=>['取消','关闭','×'].includes(x.textContent.trim()));
        if(btn) btn.click();
      }
    });
  }).catch(()=>{});
  await sleep(1000);
  const v2 = await page.evaluate(()=>Array.from(document.querySelectorAll('.el-overlay')).filter(o=>{const r=o.getBoundingClientRect();return r.height>0&&r.width>0}).length);
  console.log('final vis overlays=',v2);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

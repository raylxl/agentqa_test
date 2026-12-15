const L = require('./p26_lib.js');
const sleep = ms=>new Promise(r=>setTimeout(r,ms));
(async () => {
  const { b, page, call } = await L.attach();
  // 读角标函数
  const readBadge = () => page.evaluate(()=>{
    const els=Array.from(document.querySelectorAll('.el-badge__content'));
    const vis=els.filter(e=>e.offsetHeight>0).map(e=>(e.textContent||'').trim());
    return vis;
  });
  const f0=()=>page.frames()[0];
  console.log('初始角标:', JSON.stringify(await readBadge()));
  // 用 UI 筛：审核状态=审核通过
  // 先看页面上的查询条件控件
  const conds = await page.evaluate(()=>{
    const c=document.querySelector('.search-form, .query-form, form');
    return c? c.textContent.replace(/\s+/g,' ').slice(0,400) : 'no form';
  });
  console.log('查询区:', conds.slice(0,300));
  await b.close();
})().catch(e=>{console.error('ERR',e.message);process.exit(1);});

const L = require('./p26_lib.js');
const sleep = ms => new Promise(r=>setTimeout(r,ms));
(async () => {
  const { b, page, call } = await L.attach();
  const f0 = () => page.frames()[0];
  await page.keyboard.press('Escape').catch(()=>{});
  await sleep(800);
  await f0().locator('button:has-text("新增")').first().click({ timeout: 15000 });
  await sleep(3500);
  // 选客户 = 契约自测客户172（第4个select）
  await f0().locator('.el-dialog .el-select').nth(3).click({ timeout: 8000 });
  await sleep(2000);
  const r = await f0().evaluate(() => {
    const pops = Array.from(document.querySelectorAll('.el-select-dropdown')).filter(p=>p.offsetHeight>0);
    for (const pop of pops) {
      const it = Array.from(pop.querySelectorAll('.el-select-dropdown__item')).find(o=>o.textContent.includes('契约自测客户172'));
      if (it) { it.click(); return 'clicked'; }
    }
    return 'notfound';
  });
  await sleep(2000);
  // 看业务仓下拉（第5个select）选项
  await f0().locator('.el-dialog .el-select').nth(4).click({ timeout: 8000 });
  await sleep(2000);
  const opts = await f0().evaluate(() => {
    const pops = Array.from(document.querySelectorAll('.el-select-dropdown')).filter(p=>p.offsetHeight>0);
    return pops.map(p=>Array.from(p.querySelectorAll('.el-select-dropdown__item')).slice(0,15).map(i=>i.textContent.trim()));
  });
  console.log('选客户结果:', r);
  console.log('业务仓选项:', JSON.stringify(opts).slice(0,600));
  await page.keyboard.press('Escape').catch(()=>{});
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

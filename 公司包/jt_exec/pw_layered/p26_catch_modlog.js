const L = require('./p26_lib.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const { b, page, call } = await L.attach();
  const reqls = [];
  page.on('request', r => { if (/quotePlatformFee|modify|record|log/i.test(r.url())) reqls.push(r.method() + ' ' + r.url().replace('http://gateway-ll.test.ztoeco.com', '') + ' | ' + (r.postData() || '').slice(0, 200)); });
  // 造一条便于点开的行：查 name 'P26X10保真06'
  const q = await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 5, quoteName: 'P26X10保真06' });
  console.log('rows:', JSON.stringify((q.data && q.data.items || []).map(x => [x.id, x.quoteName, x.auditStatus])));
  const f0 = page.frames().find(f => f.url().includes('platformPrice')) || page.frames()[0];
  // 查询区填名称
  await f0.locator('input[placeholder="请输入"]').nth(0).fill('').catch(() => {});
  await f0.locator('input[placeholder="请输入"]').nth(1).fill('P26X10保真06', { timeout: 8000 }).catch(e => console.log('fill err', e.message));
  await f0.locator('button:has-text("查询")').first().click({ timeout: 8000 }).catch(e => console.log('click err', e.message));
  await sleep(3000);
  // 点 '更多' -> '修改记录'
  const r1 = await f0.evaluate(() => {
    const tb = document.querySelector('.el-table__body');
    if (!tb) return 'no-table';
    const tr = Array.from(tb.querySelectorAll('tr')).find(t => t.innerText.includes('P26X10保真06'));
    if (!tr) return 'no-row:' + tb.innerText.slice(0, 200);
    const more = Array.from(tr.querySelectorAll('button, a, span')).find(b => (b.textContent || '').trim() === '更多');
    if (more) { more.click(); return 'clicked-more'; }
    return 'btns:' + Array.from(tr.querySelectorAll('button, a')).map(b => b.textContent.trim()).join(',');
  });
  console.log('r1:', r1);
  await sleep(1200);
  const r2 = await f0.evaluate(() => {
    const items = Array.from(document.querySelectorAll('.el-dropdown-menu__item, .el-dropdown li, [class*=dropdown] li'));
    const mi = items.find(i => (i.textContent || '').trim().includes('修改记录'));
    if (mi) { mi.click(); return 'clicked-mi'; }
    return 'no-mi:' + items.map(i => i.textContent.trim()).join('|');
  });
  console.log('r2:', r2);
  await sleep(2500);
  console.log('REQS:\n' + reqls.join('\n'));
  const dlg = await f0.evaluate(() => {
    const d = document.querySelector('.el-dialog');
    if (!d) return { open: false };
    return { open: true, headers: Array.from(d.querySelectorAll('th')).map(x => x.innerText.trim()), rows: Array.from(d.querySelectorAll('.el-table__body tr')).map(tr => Array.from(tr.querySelectorAll('td')).map(td => td.innerText.trim().slice(0, 40))) };
  });
  console.log('DLG:', JSON.stringify(dlg).slice(0, 800));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

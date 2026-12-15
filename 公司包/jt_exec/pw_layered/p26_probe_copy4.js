const L = require('./p26_lib.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const { b, page, call } = await L.attach();
  const reqls = [];
  page.on('request', r => { if (/quotePlatformFee/i.test(r.url())) reqls.push(r.method() + ' ' + r.url().replace('http://gateway-ll.test.ztoeco.com', '') + ' | ' + (r.postData() || '').slice(0, 300)); });
  const f0 = page.frames().find(f => f.url().includes('platformPrice')) || page.frames()[0];
  // 打开特殊属性下拉（弹框内 第3个 select）
  const r1 = await f0.evaluate(() => {
    const dlg = Array.from(document.querySelectorAll('.el-dialog')).find(d => d.offsetParent !== null && (d.querySelector('.el-dialog__title')||{}).innerText.includes('复制'));
    if (!dlg) return 'no-dlg';
    const ss = Array.from(dlg.querySelectorAll('.el-select'));
    ss[2].click();
    return 'clicked-select2';
  });
  console.log('r1:', r1);
  await sleep(1200);
  const opts = await f0.evaluate(() => {
    const lis = Array.from(document.querySelectorAll('.el-select-dropdown__item')).map(x => x.innerText.trim());
    return lis;
  });
  console.log('opts:', JSON.stringify(opts));
  // 选 贴单即发
  const r2 = await f0.evaluate(() => {
    const it = Array.from(document.querySelectorAll('.el-select-dropdown__item')).find(x => x.innerText.trim() === '贴单即发');
    if (it) { it.click(); return 'selected'; }
    return 'not-found';
  });
  console.log('r2:', r2);
  await sleep(1000);
  // 点确定
  const r3 = await f0.evaluate(() => {
    const dlg = Array.from(document.querySelectorAll('.el-dialog')).find(d => d.offsetParent !== null && (d.querySelector('.el-dialog__title')||{}).innerText.includes('复制'));
    const btn = Array.from(dlg.querySelectorAll('button')).find(b => b.textContent.trim() === '确定');
    if (!btn) return 'no-btn';
    const rc = btn.getBoundingClientRect();
    return { x: rc.x + rc.width/2, y: rc.y + rc.height/2 };
  });
  console.log('r3:', JSON.stringify(r3));
  if (r3 && r3.x) { await page.mouse.click(r3.x, r3.y); }
  await sleep(4000);
  console.log('REQS:\n' + reqls.slice(-20).join('\n'));
  const q = await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 20, quoteName: 'P26复制保存C4' });
  console.log('rows after:', JSON.stringify((q.data.items||[]).map(x=>[x.id,x.quoteName,x.auditStatus,x.specialAttributeName||x.specialAttributes])));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

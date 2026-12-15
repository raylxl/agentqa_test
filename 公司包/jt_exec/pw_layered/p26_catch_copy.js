const L = require('./p26_lib.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const { b, page, call } = await L.attach();
  const reqls = [];
  page.on('request', r => { if (/quotePlatformFee|copy/i.test(r.url())) reqls.push(r.method() + ' ' + r.url().replace('http://gateway-ll.test.ztoeco.com', '') + ' | ' + (r.postData() || '').slice(0, 200)); });
  const f0 = page.frames().find(f => f.url().includes('platformPrice')) || page.frames()[0];
  // 清残留弹框
  for (let i=0;i<8;i++){ await page.keyboard.press('Escape').catch(()=>{}); await sleep(300); }
  const ov = await page.evaluate(() => Array.from(document.querySelectorAll('.el-overlay')).filter(e => e.offsetParent !== null).length).catch(()=>-1);
  console.log('visible overlays after ESC:', ov);
  // 查询
  await f0.locator('input[placeholder="请输入"]').nth(0).fill('').catch(() => {});
  await f0.locator('input[placeholder="请输入"]').nth(1).fill('P26复制保存C4', { timeout: 8000 }).catch(e => console.log('fill', e.message));
  await f0.locator('button:has-text("查询")').first().click({ timeout: 8000 }).catch(e => console.log('click', e.message));
  await sleep(3000);
  const r1 = await f0.evaluate(() => {
    const tb = document.querySelector('.el-table__body');
    if (!tb) return 'no-table';
    const tr = Array.from(tb.querySelectorAll('tr')).find(t => t.innerText.includes('P26复制保存C4'));
    if (!tr) return 'no-row';
    const btns = Array.from(tr.querySelectorAll('button, a, span')).map(b => b.textContent.trim());
    const cp = Array.from(tr.querySelectorAll('button, a, span')).find(b => b.textContent.trim() === '复制');
    if (cp) { cp.click(); return 'clicked-copy|btns=' + btns.join(','); }
    return 'btns=' + btns.join(',');
  });
  console.log('r1:', r1);
  await sleep(3500);
  console.log('REQS:\n' + reqls.slice(-25).join('\n'));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

const L = require('./p26_lib.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const { b, page, call } = await L.attach();
  const r = await call('/phecda/api/phecda/basic/dataChangeRecord/pageQueryList', { businessId: 'PTF092935', businessType: 'QUOTE_CLOUD_OTHER' });
  console.log('pageQueryList:', JSON.stringify(r).slice(0, 1200));
  // 详情接口：抓 UI 点'详情'的请求
  const reqls = [];
  const grep = [];
  page.on('request', q => { if (/dataChangeRecord|ChangeRecord|changeRecord/i.test(q.url())) reqls.push(q.method() + ' ' + q.url().replace('http://gateway-ll.test.ztoeco.com', '') + ' | ' + (q.postData() || '').slice(0, 300)); });
  const f0 = page.frames().find(f => f.url().includes('platformPrice')) || page.frames()[0];
  const d1 = await f0.evaluate(() => {
    const d = document.querySelector('.el-dialog');
    if (!d) return 'no-dlg';
    const tr = d.querySelector('.el-table__body tr');
    const btn = Array.from(tr.querySelectorAll('button, a, span')).find(b => (b.textContent || '').trim() === '详情');
    if (btn) { btn.click(); return 'clicked-detail'; }
    return 'btns:' + (tr ? Array.from(tr.querySelectorAll('button,a')).map(b => b.textContent.trim()).join(',') : 'no-tr');
  });
  console.log('d1:', d1);
  await sleep(2500);
  console.log('REQS2:', reqls.join('\n'));
  const dlg2 = await f0.evaluate(() => {
    const ds = Array.from(document.querySelectorAll('.el-dialog')).filter(d => d.offsetParent !== null);
    return ds.map(d => ({ title: (d.querySelector('.el-dialog__title') || {}).innerText || '', text: d.innerText.slice(0, 600) }));
  });
  console.log('DLG2:', JSON.stringify(dlg2).slice(0, 1500));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

const L = require('./p26_lib.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const { b, page, call } = await L.attach();
  const nm = 'P26复制保存C493898';
  const q = await L.qry(call, { quoteName: 'P26复制保存C4', pageSize: 20 });
  console.log('rows:', JSON.stringify((q.data.items||[]).map(x=>[x.id,x.quoteName,x.auditStatus])));
  const nm2 = (q.data.items||[]).find(x=>x.auditStatus===1)?.quoteName || nm;
  // 找非 /app/ frame
  let ff = null;
  for (const f of page.frames()) {
    if (f.url().includes('jt-ll.test.ztoeco.com/#/warehouse-menu') && !f.url().includes('/app/')) { ff = f; break; }
  }
  console.log('ff:', ff && ff.url());
  if (!ff) { await b.close(); return; }
  const ins = await ff.evaluate(() => Array.from(document.querySelectorAll('input')).filter(i=>i.offsetParent && i.className.includes('el-input__inner')).map((i,n)=>({n, ph:i.placeholder, v:i.value.slice(0,20), y: Math.round(i.getBoundingClientRect().y)})));
  console.log('ins:', JSON.stringify(ins).slice(0, 600));
  // 填第2个 placeholder=请输入 的（索引1）
  const cnt = await ff.evaluate(() => document.querySelectorAll('input[placeholder="请输入"]').length);
  console.log('placeholder-count:', cnt);
  await ff.locator('input[placeholder="请输入"]').nth(1).fill(nm2, { timeout: 8000 }).catch(e => console.log('fill', e.message));
  await sleep(600);
  const v = await ff.locator('input[placeholder="请输入"]').nth(1).inputValue().catch(e => 'err:'+e.message);
  console.log('value now:', v);
  await ff.locator('button:has-text("查询")').first().click({ timeout: 8000 }).catch(e => console.log('click', e.message));
  await sleep(3200);
  const trows = await ff.evaluate(nm2 => {
    const tb = document.querySelector('.el-table__body');
    return tb ? Array.from(tb.querySelectorAll('tr')).map(tr=>tr.innerText.replace(/\n/g,'|').slice(0,70)).slice(0,8) : 'no-tb';
  }, nm2);
  console.log('TROWS:', JSON.stringify(trows).slice(0, 900));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

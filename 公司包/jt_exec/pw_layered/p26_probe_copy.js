const L = require('./p26_lib.js');
const E = require('./p26_edit.js');
(async () => {
  const { b, call } = await L.attach();
  const nm = 'P26复制保存C4';
  const q = await L.qry(call, { quoteName: nm, pageSize: 10 });
  console.log('rows:', JSON.stringify((q.data.items||[]).map(x=>[x.id,x.quoteName,x.auditStatus])));
  const id = (q.data.items||[])[0].id;
  // 尝试常见复制路径
  for (const p of ['/phecda/api/cwbms/quotePlatformFee/copy', '/phecda/api/cwbms/quotePlatformFee/copyQuote', '/phecda/api/cwbms/quotePlatformFee/clone', '/phecda/api/cwbms/quotePlatformFee/copyById']) {
    const r = await call(p, { id });
    console.log(p, '=>', JSON.stringify(r).slice(0, 120));
  }
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

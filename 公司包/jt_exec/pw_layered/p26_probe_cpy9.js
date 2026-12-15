const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  const q = await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page:1, pageSize:20, quoteName:'P26复制保存C4' });
  console.log('api rows:', JSON.stringify((q.data&&q.data.items||[]).map(x=>[x.id,x.quoteName,x.auditStatus])));
  const q2 = await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page:1, pageSize:5 });
  console.log('total:', q2.data && q2.data.total, 'n=', (q2.data.items||[]).length);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

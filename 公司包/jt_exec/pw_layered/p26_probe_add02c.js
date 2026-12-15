const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  const q = await L.qry(call, { quoteCode: 'PTF091369', pageSize: 10 });
  console.log('91369:', JSON.stringify(q.data.items || []).slice(0, 500));
  const q2 = await L.qry(call, { quoteName: 'P26必填校验A1', pageSize: 20 });
  console.log('mine:', JSON.stringify((q2.data.items||[]).map(x=>[x.id,x.quoteName,x.auditStatus])));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

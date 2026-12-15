const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  const ids = [92896, 92899];
  for (const id of ids) {
    const d = await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id });
    const x = d.data || {};
    console.log(id, x.quoteName, '| audit=', x.auditStatus, '| eff=', x.efficientStatus, '|', x.dateRange, '| code=', x.quoteCode);
  }
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

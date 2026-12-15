const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  for (const id of [92922, 92910, 92926, 92924, 92923, 92899, 92896]) {
    const d = await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id });
    if (!d.data) { console.log(id, 'gone'); continue; }
    const x = d.data;
    const r = await L.del(call, [id]);
    console.log(id, 'audit='+x.auditStatus, x.dateRange, '=>', (r.statusCode||r.code), (r.message||'').slice(0,40));
  }
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

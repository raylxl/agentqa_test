const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  const q = await L.qry(call, { page: 1, pageSize: 3 });
  const it = ((q.data||{}).items||[])[0];
  console.log('list item keys:', Object.keys(it||{}).join(','));
  console.log('eff-ish:', Object.fromEntries(Object.entries(it||{}).filter(([k])=>/eff|status|state|valid/i.test(k))));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

const L = require('./p26_lib.js');
const E = require('./p26_edit.js');
(async () => {
  const { b, call } = await L.attach();
  const TS = process.argv[2] || '';
  const q = await L.qry(call, { quoteName: 'P26G6机制01', pageSize: 50 });
  console.log((q.data.items||[]).map(x => `${x.id}|${x.quoteName}|a${x.auditStatus}`).join('\n'));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

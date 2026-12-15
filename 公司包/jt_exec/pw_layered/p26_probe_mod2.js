const L = require('./p26_lib.js');
const E = require('./p26_edit.js');
(async () => {
  const { b, call } = await L.attach();
  const r = await E.modrec(call, 'PTF092946');
  console.log('total=', r.total, JSON.stringify(r.items.map(x => [x.id, x.version, x.changeSummary])).slice(0, 300));
  if (r.items[0]) {
    const d = await E.modDetail(call, r.items[0].id);
    console.log('DETAIL:', JSON.stringify(d).slice(0, 1200));
  }
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

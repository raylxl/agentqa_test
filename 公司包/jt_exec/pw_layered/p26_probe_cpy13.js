const L = require('./p26_lib.js');
const E = require('./p26_edit.js');
(async () => {
  const { b, call } = await L.attach();
  const q = await L.qry(call, { quoteName: 'P26复制保存C4', pageSize: 30 });
  console.log('rows:', JSON.stringify((q.data.items||[]).map(x=>[x.id,x.quoteName,x.auditStatus])));
  // 最新一条副本：92988
  const d = await E.detail(call, 92988);
  console.log('NEW spAttr=', d && d.specialAttributes, 'spName=', d && d.specialAttributeName);
  const o = await E.detail(call, 92987);
  console.log('ORIG spAttr=', o && o.specialAttributes, 'spName=', o && o.specialAttributeName);
  console.log('NEW det:', JSON.stringify((d && d.quoteDetailList||[]).map(x=>[x.beginValue,x.endValue,x.unitPrice])));
  console.log('ORG det:', JSON.stringify((o && o.quoteDetailList||[]).map(x=>[x.beginValue,x.endValue,x.unitPrice])));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

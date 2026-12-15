const L = require('./p26_lib.js');
const E = require('./p26_edit.js');
(async () => {
  const { b, call } = await L.attach();
  const d = await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id: 92988 });
  console.log('detail 92988:', JSON.stringify(d).slice(0, 400));
  for (const kw of [{ quoteCode: 'PTF092988' }, { id: 92988 }]) {
    const q = await L.qry(call, Object.assign({ pageSize: 10 }, kw));
    console.log(JSON.stringify(kw), '=>', JSON.stringify((q.data && q.data.items || []).map(x => [x.id, x.quoteName, x.auditStatus, x.specialAttributeName || x.specialAttributes])));
  }
  // 查所有 P26复制保存C4 含副本
  const q2 = await L.qry(call, { quoteName: '副本', pageSize: 10 });
  console.log('副本 rows:', JSON.stringify((q2.data.items||[]).slice(0,5).map(x=>[x.id,x.quoteName,x.auditStatus])));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

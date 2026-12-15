const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  // 从现有数据抽样，找 customerCode + businessWhCode 的合法配对
  const q = await L.qry(call, { page: 1, pageSize: 100 });
  const items = (q.data && q.data.items) || [];
  const pairs = new Map();
  for (const x of items) {
    if (x.customerCode && x.businessWhCode) pairs.set(x.customerCode, x.businessWhCode + '|' + (x.businessWhName||'') + ' / ' + (x.customerName||''));
  }
  console.log('合法客户-仓配对:', pairs.size);
  for (const [k,v] of pairs) console.log('  ', k, '->', v);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

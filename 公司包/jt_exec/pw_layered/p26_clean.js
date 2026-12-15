const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  // 清理 P26 前缀的残留数据
  let all = [];
  for (let p = 1; p <= 6; p++) {
    const q = await L.qry(call, { page: p, pageSize: 100, quoteName: 'P26' });
    const items = (q.data && q.data.items) || [];
    if (!items.length) break;
    all = all.concat(items);
  }
  console.log('found P26 rows:', all.length);
  const delIds = all.filter(x => x.auditStatus === 0).map(x => x.id);
  console.log('deletable(未审核):', delIds.length, '| 非未审核:', all.filter(x=>x.auditStatus!==0).length);
  if (delIds.length) {
    // 分批删（delete 整批事务，1条受限全回滚）
    for (let i = 0; i < delIds.length; i += 5) {
      const chunk = delIds.slice(i, i + 5);
      const d = await L.del(call, chunk);
      console.log('del', chunk.length, JSON.stringify(d).slice(0, 120));
    }
  }
  // 非未审核的：先驳回可删？ 驳回态也不可删。只能留着。列出
  const stay = all.filter(x => x.auditStatus !== 0);
  if (stay.length) console.log('残留非未审核:', stay.map(x=>x.id+'|'+x.quoteName+'|a'+x.auditStatus).join(', '));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  // 扫全部数据（多页）找 customerName 包含 契约自测客户172 的
  let found = null;
  for (let p = 1; p <= 4; p++) {
    const q = await L.qry(call, { page: p, pageSize: 100 });
    const items = (q.data && q.data.items) || [];
    for (const x of items) {
      if ((x.customerName||'').includes('契约自测客户172')) { found = x; break; }
    }
    if (found) break;
  }
  console.log('契约自测客户172 行:', found ? JSON.stringify({code:found.customerCode, name:found.customerName, biz:found.businessWhCode, bizName:found.businessWhName, op:found.operateWhCode}) : null);
  // 也看看 CE2EMWVI5SX8 的其它行
  let f2 = [];
  for (let p = 1; p <= 4; p++) {
    const q = await L.qry(call, { page: p, pageSize: 100 });
    const items = (q.data && q.data.items) || [];
    for (const x of items) if (x.customerCode === 'CE2EMWVI5SX8') f2.push({biz:x.businessWhCode, bizName:x.businessWhName, op:x.operateWhCode, opName:x.operateWhName});
  }
  const uniq = [...new Set(f2.map(x=>JSON.stringify(x)))];
  console.log('CE2EMWVI5SX8 组合:', uniq.slice(0,15).join('\n  '));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

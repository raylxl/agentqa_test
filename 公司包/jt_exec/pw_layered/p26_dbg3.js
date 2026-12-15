const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  // 试：过审 + 未生效窗 → 能否删除
  const TS = Date.now().toString().slice(-5);
  const r = await L.mkQuote(call, `P26DELCHK${TS}`, {
    costCode:'W80',settFlow:360,specialAttributes:null,
    customerCode:'CE2EMWVI5SX8',customerName:'契约自测客户172',
    businessWhCode:'ZTOCD001',businessWhName:'成都直营仓',
    operateWhCode:'ZTOXA001',operateWhName:'西安直营仓',
    start:'2027-02-01',end:'2027-02-20',remark:'P26DELCHK'
  });
  console.log('create:', r.row ? 'ok '+r.row.id : JSON.stringify(r.resp).slice(0,150));
  if (r.row) {
    const a = await L.audit(call, [r.row.id], 1); console.log('audit:', JSON.stringify(a).slice(0,100));
    await L.sleep(1200);
    const d = await L.del(call, [r.row.id]); console.log('del:', JSON.stringify(d).slice(0,150));
  }
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

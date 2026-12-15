const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  // 残留 92896 已审核+生效中：试驳回→删除
  for (const id of [92896, 92899]) {
    let d = await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id });
    console.log(id, d.data ? 'audit='+d.data.auditStatus : 'gone');
    if (d.data && d.data.auditStatus === 1) {
      const r = await L.audit(call, [id], 2);
      console.log('  reject:', JSON.stringify(r).slice(0,100));
      await L.sleep(800);
      const dd = await L.del(call, [id]);
      console.log('  del:', JSON.stringify(dd).slice(0,120));
    }
  }
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

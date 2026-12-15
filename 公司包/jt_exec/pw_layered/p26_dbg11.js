const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  // 造 3 条三态（未生效/生效中/已失效）各一条，然后分别用 efficientStatus 0/1/2 查
  const D0=24*3600*1000, fmt=d=>d.toISOString().slice(0,10), fmtT=n=>fmt(new Date(new Date('2026-12-15T00:00:00').getTime()+n*D0));
  const TS=Date.now().toString().slice(-5);
  const nm=`P26DBGEFF${TS}`;
  const mk=(n,o)=>L.mkQuote(call,n,Object.assign({costCode:'W80',settFlow:360,specialAttributes:null,customerCode:'CE2EMWVI5SX8',customerName:'契约自测客户172',businessWhCode:'ZTOCD001',businessWhName:'成都直营仓',operateWhCode:'ZTOXA001',operateWhName:'西安直营仓'},o));
  const a=await mk(nm+'A',{start:fmtT(60),end:fmtT(70)});
  const bb=await mk(nm+'B',{start:fmtT(-10),end:fmtT(10),specialAttributes:'1'});
  const cc=await mk(nm+'C',{start:fmtT(-60),end:fmtT(-50)});
  const ids=[a.row,bb.row,cc.row].filter(Boolean).map(r=>r.id);
  console.log('made ids:',ids.join(','));
  for (const r of [a.row,bb.row,cc.row]) if(r){ await L.audit(call,[r.id],1); await L.sleep(600); }
  for (const v of [0,1,2,'0','1','2']) {
    const q = await L.qry(call, { quoteName: nm, efficientStatus: v, pageSize: 50 });
    const it=(q.data||{}).items||[];
    console.log('efficientStatus='+JSON.stringify(v), '=> total', (q.data||{}).total, 'ids', it.map(x=>x.id).join(','));
  }
  // 清理
  for (const id of ids){ await L.audit(call,[id],2); await L.sleep(400); }
  await L.del(call, ids);
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

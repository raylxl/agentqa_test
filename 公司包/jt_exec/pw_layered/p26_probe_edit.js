const L = require('./p26_lib.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fmt = d => d.toISOString().slice(0, 10), D0 = 86400000, today = new Date('2026-12-15T00:00:00'), day = n => fmt(new Date(today.getTime() + n * D0));
const ms = d => new Date(d + 'T00:00:00').getTime();
(async () => {
  const { b, call } = await L.attach();
  const TS = Date.now().toString().slice(-5);
  const C = { code: 'CE2EMWVI5SX8', name: '契约自测客户172' };
  const BIZ = { code: 'ZTOCD001', name: '成都直营仓' };
  const OP = { code: 'ZTOXA001', name: '西安直营仓' };
  // 造一条 未审核 行
  const nm = `P26P编辑${TS}`;
  const a = await L.mkQuote(call, nm, { costCode: 'W70', settFlow: 370, specialAttributes: null, customerCode: C.code, customerName: C.name, businessWhCode: BIZ.code, businessWhName: BIZ.name, operateWhCode: OP.code, operateWhName: OP.name, start: day(200), end: day(230) });
  console.log('create:', a.row ? a.row.id : JSON.stringify(a.resp).slice(0, 150));
  if (!a.row) { await b.close(); return; }
  const id = a.row.id;
  // 编辑保存（同 id）
  const det = (await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id })).data;
  console.log('DETAIL KEYS:', Object.keys(det).join(','));
  const eb = JSON.parse(JSON.stringify(det));
  eb.endDate = ms(day(240)); eb.auditStatus = 0; eb.partnerCode = det.businessWhCode;
  const er = await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', eb);
  console.log('edit resp:', JSON.stringify(er).slice(0, 200));
  await sleep(800);
  const ql = await L.qry(call, { quoteName: nm, pageSize: 20 });
  console.log('rows after edit:', JSON.stringify((ql.data.items || []).map(x => [x.id, x.quoteName, x.auditStatus])));
  // 过审
  const au = await L.audit(call, [id], 1);
  console.log('audit:', JSON.stringify(au).slice(0, 150));
  await sleep(900);
  const ql2 = await L.qry(call, { quoteName: nm, pageSize: 20 });
  console.log('rows after audit:', JSON.stringify((ql2.data.items || []).map(x => [x.id, x.quoteName, x.auditStatus, x.quoteCode])));
  const code = (ql2.data.items || [])[0].quoteCode;
  const mr = await call('/phecda/api/phecda/basic/dataChangeRecord/pageQueryList', { businessId: code, businessType: 'QUOTE_CLOUD_OTHER' });
  console.log('modrec total:', mr.result && mr.result.total, JSON.stringify((mr.result.items || []).map(x => [x.id, x.version, x.changeSummary, x.changeType, x.auditStatusName, x.createByName, x.auditByName])).slice(0, 600));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

const L = require('./p26_lib.js');
const fs = require('fs');
const LEDGER = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r13_ledger.jsonl';
const RUN = 'PP-R13-20261215';
const AT = () => new Date().toISOString();
function log(o){ fs.appendFileSync(LEDGER, JSON.stringify(o)+'\n'); }
function tc(id,status,detail,evidence){ log({tc_id:id,status,at:AT(),run_id:RUN,channel:'api',detail,evidence}); console.log(`[${status}] ${id} — ${detail.slice(0,150)}`); }
const fmt=d=>d.toISOString().slice(0,10), D0=24*3600*1000, today=new Date('2026-12-15T00:00:00'), day=n=>fmt(new Date(today.getTime()+n*D0)), ms=d=>new Date(d+'T00:00:00').getTime();
(async () => {
  const { b, call } = await L.attach();
  const det = (await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id: 92935 })).data;
  const eb = JSON.parse(JSON.stringify(det));
  eb.endDate = ms(day(78)); eb.auditStatus = 0;
  eb.partnerCode = det.businessWhCode;     // 补 partnerCode
  const er = await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', eb);
  console.log('编辑(补partnerCode):', JSON.stringify(er).slice(0, 200));
  await L.sleep(1200);
  const ql = await L.qry(call, { quoteName: 'P26X10保真06', pageSize: 50 });
  console.log('列表:', ((ql.data&&ql.data.items)||[]).map(x=>x.id+'|'+x.quoteName+'|a'+x.auditStatus).join(' ; '));
  await b.close();
})().catch(e=>{console.error('ERR',e.message);process.exit(1);});

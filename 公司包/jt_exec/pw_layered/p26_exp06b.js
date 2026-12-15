const L = require('./p26_lib.js');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const LEDGER = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r13_ledger.jsonl';
const DL_DIR = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/evidence/r13_export';
const RUN = 'PP-R13-20261215';
const AT = () => new Date().toISOString();
function log(o){ fs.appendFileSync(LEDGER, JSON.stringify(o)+'\n'); }
function tc(id,status,detail,evidence){ log({tc_id:id,status,at:AT(),run_id:RUN,channel:'api',detail,evidence}); console.log(`[${status}] ${id} — ${detail.slice(0,150)}`); }
const fmt=d=>d.toISOString().slice(0,10), D0=24*3600*1000, today=new Date('2026-12-15T00:00:00'), day=n=>fmt(new Date(today.getTime()+n*D0)), ms=d=>new Date(d+'T00:00:00').getTime();

(async () => {
  const { b, page, call } = await L.attach();
  const TS = Date.now().toString().slice(-5);
  // 复用已造的 92935（已审核 B）编辑产副本：用 getDetail 的完整对象（含名称）
  const det = (await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id: 92935 })).data;
  console.log('det keys:', Object.keys(det).join(',').slice(0,200));
  console.log('det cust:', det.customerName, '| biz:', det.businessWhName, '| op:', det.operateWhName, '| partnerCode:', det.partnerCode);
  const eb = JSON.parse(JSON.stringify(det));
  eb.endDate = ms(day(78)); eb.auditStatus = 0;
  // 确保带上名称（getDetail 有的话）
  const er = await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', eb);
  console.log('编辑:', JSON.stringify(er).slice(0, 200));
  await L.sleep(1200);
  // 查列表
  const ql = await L.qry(call, { quoteName: 'P26X10保真06', pageSize: 50 });
  const items = (ql.data && ql.data.items) || [];
  console.log('列表:', items.map(x => x.id + '|' + x.quoteName + '|a' + x.auditStatus).join(' ; '));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

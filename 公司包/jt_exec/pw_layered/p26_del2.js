const L = require('./p26_lib.js');
const fs = require('fs');
const LEDGER = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r13_ledger.jsonl';
const RUN = 'PP-R13-20261215';
const AT = () => new Date().toISOString();
function log(o){ fs.appendFileSync(LEDGER, JSON.stringify(o)+'\n'); }
function tc(id,status,detail,evidence){ log({tc_id:id,status,at:AT(),run_id:RUN,channel:'api',detail,evidence}); console.log(`[${status}] ${id} — ${detail.slice(0,150)}`); }
const A = { code: 'CE2EMWVI5SX8', name: '契约自测客户172' };
const B = { code: 'Q20261107002', name: '陆潇雷上海青浦仓客户三' };
const BIZ = { code: 'ZTOCD001', name: '成都直营仓' };
const OP = { code: 'ZTOXA001', name: '西安直营仓' };
const fmt=d=>d.toISOString().slice(0,10), D0=24*3600*1000, today=new Date('2026-12-15T00:00:00'), day=n=>fmt(new Date(today.getTime()+n*D0));

(async () => {
  const { b, call } = await L.attach();
  const TS = Date.now().toString().slice(-5);

  // ===== DEL-05 混勾：用独特窗（避开残留 92929 12-04~12-24 / 92935 等） =====
  try {
    // A 未审核：未来窗 day(110)~day(120)（可删）
    const a = await L.mkQuote(call, `P26批量05A${TS}`, { costCode:'W80',settFlow:360,specialAttributes:null,customerCode:A.code,customerName:A.name,businessWhCode:BIZ.code,businessWhName:BIZ.name,operateWhCode:OP.code,operateWhName:OP.name,start:day(110),end:day(120) });
    // B 已审核生效中：用客户B+仓2+特'1'，窗 day(2)~day(12)（覆盖今天→不可删）
    const bb = await L.mkQuote(call, `P26批量05B${TS}`, { costCode:'W80',settFlow:360,specialAttributes:'1',customerCode:B.code,customerName:B.name,businessWhCode:'L230302',businessWhName:'陆潇雷上海青浦仓',operateWhCode:OP.code,operateWhName:OP.name,start:day(2),end:day(12) });
    console.log('A:', a.row? a.row.id : JSON.stringify(a.resp).slice(0,110));
    console.log('B:', bb.row? bb.row.id : JSON.stringify(bb.resp).slice(0,110));
    if (!a.row || !bb.row) throw new Error('造数失败');
    await L.audit(call, [bb.row.id], 1); await L.sleep(900);
    const dr = await L.del(call, [a.row.id, bb.row.id]);
    console.log('混勾删除:', JSON.stringify(dr).slice(0, 140));
    const qa = await L.qry(call, { quoteName: `P26批量05A${TS}`, pageSize: 5 });
    const qb = await L.qry(call, { quoteName: `P26批量05B${TS}`, pageSize: 5 });
    const aStill = ((qa.data && qa.data.items) || []).length;
    const bStill = ((qb.data && qb.data.items) || []).length;
    const failed = dr.statusCode === 'DEF001' || /不允许删除/.test(dr.message || '');
    const ok = failed && aStill === 1 && bStill === 1;
    tc('TC-DEL-05', ok ? 'PASS' : 'FAIL',
      `混勾批删→整批失败=${failed}；提示="${(dr.message||'').slice(0,30)}"；A仍在=${aStill}(应1) B仍在=${bStill}(应1)`,
      { resp: dr, aStill, bStill, aId: a.row.id, bId: bb.row.id });
    if (a.row) await L.del(call, [a.row.id]);
  } catch (e) { tc('TC-DEL-05', 'FAIL', '异常: ' + e.message.slice(0, 120), { err: e.message }); }

  // ===== DEL-07 删除收尾形态 =====
  try {
    const nm = `P26逻辑07${TS}`;
    const a = await L.mkQuote(call, nm, { costCode:'W80',settFlow:360,specialAttributes:null,customerCode:A.code,customerName:A.name,businessWhCode:BIZ.code,businessWhName:BIZ.name,operateWhCode:OP.code,operateWhName:OP.name,start:day(125),end:day(135) });
    console.log('DEL07 造数:', a.row? a.row.id+' '+a.row.quoteCode : JSON.stringify(a.resp).slice(0,110));
    if (!a.row) throw new Error('造数失败');
    const code = a.row.quoteCode;
    const dr = await L.del(call, [a.row.id]); await L.sleep(800);
    const qName = await L.qry(call, { quoteName: nm, pageSize: 10 });
    const nName = ((qName.data && qName.data.items) || []).length;
    const qCode = await L.qry(call, { quoteCode: code, pageSize: 10 });
    const nCode = ((qCode.data && qCode.data.items) || []).length;
    const d = await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id: a.row.id });
    const detailGone = !d.data;
    const ok = dr.code === '200' && nName === 0 && nCode === 0 && detailGone;
    tc('TC-DEL-07', ok ? 'PASS' : 'FAIL',
      `删成功=${dr.code==='200'}；名称查无结果=${nName===0}；编码(${code})查无结果=${nCode===0}；id 详情不可回读=${detailGone}`,
      { code, delResp: dr, qName: nName, qCode: nCode, detailGone });
  } catch (e) { tc('TC-DEL-07', 'FAIL', '异常: ' + e.message.slice(0, 120), { err: e.message }); }

  fs.appendFileSync(LEDGER, JSON.stringify({ run_end: true, run_id: RUN, at: AT(), phase: 'DEL2' }) + '\n');
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

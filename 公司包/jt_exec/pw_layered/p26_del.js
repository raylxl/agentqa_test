/**
 * p26_del.js — DEL 章 2 条（DEL-05 混勾整批失败 / DEL-07 删除收尾形态）+ AUD-04 驳回回填
 */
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

  // ================= DEL-05 混勾批量删除整批失败 =================
  try {
    // A: 未审核（可删）——未来窗（可删）
    const a = await L.mkQuote(call, `P26批量05A${TS}`, { costCode:'W80',settFlow:360,specialAttributes:null,customerCode:A.code,customerName:A.name,businessWhCode:BIZ.code,businessWhName:BIZ.name,operateWhCode:OP.code,operateWhName:OP.name,start:day(70),end:day(80) });
    // B: 已审核+生效中（不可删）——窗覆盖今天
    const bb = await L.mkQuote(call, `P26批量05B${TS}`, { costCode:'W80',settFlow:360,specialAttributes:'1',customerCode:B.code,customerName:B.name,businessWhCode:'L230302',businessWhName:'陆潇雷上海青浦仓',operateWhCode:OP.code,operateWhName:OP.name,start:day(-5),end:day(5) });
    console.log('造数:', [a, bb].map(r => r.row ? r.row.id : JSON.stringify(r.resp).slice(0, 90)).join(' | '));
    if (!a.row || !bb.row) throw new Error('造数失败');
    await L.audit(call, [bb.row.id], 1); await L.sleep(1000);
    // 混勾删除
    const dr = await L.del(call, [a.row.id, bb.row.id]);
    console.log('混勾删除:', JSON.stringify(dr).slice(0, 150));
    // 分别查：两行都还在
    const qa = await L.qry(call, { quoteName: `P26批量05A${TS}`, pageSize: 5 });
    const qb = await L.qry(call, { quoteName: `P26批量05B${TS}`, pageSize: 5 });
    const aStill = ((qa.data && qa.data.items) || []).length;
    const bStill = ((qb.data && qb.data.items) || []).length;
    const failed = dr.statusCode === 'DEF001' || /不允许删除/.test(dr.message || '');
    const ok = failed && aStill === 1 && bStill === 1;
    tc('TC-DEL-05', ok ? 'PASS' : 'FAIL',
      `混勾(未审核+已审核生效中)批删→整批失败=${failed}；提示="${(dr.message||'').slice(0,30)}"；A仍在=${aStill}(应1) B仍在=${bStill}(应1)`,
      { resp: dr, aStill, bStill, aId: a.row.id, bId: bb.row.id });
    // 清理：A 未审核可删
    await L.del(call, [a.row.id]);
  } catch (e) { tc('TC-DEL-05', 'FAIL', '异常: ' + e.message.slice(0, 120), { err: e.message }); }

  // ================= DEL-07 删除收尾形态 =================
  try {
    const nm = `P26逻辑07${TS}`;
    const a = await L.mkQuote(call, nm, { costCode:'W80',settFlow:360,specialAttributes:null,customerCode:A.code,customerName:A.name,businessWhCode:BIZ.code,businessWhName:BIZ.name,operateWhCode:OP.code,operateWhName:OP.name,start:day(70),end:day(80) });
    console.log('造数:', a.row ? a.row.id + ' ' + a.row.quoteCode : JSON.stringify(a.resp).slice(0, 120));
    if (!a.row) throw new Error('造数失败');
    const code = a.row.quoteCode;
    // 删除（未审核可删）
    const dr = await L.del(call, [a.row.id]);
    await L.sleep(800);
    // 按名称查 → 无结果
    const qName = await L.qry(call, { quoteName: nm, pageSize: 10 });
    const nName = ((qName.data && qName.data.items) || []).length;
    // 按编码查 → 无结果
    const qCode = await L.qry(call, { quoteCode: code, pageSize: 10 });
    const nCode = ((qCode.data && qCode.data.items) || []).length;
    // 新增页残留：查是否还能查到该 id
    const d = await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id: a.row.id });
    const detailGone = !d.data;
    const ok = dr.code === '200' && nName === 0 && nCode === 0 && detailGone;
    tc('TC-DEL-07', ok ? 'PASS' : 'FAIL',
      `删成功=${dr.code==='200'}；名称查无结果=${nName===0}；编码(${code})查无结果=${nCode===0}；id 详情不可回读=${detailGone}`,
      { code, delResp: dr, qName: nName, qCode: nCode, detailGone });
  } catch (e) { tc('TC-DEL-07', 'FAIL', '异常: ' + e.message.slice(0, 120), { err: e.message }); }

  // ================= AUD-04 驳回单条与批量回填 =================
  try {
    const nm = `P26驳回04${TS}`;
    const a = await L.mkQuote(call, nm + 'A', { costCode:'W70',settFlow:370,specialAttributes:null,customerCode:A.code,customerName:A.name,businessWhCode:BIZ.code,businessWhName:BIZ.name,operateWhCode:OP.code,operateWhName:OP.name,start:day(80),end:day(90) });
    const bb = await L.mkQuote(call, nm + 'B', { costCode:'W70',settFlow:370,specialAttributes:'1',customerCode:B.code,customerName:B.name,businessWhCode:'L230302',businessWhName:'陆潇雷上海青浦仓',operateWhCode:OP.code,operateWhName:OP.name,start:day(80),end:day(90) });
    const cc = await L.mkQuote(call, nm + 'C', { costCode:'W80',settFlow:360,specialAttributes:null,customerCode:A.code,customerName:A.name,businessWhCode:BIZ.code,businessWhName:BIZ.name,operateWhCode:OP.code,operateWhName:OP.name,start:day(95),end:day(105) });
    console.log('造数:', [a, bb, cc].map(r => r.row ? r.row.id : JSON.stringify(r.resp).slice(0, 80)).join(' | '));
    if (!a.row || !bb.row || !cc.row) throw new Error('造数失败');
    // 单条驳回 A
    const r1 = await L.audit(call, [a.row.id], 2); await L.sleep(800);
    const d1 = (await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id: a.row.id })).data || {};
    // 批量驳回 B+C
    const r2 = await L.audit(call, [bb.row.id, cc.row.id], 2); await L.sleep(900);
    const d2 = (await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id: bb.row.id })).data || {};
    const d3 = (await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id: cc.row.id })).data || {};
    const filled = x => x.auditStatus === 2 && !!x.auditBy && !!x.auditTime;
    const ok = filled(d1) && filled(d2) && filled(d3);
    tc('TC-AUD-04', ok ? 'PASS' : 'FAIL',
      `单条驳回 A: audit=${d1.auditStatus} by=${d1.auditBy} time=${!!d1.auditTime}；批量驳回 B/C: ${d2.auditStatus}/${d3.auditStatus} by=${d2.auditBy||'-'}/${d3.auditBy||'-'} time=${!!d2.auditTime}/${!!d3.auditTime}`,
      { single: { audit: d1.auditStatus, by: d1.auditBy, time: !!d1.auditTime }, batch: [{ audit: d2.auditStatus, by: d2.auditBy, time: !!d2.auditTime }, { audit: d3.auditStatus, by: d3.auditBy, time: !!d3.auditTime }], resp: [r1.code, r2.code] });
  } catch (e) { tc('TC-AUD-04', 'FAIL', '异常: ' + e.message.slice(0, 120), { err: e.message }); }

  fs.appendFileSync(LEDGER, JSON.stringify({ run_end: true, run_id: RUN, at: AT(), phase: 'DEL+AUD' }) + '\n');
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

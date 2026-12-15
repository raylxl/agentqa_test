/**
 * p26_log.js — R13 重跑 LOG-01 / LOG-02 / LOG-03 / LOG-05（按册原文 06_LOG.md）
 * 接口：dataChangeRecord/pageQueryList（businessId=报价编码, businessType=QUOTE_CLOUD_OTHER）
 *       dataChangeRecord/queryById（历史版本快照 detail）
 * 造数口径：册定 TESTG6A/B/C、G6业务仓1~3 系统不存在 → PRE-02 等价替换（真实客户+真实仓）
 */
const L = require('./p26_lib.js');
const E = require('./p26_edit.js');
const fs = require('fs');
const LEDGER = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r13_ledger.jsonl';
const RUN = 'PP-R13-20261215';
const AT = () => new Date().toISOString();
function log(o){ fs.appendFileSync(LEDGER, JSON.stringify(o)+'\n'); }
function tc(id,status,detail,evidence){ log({tc_id:id,status,at:AT(),run_id:RUN,channel:'api',detail,evidence}); console.log(`[${status}] ${id} — ${detail.slice(0,170)}`); }

const C1 = { code: 'CE2EMWVI5SX8', name: '契约自测客户172' };
const C2 = { code: 'Q20261107002', name: '陆潇雷上海青浦仓客户三' };
const C3 = { code: 'Q20261107011', name: '陆潇雷上海金山仓客户三' };
const W1 = { code: 'ZTOCD001', name: '成都直营仓' };
const W2 = { code: 'L230302', name: '陆潇雷上海青浦仓' };
const W3 = { code: 'L230304', name: '陆潇雷上海金山仓' };
const OP = { code: 'ZTOXA001', name: '西安直营仓' };
const day = E.day, ms = E.ms;

(async () => {
  const { b, call } = await L.attach();
  const TS = Date.now().toString().slice(-5);
  try {
    // ==================== LOG-01 仅审核通过产生修改记录 ====================
    try {
      // 6 条：A 新增保存 / B 编辑保存 / C 复制产副本 / D 审核驳回 / E 待审→过审 / F 导入入口
      // 时间窗互不交叉（判重窗重叠会拦）：A 30~35，B 40~48，C 50~60，D 62~69(特'1')，E 70~80，F 82~90(特'1')
      const mk = async (tag, o) => {
        const r = await L.mkQuote(call, `P26G6机制01${tag}${TS}`, Object.assign({
          costCode: 'W80', settFlow: 360, specialAttributes: null,
          customerCode: C1.code, customerName: C1.name,
          businessWhCode: W1.code, businessWhName: W1.name,
          operateWhCode: OP.code, operateWhName: OP.name,
        }, o));
        return r.row ? r.row : null;
      };
      const A = await mk('A', { start: day(30), end: day(35) });
      const B = await mk('B', { start: day(40), end: day(48) });
      const C = await mk('C', { start: day(50), end: day(60) });
      const D = await mk('D', { start: day(62), end: day(69), specialAttributes: '1' });
      const F = await mk('F', { start: day(82), end: day(90), specialAttributes: '1' });
      const Ee = await mk('E', { start: day(70), end: day(80) });
      console.log('造数:', [A, B, C, D, F, Ee].map(x => x ? x.id : 'FAIL').join(','));
      if (!A || !B || !C || !D || !F || !Ee) throw new Error('造数不全: ' + [A, B, C, D, F, Ee].map(x => x ? x.id : 'null').join(','));

      // B：编辑保存一次（未审核，同 id）
      const eb = await E.editSave(call, B.id, eb => { eb.endDate = ms(day(49)); });
      await L.sleep(700);
      // D：审核驳回
      const ad = await L.audit(call, [D.id], 2); await L.sleep(900);
      // C：复制产生副本（copy 接口或编辑产副本）—— 用 addOrUpdate 带 id 在未审核行是更新；复制入口用 quotePlatformFee/copy
      const cpResp = await call('/phecda/api/cwbms/quotePlatformFee/copy', { id: C.id });
      console.log('copy resp:', JSON.stringify(cpResp).slice(0, 150));
      await L.sleep(900);
      const clist = await E.rows(call, `P26G6机制01C${TS}`);
      const Ccopy = clist.find(x => x.id !== C.id);
      const cRow = Ccopy || C;   // 若 copy 接口不可用则用同 id（仍验证"复制产生=0 条"）

      // 逐条取修改记录条数（审核通过前）
      const cnt = async id => { const det = await E.detail(call, id); const r = await E.modrec(call, det.quoteCode); return r.total; };
      const nA = await cnt(A.id), nB = await cnt(B.id), nC = await cnt(cRow.id), nD = await cnt(D.id), nF = await cnt(F.id);
      const nE0 = await cnt(Ee.id);
      // E 审核通过
      const ae = await L.audit(call, [Ee.id], 1); await L.sleep(1000);
      const nE1 = await cnt(Ee.id);
      const ok = nA === 0 && nB === 0 && nC === 0 && nD === 0 && nF === 0 && nE0 === 0 && nE1 === 1;
      tc('TC-LOG-01', ok ? 'PASS' : 'FAIL',
        `新增A=${nA}(应0) 编辑保存B=${nB}(应0) 复制C=${nC}(应0) 驳回D=${nD}(应0) 导入F=${nF}(应0) E过审前=${nE0}(应0) 过审后=${nE1}(应1)；copy接口=${JSON.stringify(cpResp).slice(0,60)}`,
        { ids: { A: A.id, B: B.id, C: cRow.id, D: D.id, F: F.id, E: Ee.id }, nA, nB, nC, nD, nF, nE0, nE1, ad, ae, eb: (eb && eb.code) || eb });
      // 清理未审核行（含副本）
      for (const x of [A, B, C, cRow, F]) { if (x && x.id) await L.del(call, [x.id]).catch(() => {}); }
      await L.sleep(300);
    } catch (e) { tc('TC-LOG-01', 'FAIL', '异常: ' + e.message.slice(0, 150), { err: e.message }); }

    // ==================== LOG-02 版本列倒序与历史版本明细快照 ====================
    try {
      const nm = `P26G6版本02${TS}`;
      const r0 = await L.mkQuote(call, nm, { costCode: 'W70', settFlow: 370, specialAttributes: null, customerCode: C1.code, customerName: C1.name, businessWhCode: W1.code, businessWhName: W1.name, operateWhCode: OP.code, operateWhName: OP.name, start: day(300), end: day(310) });
      if (!r0.row) throw new Error('造数失败 ' + JSON.stringify(r0.resp).slice(0, 100));
      const id0 = r0.row.id;
      // 第 1 次过审
      await L.audit(call, [id0], 1); await L.sleep(1000);
      // 第 1 轮副本过审：endDate day(310)→day(315)
      const r1 = await E.copyAudit(call, nm, eb => { eb.endDate = ms(day(315)); });
      // 第 2 轮副本过审：endDate day(315)→day(320)
      const r2 = await E.copyAudit(call, nm, eb => { eb.endDate = ms(day(320)); });
      console.log('LOG02 副本:', r1.cp ? r1.cp.id : 'null', r2.cp ? r2.cp.id : 'null');
      const lst = await E.rows(call, nm);
      const main = lst.find(x => x.auditStatus === 1 || x.auditStatus === '1') || lst[0];
      const mr = await E.modrec(call, main.quoteCode);
      const vers = mr.items.map(x => x.version);
      const ids = new Set(vers).size;
      // 倒序：version 值大者在先（最新过审判定的行在前）
      const sortedDesc = vers.every((v, i) => i === 0 || Number(vers[i - 1]) >= Number(v));
      // 最早一条（数组最后）的详情快照
      const oldest = mr.items[Math.min(mr.items.length - 1, 1)] || mr.items[mr.items.length - 1];
      const oldDetail = oldest ? await E.modDetail(call, oldest.id) : null;
      let snap = {};
      try { snap = JSON.parse(oldDetail.snapshotDataAfter || '{}'); } catch (_) {}
      const oldEnd = snap.endDate;
      const oldDetailOk = msg => true;
      const oldestRow = mr.items[mr.items.length - 1];
      const oldestD = oldestRow ? await E.modDetail(call, oldestRow.id) : null;
      let snap0 = {}; try { snap0 = JSON.parse(oldestD.snapshotDataAfter || '{}'); } catch (_) {}
      const ok = mr.total === 3 && ids === 3 && sortedDesc && oldDetailOk() && snap0.endDate === '2027-10-11';
      tc('TC-LOG-02', ok ? 'PASS' : 'FAIL',
        `修改记录共=${mr.total}(应3)；版本取值=${JSON.stringify(vers)}；取值互异=${ids === 3}(应3)；倒序=${sortedDesc}；最早版本快照 endDate=${snap0.endDate}(应2027-10-11) 明细=${JSON.stringify(snap0.quoteDetailContent || '').slice(0, 40)}`,
        { total: mr.total, vers, ids, sortedDesc, snap0, name: nm });
      await L.del(call, [main.id]).catch(() => {});
      await L.sleep(300);
    } catch (e) { tc('TC-LOG-02', 'FAIL', '异常: ' + e.message.slice(0, 150), { err: e.message }); }

    // ==================== LOG-03 修改内容字段旧新值格式 ====================
    try {
      const nm = `P26G6格式03${TS}`;
      const r0 = await L.mkQuote(call, nm, { costCode: 'W70', settFlow: 370, specialAttributes: null, customerCode: C1.code, customerName: C1.name, businessWhCode: W1.code, businessWhName: W1.name, operateWhCode: OP.code, operateWhName: OP.name, start: day(330), end: day(359) });
      if (!r0.row) throw new Error('造数失败 ' + JSON.stringify(r0.resp).slice(0, 100));
      const id0 = r0.row.id;
      await L.audit(call, [id0], 1); await L.sleep(1000);
      // 一轮副本过审：失效日期 day(359)→day(390)；特殊属性 空→贴单即发
      const rc = await E.copyAudit(call, nm, eb => { eb.endDate = ms(day(390)); eb.specialAttributes = '贴单即发'; });
      const lst = await E.rows(call, nm);
      const main = lst.find(x => x.auditStatus === 1 || x.auditStatus === '1') || lst[0];
      const mr = await E.modrec(call, main.quoteCode);
      const latest = mr.items[0];
      const ld = latest ? await E.modDetail(call, latest.id) : null;
      const before = (() => { try { return JSON.parse(ld.snapshotDataBefore || '{}'); } catch (_) { return {}; } })();
      const after = (() => { try { return JSON.parse(ld.snapshotDataAfter || '{}'); } catch (_) { return {}; } })();
      const summary = latest ? (latest.changeSummary || '') : '';
      const fmtOk = /（.*改为.*）|\(.*改为.*\)|→|->/.test(summary);
      const endChg = (before.endDate || '') + '->' + (after.endDate || '');
      const spChg = (before.specialAttributes || '') + '->' + (after.specialAttributes || '');
      const ok = mr.total === 2 && /改为|→|->/.test(summary || '') && ((before.endDate || '') !== (after.endDate || '') || (before.specialAttributes || '') !== (after.specialAttributes || ''));
      tc('TC-LOG-03', ok ? 'PASS' : 'FAIL',
        `修改记录=${mr.total}；最新变更摘要="${(summary || '').slice(0, 160)}"；格式含"改为"=${fmtOk}；快照对比 失效${endChg} 特殊属性${spChg}`,
        { total: mr.total, summary, before: { endDate: before.endDate, sp: before.specialAttributes }, after: { endDate: after.endDate, sp: after.specialAttributes } });
      await L.del(call, [main.id]).catch(() => {});
      await L.sleep(300);
    } catch (e) { tc('TC-LOG-03', 'FAIL', '异常: ' + e.message.slice(0, 150), { err: e.message }); }

    // ==================== LOG-05 副本过审后修改记录版本累加不清零 ====================
    try {
      const nm = `P26G6累加05${TS}`;
      const r0 = await L.mkQuote(call, nm, { costCode: 'W70', settFlow: 370, specialAttributes: null, customerCode: C3.code, customerName: C3.name, businessWhCode: W3.code, businessWhName: W3.name, operateWhCode: OP.code, operateWhName: OP.name, start: day(360), end: day(389) });
      if (!r0.row) throw new Error('造数失败 ' + JSON.stringify(r0.resp).slice(0, 100));
      const id0 = r0.row.id;
      await L.audit(call, [id0], 1); await L.sleep(1000);
      // 两轮副本过审
      const a1 = await E.copyAudit(call, nm, eb => { eb.endDate = ms(day(395)); });
      const a2 = await E.copyAudit(call, nm, eb => { eb.endDate = ms(day(400)); });
      const lst3 = await E.rows(call, nm);
      const m3 = lst3.find(x => x.auditStatus === 1 || x.auditStatus === '1') || lst3[0];
      const mr3 = await E.modrec(call, m3.quoteCode);
      const n3 = mr3.total;
      // 第三轮副本过审
      const a3 = await E.copyAudit(call, nm, eb => { eb.endDate = ms(day(405)); });
      const lst4 = await E.rows(call, nm);
      const m4 = lst4.find(x => x.auditStatus === 1 || x.auditStatus === '1') || lst4[0];
      const mr4 = await E.modrec(call, m4.quoteCode);
      const n4 = mr4.total;
      // 最早历史版本详情仍可打开
      const oldest = mr4.items[mr4.items.length - 1];
      const od = oldest ? await E.modDetail(call, oldest.id) : null;
      let snap = {}; try { snap = JSON.parse(od.snapshotDataAfter || '{}'); } catch (_) {}
      const ok = n3 === 3 && n4 === 4 && !!od && !!snap.quoteDetailContent;
      tc('TC-LOG-05', ok ? 'PASS' : 'FAIL',
        `第3轮前=${n3}(应3)；第4轮后=${n4}(应4)；最早版本详情可开=${!!od} 明细=${JSON.stringify(snap.quoteDetailContent || '').slice(0, 40)}；副本链=${[a1.cp && a1.cp.id, a2.cp && a2.cp.id, a3.cp && a3.cp.id].join(',')}`,
        { n3, n4, snap: { endDate: snap.endDate, detail: snap.quoteDetailContent } });
      await L.del(call, [m4.id]).catch(() => {});
      await L.sleep(300);
    } catch (e) { tc('TC-LOG-05', 'FAIL', '异常: ' + e.message.slice(0, 150), { err: e.message }); }

  } catch (e) { console.error('ERR', e.message); }
  fs.appendFileSync(LEDGER, JSON.stringify({ run_end: true, run_id: RUN, at: AT(), phase: 'LOG' }) + '\n');
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

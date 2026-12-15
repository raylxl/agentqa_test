/**
 * p26_cpy_add.js — R13 重跑 CPY-02 / ADD-02（按册原文 04_CPY.md / 01_ADD.md）
 */
const L = require('./p26_lib.js');
const E = require('./p26_edit.js');
const fs = require('fs');
const LEDGER = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r13_ledger.jsonl';
const RUN = 'PP-R13-20261215';
const AT = () => new Date().toISOString();
function log(o){ fs.appendFileSync(LEDGER, JSON.stringify(o)+'\n'); }
function tc(id,status,detail,evidence){ log({tc_id:id,status,at:AT(),run_id:RUN,channel:'api',detail,evidence}); console.log(`[${status}] ${id} — ${detail.slice(0,180)}`); }
const C1 = { code: 'CE2EMWVI5SX8', name: '契约自测客户172' };
const W1 = { code: 'ZTOCD001', name: '成都直营仓' };
const OP = { code: 'ZTOXA001', name: '西安直营仓' };
const day = E.day, ms = E.ms;
(async () => {
  const { b, call } = await L.attach();
  const TS = Date.now().toString().slice(-5);

  // ==================== CPY-02 ====================
  try {
    const nm = `P26复制保存C4${TS}`;
    // 造原报价：流量管理费 W70 / 370 / 特空 / 客户C1 / 仓1 / 操作仓 / 生效 day(420) 失效 day(444) / 单价12.3456 / 过审
    const r0 = await L.mkQuote(call, nm, {
      costCode: 'W70', settFlow: 370, specialAttributes: null,
      customerCode: C1.code, customerName: C1.name, businessWhCode: W1.code, businessWhName: W1.name,
      operateWhCode: OP.code, operateWhName: OP.name, start: day(420), end: day(444),
      detail: [{ unitPrice: 12.3456, beginValue: 0, endValue: 100.5, minPrice: null, maxPrice: null, detailModel: 'TIER', orderIndex: 1 }],
    });
    if (!r0.row) throw new Error('原报价造数失败 ' + JSON.stringify(r0.resp).slice(0, 100));
    const origId = r0.row.id, origCode = r0.row.quoteCode;
    await L.audit(call, [origId], 1); await L.sleep(1100);
    // 步骤 2-4：复制（copy 接口产未审核副本）→ 改特殊属性为 贴单即发 → 保存
    const cp = await call('/phecda/api/cwbms/quotePlatformFee/copy', { id: origId });
    console.log('copy resp:', JSON.stringify(cp).slice(0, 160));
    await L.sleep(1100);
    const list1 = await E.rows(call, nm);
    const cpRow = list1.find(x => x.id !== origId);
    if (!cpRow) throw new Error('复制未产出行: ' + JSON.stringify(list1.map(x => [x.id, x.quoteName, x.auditStatus])));
    // 改特殊属性 = 贴单即发 并保存（同 id 更新）
    const eb = await E.detail(call, cpRow.id);
    eb.specialAttributes = '贴单即发'; eb.auditStatus = 0; eb.partnerCode = eb.businessWhCode;
    const sv = await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', eb);
    await L.sleep(1100);
    const list2 = await E.rows(call, nm);
    const newRow = list2.find(x => x.id === cpRow.id);
    const origRow = list2.find(x => x.id === origId);
    const dNew = newRow ? await E.detail(call, newRow.id) : null;
    const dOrig = origRow ? await E.detail(call, origRow.id) : null;
    const sameName = list2.filter(x => x.quoteName === nm).length;
    let detOk = false;
    if (dNew && dOrig) detOk = JSON.stringify(dNew.quoteDetailList || []) === JSON.stringify(dOrig.quoteDetailList || []);
    const ok = !!newRow && !!origRow && sameName === 2 && Number(newRow.auditStatus) === 0 &&
      String(dNew.specialAttributes || dNew.specialAttributeName || '') === '贴单即发' &&
      dNew.quoteCode !== origCode && detOk;
    tc('TC-CPY-02', ok ? 'PASS' : 'FAIL',
      `记录数=${sameName}(应2)；新记录id=${cpRow.id} 审核状态=${newRow && newRow.auditStatus}(应0)；新编码=${dNew && dNew.quoteCode} 原编码=${origCode} 新编码不同=${dNew && dNew.quoteCode !== origCode}；特殊属性=${dNew && (dNew.specialAttributes || dNew.specialAttributeName)}；明细一致=${detOk}；创建人=${newRow && (newRow.createBy || dNew && dNew.createBy)}`,
      { origId, origCode, cpId: cpRow.id, newCode: dNew && dNew.quoteCode, sp: dNew && dNew.specialAttributes, detOk, sameName, sv: sv.code });
    // 清理：副本未审核可删；原行已审核生效不可删（记为环境残留）
    await L.del(call, [cpRow.id]).catch(() => {});
  } catch (e) { tc('TC-CPY-02', 'FAIL', '异常: ' + e.message.slice(0, 160), { err: e.message }); }

  // ==================== ADD-02 ====================
  try {
    // 基准数据：报价名称=平台价格必填校验A1、费用名称=业务管理费 W80、结算流向=360、生效/失效、明细 0~100.5 单价12.3456
    const nm = `P26必填校验A1${TS}`;
    const base = {
      quoteName: nm, costCode: 'W80', settFlow: 360, specialAttributes: null,
      customerCode: null, customerName: null, businessWhCode: null, businessWhName: null,
      operateWhCode: null, operateWhName: null, partnerCode: null,
      start: day(450), end: day(452),
      detail: [{ unitPrice: 12.3456, beginValue: 0, endValue: 100.5, minPrice: null, maxPrice: null, detailModel: 'TIER', orderIndex: 1 }],
    };
    const count = async name => (await E.rows(call, name)).length;
    const before = await count(nm);   // 应为 0
    const attempt = async (label, patch) => {
      const b2 = JSON.parse(JSON.stringify(base));
      Object.assign(b2, patch);
      const r = await L.mkQuote(call, b2.quoteName, b2);
      return { label, resp: { code: r.resp.code, msg: (r.resp.message || '').slice(0, 80), sc: r.resp.statusCode }, row: r.row ? r.row.id : null };
    };
    // 步骤 1~5：必填逐项清空 → 应拦截（列出 0 条新增）
    const s1 = await attempt('1 清空报价名称', { quoteName: '' });
    await L.sleep(300);
    const s2 = await attempt('2 清空费用名称', { costCode: null });
    await L.sleep(300);
    const s3 = await attempt('3 清空结算流向', { settFlow: null });
    await L.sleep(300);
    const s4 = await attempt('4 清空生效日期', { start: '' });
    await L.sleep(300);
    const s5 = await attempt('5 清空失效日期', { end: '' });
    await L.sleep(300);
    // 步骤 6：非必填留空 → 放行
    const s6 = await L.mkQuote(call, nm, base);
    await L.sleep(900);
    const after = (await E.rows(call, nm));
    const blocked1_5 = [s1, s2, s3, s4, s5].every(x => !x.row && (x.resp.code !== '200' || x.resp.sc));
    const s6ok = !!s6.row;
    const afterN = after.length;
    const ok = before === 0 && blocked1_5 && s6ok && afterN === 1 && Number(after[0].auditStatus) === 0;
    tc('TC-ADD-02', ok ? 'PASS' : 'FAIL',
      `基准前列表=${before}；步骤1~5拦截=${JSON.stringify([s1, s2, s3, s4, s5].map(x => [x.label, x.resp.code, x.resp.sc]))}；步骤6非必填留空放行=${s6ok} 新增行id=${s6.row ? s6.row.id : null}；最终列表=${afterN}(应1) 审核状态=${after[0] && after[0].auditStatus}(应0)`,
      { s1, s2, s3, s4, s5, s6id: s6.row ? s6.row.id : null, afterN });
    if (s6.row) await L.del(call, [s6.row.id]).catch(() => {});
  } catch (e) { tc('TC-ADD-02', 'FAIL', '异常: ' + e.message.slice(0, 160), { err: e.message }); }

  fs.appendFileSync(LEDGER, JSON.stringify({ run_end: true, run_id: RUN, at: AT(), phase: 'CPY_ADD' }) + '\n');
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

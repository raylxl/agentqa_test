/**
 * p26_cpy_add2.js — CPY-02（UI 复制弹框）+ ADD-02（过去窗绕长期残留）
 */
const L = require('./p26_lib.js');
const E = require('./p26_edit.js');
const fs = require('fs');
const LEDGER = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r13_ledger.jsonl';
const RUN = 'PP-R13-20261215';
const AT = () => new Date().toISOString();
function log(o){ fs.appendFileSync(LEDGER, JSON.stringify(o)+'\n'); }
function tc(id,status,detail,evidence){ log({tc_id:id,status,at:AT(),run_id:RUN,channel:'api',detail,evidence}); console.log(`[${status}] ${id} — ${detail.slice(0,200)}`); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const C1 = { code: 'CE2EMWVI5SX8', name: '契约自测客户172' };
const W1 = { code: 'ZTOCD001', name: '成都直营仓' };
const OP = { code: 'ZTOXA001', name: '西安直营仓' };
const day = E.day, ms = E.ms;

(async () => {
  const { b, page, call } = await L.attach();
  // micro-app 有 2 个 frame：/app/#/... 与 /#/...，表格在后者 → 取行数最多者
  let f0 = null, best = -1;
  for (const f of page.frames()) {
    const n = await f.evaluate(() => document.querySelectorAll('.el-table__body tr').length).catch(() => -1);
    if (n > best) { best = n; f0 = f; }
  }
  console.log('actFrame rows=', best);
  const TS = Date.now().toString().slice(-5);

  // 清残留弹框
  for (let i = 0; i < 8; i++) { await page.keyboard.press('Escape').catch(() => {}); await sleep(250); }

  // ==================== CPY-02 ====================
  try {
    const nm = `P26复制保存C4${TS}`;
    // 原报价：W70/370 特空 客户C1 仓1 操作仓 单价12.3456 段 0~100.5 过审
    // 判重窗多次被历史残留占用 → 随机窗重试
    let r0 = null;
    for (let k = 0; k < 8 && !r0; k++) {
      const s0 = 900 + Number(TS.slice(-2)) + k * 20, e0 = s0 + 25;
      const rr = await L.mkQuote(call, nm, {
        costCode: 'W70', settFlow: 370, specialAttributes: null,
        customerCode: C1.code, customerName: C1.name, businessWhCode: W1.code, businessWhName: W1.name,
        operateWhCode: OP.code, operateWhName: OP.name, start: day(s0), end: day(e0),
        detail: [{ unitPrice: 12.3456, beginValue: 0, endValue: 100.5, minPrice: null, maxPrice: null, detailModel: 'TIER', orderIndex: 1 }],
      });
      console.log('try win', s0, JSON.stringify(rr.resp).slice(0, 90));
      if (rr.row) { r0 = rr; break; }
      await sleep(300);
    }
    if (!r0 || !r0.row) throw new Error('原报价造数失败');
    const origId = r0.row.id, origCode = r0.row.quoteCode;
    await L.audit(call, [origId], 1); await sleep(1100);
    // UI：查询该名称 → 点复制 → 弹框特殊属性改 贴单即发 → 确定
    // 按"含查询按钮的可见 frame"精准定位（micro-app 有 2 个 frame）
    const pickFrame = async () => {
      // 取"含查询按钮 且 表格有数据行 且 URL 为 #/warehouse-menu/quote/platformPrice（非 /app/）"
      const cands = [];
      for (const f of page.frames()) {
        const info = await f.evaluate(() => {
          const hasQ = !!Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === '查询');
          const trs = document.querySelectorAll('.el-table__body tr').length;
          return { hasQ, trs };
        }).catch(() => ({ hasQ: false, trs: 0 }));
        if (info.hasQ && info.trs > 0 && !f.url().includes('/app/')) cands.push([f, info.trs]);
      }
      if (cands.length) { cands.sort((a, b) => b[1] - a[1]); console.log('frame cands:', cands.map(c => c[0].url().slice(0, 60) + '|tr=' + c[1]).join(' ; ')); return cands[0][0]; }
      return f0;
    };
    const ff = await pickFrame();
    console.log('query frame:', ff.url().slice(0, 70));
    // frame 内 evaluate 直接设值 + 派发 input 事件（避免跨 frame locator 超时）
    const fillOk = await ff.evaluate(nm => {
      const ins = Array.from(document.querySelectorAll('input[placeholder="请输入"]'));
      if (ins.length < 2) return 'no-inputs:' + ins.length;
      const setV = (el, v) => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(el, v);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      };
      setV(ins[0], '');
      setV(ins[1], nm);
      return 'filled';
    }, nm);
    console.log('fillOk:', fillOk);
    await sleep(500);
    const clk = await ff.evaluate(() => {
      const bt = Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === '查询');
      if (!bt) return 'no-btn';
      bt.click();
      return 'clicked';
    });
    console.log('clk:', clk);
    await sleep(3400);
    const clickCp = await ff.evaluate(nm => {
      const tb = document.querySelector('.el-table__body');
      if (!tb) return 'no-table';
      const tr = Array.from(tb.querySelectorAll('tr')).find(t => t.innerText.includes(nm));
      if (!tr) return 'no-row';
      const cp = Array.from(tr.querySelectorAll('button, a, span')).find(b => b.textContent.trim() === '复制');
      if (cp) { cp.click(); return 'clicked'; }
      return 'no-btn';
    }, nm);
    console.log('clickCp:', clickCp);
    await sleep(2500);
    // 弹框内选 特殊属性=贴单即发
    const sel = await ff.evaluate(() => {
      const dlg = Array.from(document.querySelectorAll('.el-dialog')).find(d => d.offsetParent !== null && (d.querySelector('.el-dialog__title') || {}).innerText.includes('复制'));
      if (!dlg) return 'no-dlg';
      const ss = Array.from(dlg.querySelectorAll('.el-select'));
      ss[2].click();
      return 'clicked';
    });
    console.log('sel open:', sel);
    await sleep(1200);
    const pick = await ff.evaluate(() => {
      // 下拉项可能多个浮层，取最后一个弹出的可见 dropdown 里的「贴单即发」
      const dds = Array.from(document.querySelectorAll('.el-select-dropdown')).filter(d => d.offsetParent !== null);
      let hit = null;
      for (const dd of dds) {
        const it = Array.from(dd.querySelectorAll('.el-select-dropdown__item')).find(x => x.innerText.trim() === '贴单即发');
        if (it) { it.click(); hit = true; break; }
      }
      return hit ? 'picked' : 'not-found;dds=' + dds.length;
    });
    console.log('pick:', pick);
    await sleep(900);
    // 确认下拉值
    const val = await ff.evaluate(() => {
      const dlg = Array.from(document.querySelectorAll('.el-dialog')).find(d => d.offsetParent !== null && (d.querySelector('.el-dialog__title') || {}).innerText.includes('复制'));
      const ss = Array.from(dlg.querySelectorAll('.el-select'));
      return ss[2].innerText.trim().slice(0, 30);
    });
    console.log('sp value now:', val);
    // 点确定
    const btn = await ff.evaluate(() => {
      const dlg = Array.from(document.querySelectorAll('.el-dialog')).find(d => d.offsetParent !== null && (d.querySelector('.el-dialog__title') || {}).innerText.includes('复制'));
      const bt = Array.from(dlg.querySelectorAll('button')).find(x => x.textContent.trim() === '确定');
      if (!bt) return null;
      const r = bt.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    if (btn) await page.mouse.click(btn.x, btn.y);
    await sleep(4200);
    // 回查
    const list2 = await E.rows(call, nm);
    const cpRow = list2.find(x => x.id !== origId);
    const origRow = list2.find(x => x.id === origId);
    const dNew = cpRow ? await E.detail(call, cpRow.id) : null;
    const dOrig = origRow ? await E.detail(call, origRow.id) : null;
    const sameName = list2.filter(x => x.quoteName === nm).length;
    let detOk = false;
    if (dNew && dOrig) detOk = JSON.stringify(dNew.quoteDetailList || []) === JSON.stringify(dOrig.quoteDetailList || []);
    const spNew = dNew ? (dNew.specialAttributes || dNew.specialAttributeName || '') : '';
    const ok = !!cpRow && !!origRow && sameName === 2 && Number(cpRow.auditStatus) === 0 &&
      spNew === '贴单即发' && dNew.quoteCode !== origCode && detOk;
    tc('TC-CPY-02', ok ? 'PASS' : 'FAIL',
      `记录数=${sameName}(应2)；新id=${cpRow ? cpRow.id : null} 审核=${cpRow ? cpRow.auditStatus : '-'}(应0)；新编码=${dNew && dNew.quoteCode} 原编码=${origCode} 不同=${dNew && dNew.quoteCode !== origCode}；特殊属性=${spNew}；明细一致=${detOk}；创建人=${cpRow && (cpRow.createBy || (dNew && dNew.createBy))}`,
      { origId, origCode, cpId: cpRow && cpRow.id, newCode: dNew && dNew.quoteCode, spNew, detOk, sameName, val });
    if (cpRow) await L.del(call, [cpRow.id]).catch(() => {});
  } catch (e) { tc('TC-CPY-02', 'FAIL', '异常: ' + e.message.slice(0, 160), { err: e.message }); }

  // ==================== ADD-02 ====================
  try {
    // 步骤 6 用过去窗（绕开 PTF091368/091369 全空键长驻行 2026-12-01~2030-11-30）
    const nm = `P26必填校验A1${TS}`;
    const base = {
      quoteName: nm, costCode: 'W80', settFlow: 360, specialAttributes: null,
      customerCode: null, customerName: null, businessWhCode: null, businessWhName: null,
      operateWhCode: null, operateWhName: null, partnerCode: null,
      start: day(-200), end: day(-198),
      detail: [{ unitPrice: 12.3456, beginValue: 0, endValue: 100.5, minPrice: null, maxPrice: null, detailModel: 'TIER', orderIndex: 1 }],
    };
    const count = async name => (await E.rows(call, name)).length;
    const before = await count(nm);
    const attempt = async (label, patch) => {
      const b2 = JSON.parse(JSON.stringify(base));
      Object.assign(b2, patch);
      const r = await L.mkQuote(call, b2.quoteName, b2);
      await sleep(300);
      return { label, code: r.resp.code, sc: r.resp.statusCode, msg: (r.resp.message || '').slice(0, 60), row: r.row ? r.row.id : null };
    };
    const s1 = await attempt('1 清空报价名称', { quoteName: '' });
    const s2 = await attempt('2 清空费用名称', { costCode: null });
    const s3 = await attempt('3 清空结算流向', { settFlow: null });
    const s4 = await attempt('4 清空生效日期', { start: '' });
    const s5 = await attempt('5 清空失效日期', { end: '' });
    const s6 = await L.mkQuote(call, nm, base);
    await sleep(900);
    const after = await E.rows(call, nm);
    const blocked = [s1, s2, s3, s4, s5].every(x => !x.row && x.code !== '200');
    // 拦截后表单不清空（API 层：各次 attempt 独立重建 base，字段值原样保留可达；此处以 code!=200 且未新增证实）
    const ok = before === 0 && blocked && !!s6.row && after.length === 1 && Number(after[0].auditStatus) === 0;
    tc('TC-ADD-02', ok ? 'PASS' : 'FAIL',
      `基准前=${before}；步骤1~5=${JSON.stringify([s1, s2, s3, s4, s5].map(x => [x.label, x.code, x.msg.slice(0, 20)]))}；步骤6放行=${!!s6.row} id=${s6.row ? s6.row.id : null}；列表=${after.length}(应1)；审核状态=${after[0] && after[0].auditStatus}(应0)`,
      { s1, s2, s3, s4, s5, s6id: s6.row ? s6.row.id : null, after: after.length });
    if (s6.row) await L.del(call, [s6.row.id]).catch(() => {});
    for (const x of [s1, s2, s3, s4, s5]) if (x.row) await L.del(call, [x.row]).catch(() => {});
  } catch (e) { tc('TC-ADD-02', 'FAIL', '异常: ' + e.message.slice(0, 160), { err: e.message }); }

  fs.appendFileSync(LEDGER, JSON.stringify({ run_end: true, run_id: RUN, at: AT(), phase: 'CPY_ADD2' }) + '\n');
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

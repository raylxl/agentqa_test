/**
 * p26_cpy2.js — CPY-02 重跑（复制保存生成新未审核数据与新编码）
 * 步骤：造过审原报价 → UI 重置筛选 → 查名称 → 点复制 → 弹框特殊属性=贴单即发 → 确定 → API 回查
 */
const L = require('./p26_lib.js');
const E = require('./p26_edit.js');
const fs = require('fs');
const LEDGER = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r13_ledger.jsonl';
const RUN = 'PP-R13-20261215';
const AT = () => new Date().toISOString();
function log(o){ fs.appendFileSync(LEDGER, JSON.stringify(o)+'\n'); }
function tc(id,status,detail,evidence){ log({tc_id:id,status,at:AT(),run_id:RUN,channel:'api+ui',detail,evidence}); console.log(`[${status}] ${id} — ${detail.slice(0,220)}`); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const C1 = { code: 'CE2EMWVI5SX8', name: '契约自测客户172' };
const W1 = { code: 'ZTOCD001', name: '成都直营仓' };
const OP = { code: 'ZTOXA001', name: '西安直营仓' };
const day = E.day;

(async () => {
  const { b, page, call } = await L.attach();
  // 取"非 /app/ 且有查询按钮"的 frame（micro-app 有 2 个）
  let ff = page.frames().find(f => f.url().includes('jt-ll.test.ztoeco.com/#/warehouse-menu') && !f.url().includes('/app/'));
  if (!ff) { for (const f of page.frames()) { const ok = await f.evaluate(() => !!document.querySelector('.el-table__body')).catch(() => false); if (ok && !f.url().includes('/app/')) ff = f; } }
  console.log('ff:', ff && ff.url().slice(0, 80));
  for (let i = 0; i < 6; i++) { await page.keyboard.press('Escape').catch(() => {}); await sleep(250); }
  const TS = Date.now().toString().slice(-5);

  try {
    const nm = `P26复制保存C4${TS}`;
    // 原报价：W70/370 特空，客户C1 仓1 操作仓，单价 12.3456，段 0~100.5，过审
    let r0 = null;
    for (let k = 0; k < 10 && !r0; k++) {
      const s0 = 900 + Number(TS.slice(-2)) + k * 30, e0 = s0 + 25;
      const rr = await L.mkQuote(call, nm, {
        costCode: 'W70', settFlow: 370, specialAttributes: null,
        customerCode: C1.code, customerName: C1.name, businessWhCode: W1.code, businessWhName: W1.name,
        operateWhCode: OP.code, operateWhName: OP.name, start: day(s0), end: day(e0),
        detail: [{ unitPrice: 12.3456, beginValue: 0, endValue: 100.5, minPrice: null, maxPrice: null, detailModel: 'TIER', orderIndex: 1 }],
      });
      if (rr.row) { r0 = rr; console.log('造数 win', s0, 'id=', rr.row.id); break; }
      console.log('撞键', s0, (rr.resp && rr.resp.message || '').slice(0, 40));
      await sleep(250);
    }
    if (!r0) throw new Error('原报价造数失败');
    const origId = r0.row.id, origCode = r0.row.quoteCode;
    await L.audit(call, [origId], 1); await sleep(1100);
    console.log('原报价过审:', origId, origCode);

    const clickByText = async txt => {
      const p = await ff.evaluate(txt => {
        const bt = Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === txt);
        if (!bt) return null;
        const r = bt.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      }, txt);
      if (p) { await page.mouse.click(p.x, p.y); return true; }
      return false;
    };
    // 1) 重置筛选 → 填名称 → 查询
    await clickByText('重置'); await sleep(2200);
    const box = await ff.evaluate(() => {
      const ins = Array.from(document.querySelectorAll('input[placeholder="请输入"]'));
      if (ins.length < 2) return null;
      const e = ins[1].getBoundingClientRect();
      return { x: e.x + e.width / 2, y: e.y + e.height / 2 };
    });
    if (!box) throw new Error('无名称输入框');
    await page.mouse.click(box.x, box.y); await sleep(300);
    await page.keyboard.press('Meta+A'); await page.keyboard.press('Backspace');
    await page.keyboard.type(nm, { delay: 15 });
    await sleep(400);
    await clickByText('查询');
    await sleep(3300);
    // 2) 行内点"复制"
    const cpPos = await ff.evaluate(nm => {
      const tb = document.querySelector('.el-table__body');
      if (!tb) return { e: 'no-table' };
      const tr = Array.from(tb.querySelectorAll('tr')).find(t => t.innerText.includes(nm));
      if (!tr) return { e: 'no-row', txt: tb.innerText.slice(0, 120) };
      const cp = Array.from(tr.querySelectorAll('button, a, span')).find(b => b.textContent.trim() === '复制');
      if (!cp) return { e: 'no-btn' };
      const r = cp.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }, nm);
    console.log('cpPos:', JSON.stringify(cpPos).slice(0, 200));
    if (!cpPos || cpPos.e) throw new Error('复制按钮定位失败: ' + JSON.stringify(cpPos));
    await page.mouse.click(cpPos.x, cpPos.y);
    await sleep(2600);
    // 3) 弹框内 特殊属性 下拉 → 贴单即发
    const spBox = await ff.evaluate(() => {
      const dlg = Array.from(document.querySelectorAll('.el-dialog')).find(d => d.offsetParent !== null && (d.querySelector('.el-dialog__title') || {}).innerText.includes('复制'));
      if (!dlg) return { e: 'no-dlg' };
      const ss = Array.from(dlg.querySelectorAll('.el-select'));
      if (ss.length < 3) return { e: 'no-select:' + ss.length };
      const r = ss[2].getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    console.log('spBox:', JSON.stringify(spBox));
    if (spBox && spBox.e) throw new Error(spBox.e);
    await page.mouse.click(spBox.x, spBox.y);
    await sleep(1200);
    const picked = await ff.evaluate(() => {
      const dds = Array.from(document.querySelectorAll('.el-select-dropdown')).filter(d => d.offsetParent !== null);
      for (const dd of dds) {
        const it = Array.from(dd.querySelectorAll('.el-select-dropdown__item')).find(x => x.innerText.trim() === '贴单即发');
        if (it) { it.click(); return 'picked'; }
      }
      return 'not-found:' + dds.length;
    });
    console.log('picked:', picked);
    await sleep(900);
    const spVal = await ff.evaluate(() => {
      const dlg = Array.from(document.querySelectorAll('.el-dialog')).find(d => d.offsetParent !== null && (d.querySelector('.el-dialog__title') || {}).innerText.includes('复制'));
      const ss = Array.from(dlg.querySelectorAll('.el-select'));
      return ss[2].innerText.trim().slice(0, 20);
    });
    console.log('spVal:', spVal);
    // 4) 点确定（用坐标）
    const okBox = await ff.evaluate(() => {
      const dlg = Array.from(document.querySelectorAll('.el-dialog')).find(d => d.offsetParent !== null && (d.querySelector('.el-dialog__title') || {}).innerText.includes('复制'));
      const bt = Array.from(dlg.querySelectorAll('button')).find(x => x.textContent.trim() === '确定');
      if (!bt) return null;
      const r = bt.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    if (okBox) await page.mouse.click(okBox.x, okBox.y);
    await sleep(4200);
    // 5) API 回查
    const list2 = await E.rows(call, nm);
    const cpRow = list2.find(x => x.id !== origId);
    const dNew = cpRow ? await E.detail(call, cpRow.id) : null;
    const dOrig = await E.detail(call, origId);
    const sameName = list2.filter(x => x.quoteName === nm).length;
    // 明细字段级对比（忽略 id/时间等无关字段）
    const detKey = d => JSON.stringify(((d && d.quoteDetailList) || []).map(x => [x.beginValue, x.endValue, x.unitPrice, x.minPrice, x.maxPrice]).map(a => a.map(v => v == null ? null : String(Number(v)))));
    const detOk = !!(dNew && dOrig) && detKey(dNew) === detKey(dOrig);
    // 特殊属性：读 specialAttributeName（文字名）；api 的 specialAttributes 是编码/空
    const spNew = dNew ? (dNew.specialAttributeName || '') : '';
    const spCode = dNew ? dNew.specialAttributes : null;
    const ok = !!cpRow && sameName === 2 && Number(cpRow.auditStatus) === 0 &&
      spNew === '贴单即发' && dNew && dNew.quoteCode !== origCode && detOk;
    tc('TC-CPY-02', ok ? 'PASS' : 'FAIL',
      `记录数=${sameName}(应2)；新id=${cpRow ? cpRow.id : null} 审核=${cpRow ? cpRow.auditStatus : '-'}(应0)；新编码=${dNew && dNew.quoteCode} 原编码=${origCode} 换码=${!!(dNew && dNew.quoteCode !== origCode)}；特殊属性=${spNew}(码:${spCode})；明细一致=${detOk}；spVal=${spVal}`,
      { origId, origCode, cpId: cpRow && cpRow.id, newCode: dNew && dNew.quoteCode, spNew, spCode, detOk, sameName });
    if (cpRow) await L.del(call, [cpRow.id]).catch(() => {});
  } catch (e) {
    tc('TC-CPY-02', 'FAIL', '异常: ' + e.message.slice(0, 180), { err: e.message });
  }
  fs.appendFileSync(LEDGER, JSON.stringify({ run_end: true, run_id: RUN, at: AT(), phase: 'CPY2' }) + '\n');
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

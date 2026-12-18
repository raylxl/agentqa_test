/** 仓内作业价格 批量执行器（usecase-executor §1.8）
 * 结构：parseBook(册) -> dispatch(模块) -> ledger.jsonl 追加
 * 通道：CDP 页面上下文 fetch 桥（同源带 token），单浏览器会话内执行全部 144 条
 */
const fs = require('fs');
const path = require('path');

const DIR = __dirname;
const BOOK = path.resolve(DIR, '..', '..', '财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1.md');
const LEDGER = path.join(DIR, 'ledger.jsonl');
const EVID = path.join(DIR, 'evidence');
const RUN_ID = process.env.RUN_ID || 'CN-R1-20261215';

const GW = 'http://gateway-ll.test.ztoeco.com';

/* ---------------- 1. 解析用例册 ---------------- */
function parseBook(file) {
  const txt = fs.readFileSync(file, 'utf8');
  const re = /^#### (TC-[A-Z]+-\d+) (.+?)（(P\d)）\s*$/gm;
  const heads = [];
  let m;
  while ((m = re.exec(txt))) heads.push({ id: m[1], title: m[2], pri: m[3], idx: m.index });
  const tcs = heads.map((h, i) => {
    const end = i + 1 < heads.length ? heads[i + 1].idx : txt.length;
    const block = txt.slice(h.idx, end);
    const pre = (block.match(/\| 前置条件 \| (.*?) \|/) || [])[1] || '';
    const steps = (block.match(/\| 操作步骤 \| (.*?) \|/) || [])[1] || '';
    const expected = (block.match(/\| 预期结果 \| (.*?) \|/) || [])[1] || '';
    const basis = (block.match(/\| 判断依据 \| (.*?) \|/) || [])[1] || '';
    const method = (block.match(/\| 测试方法 \| (.*?) \|/) || [])[1] || '';
    return { id: h.id, title: h.title, pri: h.pri, pre, steps, expected, basis, method };
  });
  return tcs;
}

/* ---------------- 2. 计划集对账 ---------------- */
function plannedIds() {
  const gov = path.resolve(DIR, '..', '..', '财务需求2026_云仓_仓内作业价格_11.30_测试用例_v1_治理.json');
  const d = JSON.parse(fs.readFileSync(gov, 'utf8'));
  return (d.execution_plan && d.execution_plan.planned_tc_ids) || [];
}

/* ---------------- 3. 账本写入 ---------------- */
function appendLedger(row) {
  fs.appendFileSync(LEDGER, JSON.stringify(row) + '\n', 'utf8');
}
function ts() { return new Date().toISOString().replace(/\.\d+Z$/, 'Z'); }

/* ---------------- 4. 浏览器内 API 桥 ---------------- */
async function apiCall(page, module, endpoint, body) {
  return page.evaluate(async ({ GW, module, endpoint, body }) => {
    const tk = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY') || '';
    const H = {
      'Content-Type': 'application/json;charset=UTF-8',
      authorization: tk, authtoken: tk, signature: 'null',
      platformcode: 'ZTOCC_PLATFORM_001', 'client-type': 'pc',
      'path-name': '/warehouse-menu/quote/warehouseOperationPrice?code=' + tk,
    };
    const t0 = Date.now();
    try {
      const r = await fetch(`${GW}/phecda/api/cwbms/${module}/${endpoint}`, {
        method: 'POST', headers: H, body: JSON.stringify(body || {}),
      });
      const txt = await r.text();
      let j = null; try { j = JSON.parse(txt); } catch (e) {}
      return { http: r.status, ms: Date.now() - t0, json: j, raw: txt.slice(0, 3000) };
    } catch (e) {
      return { http: 0, ms: Date.now() - t0, err: String(e).slice(0, 300), raw: '' };
    }
  }, { GW, module, endpoint, body });
}

/* ---------------- 5. 四态判定与写账本 ---------------- */
function judge(tc, status, detail, evidence) {
  const row = {
    tc_id: tc.id, tc: tc.id, run_id: RUN_ID, channel: 'api', at: ts(), status,
    steps: tc.steps.replace(/\s+/g, ' ').slice(0, 800),
    expected: tc.expected.replace(/\s+/g, ' ').slice(0, 800),
    detail: String(detail || '').slice(0, 1200),
    evidence: evidence || null,
  };
  appendLedger(row);
  return row;
}

module.exports = { parseBook, plannedIds, appendLedger, apiCall, judge, ts, DIR, LEDGER, EVID, RUN_ID, GW };

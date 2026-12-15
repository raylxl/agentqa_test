/**
 * p26_exp.js — EXP 章 2 条重跑（EXP-01 / EXP-06）
 * 导出：export 提交 → excelTask/queryPage 轮询 → getFileUrl → 页面 XHR blob 下载 → 解析 xlsx
 */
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
if (!fs.existsSync(DL_DIR)) fs.mkdirSync(DL_DIR, { recursive: true });
const fmt=d=>d.toISOString().slice(0,10), D0=24*3600*1000, today=new Date('2026-12-15T00:00:00'), day=n=>fmt(new Date(today.getTime()+n*D0));
const ms=d=>new Date(d+'T00:00:00').getTime();

(async () => {
  const { b, page, call } = await L.attach();
  const TS = Date.now().toString().slice(-5);

  // 导出任务轮询
  async function runExport(qBody, tag) {
    const ex = await call('/phecda/api/cwbms/quotePlatformFee/export', Object.assign({}, qBody, { idList: [] }));
    let task = null;
    for (let i = 0; i < 40; i++) {
      await L.sleep(2500);
      const tasks = await call('/custom/excelTask/queryPage', { condition: { fileName: null, status: null }, pageNum: 1, pageSize: 10 });
      const items = (tasks.result && tasks.result.items) || [];
      // 取最新一条同 app 任务
      task = items[0] || null;
      if (task && (task.status === 30 || task.status === 40)) break;
    }
    if (!task) return { ex, task: null, file: null };
    // getFileUrl
    const url = await page.evaluate(async fp => {
      const tk = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
      const r = await fetch('https://sys-gw-ll.test.ztoeco.com/excel-service/export/api/v2/general/getFileUrl', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: tk, authtoken: tk, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' },
        body: JSON.stringify({ fileName: fp })
      });
      const j = await r.json(); return j.result;
    }, task.filePath).catch(() => null);
    if (!url) return { ex, task, file: null };
    const [dl] = await Promise.all([
      page.waitForEvent('download', { timeout: 120000 }).catch(() => null),
      page.evaluate(u => { const h = new XMLHttpRequest(); h.open('GET', u, true); h.responseType = 'blob'; h.onload = function () { const v = window.URL.createObjectURL(h.response); const a = document.createElement('a'); a.href = v; a.download = 'r13.xlsx'; document.body.appendChild(a); a.click(); a.remove(); }; h.send(); }, url),
    ]).catch(() => [null]);
    if (!dl) return { ex, task, file: null };
    const file = path.join(DL_DIR, `${tag}_${(task.fileName || 'exp')}.xlsx`);
    await dl.saveAs(file);
    return { ex, task, file, url };
  }

  // xlsx 解析（python 读原始值，保留数字形态）
  function parseXlsx(file) {
    const py = `
import openpyxl,sys,json
wb=openpyxl.load_workbook(sys.argv[1],read_only=True)
ws=wb[wb.sheetnames[0]]
it=ws.iter_rows(values_only=True)
header=[str(h).strip() if h is not None else '' for h in next(it)]
rows=[]; n=0
for r in it:
    n+=1
    rows.append([('' if x is None else x) for x in r])
print(json.dumps({'header':header,'n':n,'rows':rows,'max_row':ws.max_row},ensure_ascii=False))
`;
    const out = execFileSync('python3', ['-c', py, file], { maxBuffer: 512 * 1024 * 1024 }).toString('utf8');
    return JSON.parse(out);
  }

  // ================= EXP-01 按费用名称导出命中行且行数一致 =================
  try {
    const nm = `P26X10导出01${TS}`;
    // 3 条造数：A 流量(W70/370)、B 业务(W80/360)、C 业务+贴单
    const a = await L.mkQuote(call, nm + 'A', { costCode: 'W70', settFlow: 370, specialAttributes: null, customerCode: 'CE2EMWVI5SX8', customerName: '契约自测客户172', businessWhCode: 'ZTOCD001', businessWhName: '成都直营仓', operateWhCode: 'ZTOXA001', operateWhName: '西安直营仓', start: day(45), end: day(55) });
    const bb = await L.mkQuote(call, nm + 'B', { costCode: 'W80', settFlow: 360, specialAttributes: null, customerCode: 'CE2EMWVI5SX8', customerName: '契约自测客户172', businessWhCode: 'ZTOCD001', businessWhName: '成都直营仓', operateWhCode: 'ZTOXA001', operateWhName: '西安直营仓', start: day(45), end: day(55) });
    const cc = await L.mkQuote(call, nm + 'C', { costCode: 'W80', settFlow: 360, specialAttributes: '1', customerCode: 'CE2EMWVI5SX8', customerName: '契约自测客户172', businessWhCode: 'ZTOCD001', businessWhName: '成都直营仓', operateWhCode: 'ZTOXA001', operateWhName: '西安直营仓', start: day(45), end: day(55) });
    const res = await L.qry(call, { quoteName: nm, costCode: 'W70', pageSize: 50 });
    console.log('造数:', [a, bb, cc].map(r => r.row ? r.row.id : JSON.stringify(r.resp).slice(0, 90)).join(' | '), '| 查W70 total=', (res.data || {}).total);
    // 第一个导出：报价名称=nm + 费用=流量
    const e1 = await runExport({ page: 1, pageSize: 50, quoteName: nm, costCode: 'W70' }, 'exp01_1');
    let x1 = null; if (e1.file) x1 = parseXlsx(e1.file);
    console.log('导出1:', e1.task && e1.task.status, 'dataNum=', e1.task && e1.task.dataNum, 'file=', !!e1.file, 'xlsx n=', x1 && x1.n, 'header=', x1 && x1.header.slice(0, 5));
    console.log('导出1 rows:', x1 && x1.rows.map(r => r.slice(0, 4).map(String).join('|')).slice(0, 3));
    // 第二个导出：清空费用，仅名称
    const q2 = await L.qry(call, { quoteName: nm, pageSize: 50 });
    const total2 = (q2.data || {}).total;
    const e2 = await runExport({ page: 1, pageSize: 50, quoteName: nm }, 'exp01_2');
    let x2 = null; if (e2.file) x2 = parseXlsx(e2.file);
    console.log('导出2:', e2.task && e2.task.status, 'dataNum=', e2.task && e2.task.dataNum, 'queryTotal=', total2, 'xlsx n=', x2 && x2.n);
    // 判定：导出1 行数=1 且=查询total(=1)；导出2 行数=3=total2
    const n1 = x1 ? x1.n : -1, n2 = x2 ? x2.n : -1;
    const t1 = (res.data || {}).total;
    const ok1 = n1 === t1 && t1 === 1;
    const ok2 = n2 === total2 && total2 === 3;
    // 费用名称列全=流量
    let allFlow = false;
    if (x1) {
      const ci = x1.header.findIndex(h => h.includes('费用名称'));
      allFlow = ci >= 0 && x1.rows.every(r => String(r[ci]).includes('流量'));
    }
    tc('TC-EXP-01', (ok1 && ok2 && allFlow) ? 'PASS' : 'FAIL',
      `导出1(费用=流量)行数=${n1} vs 查询total=${t1}；导出2(清费用)行数=${n2} vs total=${total2}；费用列全为流量=${allFlow}`,
      { exp1: { n: n1, queryTotal: t1, dataNum: e1.task && e1.task.dataNum }, exp2: { n: n2, queryTotal: total2, dataNum: e2.task && e2.task.dataNum }, allFlow, header: x1 && x1.header.slice(0, 20) });
  } catch (e) { tc('TC-EXP-01', 'FAIL', '异常: ' + e.message.slice(0, 120), { err: e.message }); }

  // ================= EXP-06 数值不补零与副本前缀 =================
  try {
    const nm = `P26X10保真06${TS}`;
    // A：单价=12（整数），未审核；B：单价=10.5，过审 + 编辑产副本
    const a = await L.mkQuote(call, nm + 'A', {
      costCode: 'W80', settFlow: 360, specialAttributes: '1', customerCode: 'CE2EMWVI5SX8', customerName: '契约自测客户172',
      businessWhCode: 'ZTOCD001', businessWhName: '成都直营仓', operateWhCode: 'ZTOXA001', operateWhName: '西安直营仓',
      start: day(60), end: day(70), detail: [{ unitPrice: 12, beginValue: 0, endValue: 100, minPrice: null, maxPrice: null, detailModel: 'TIER', orderIndex: 1 }],
    });
    const bb = await L.mkQuote(call, nm + 'B', {
      costCode: 'W80', settFlow: 360, specialAttributes: null, customerCode: 'CE2EMWVI5SX8', customerName: '契约自测客户172',
      businessWhCode: 'ZTOCD001', businessWhName: '成都直营仓', operateWhCode: 'ZTOXA001', operateWhName: '西安直营仓',
      start: day(60), end: day(70), detail: [{ unitPrice: 10.5, beginValue: 0, endValue: 100, minPrice: null, maxPrice: null, detailModel: 'TIER', orderIndex: 1 }],
    });
    console.log('造数:', [a, bb].map(r => r.row ? r.row.id : JSON.stringify(r.resp).slice(0, 100)).join(' | '));
    // B 过审 → 编辑保存产副本
    if (bb.row) { await L.audit(call, [bb.row.id], 1); await L.sleep(900); }
    // 编辑 B 产副本（改 endDate）
    if (bb.row) {
      const det = (await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id: bb.row.id })).data;
      if (det) {
        det.endDate = ms(day(78)); det.auditStatus = 0;
        const er = await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', det);
        console.log('编辑产副本:', JSON.stringify(er).slice(0, 120));
        await L.sleep(1000);
      }
    }
    // 查列表看副本前缀
    const ql = await L.qry(call, { quoteName: nm, pageSize: 50 });
    const items = (ql.data && ql.data.items) || [];
    console.log('列表:', items.map(x => x.id + '|' + x.quoteName + '|a' + x.auditStatus).join(' ; '));
    const copyRow = items.find(x => x.quoteName && x.quoteName.includes('副本'));
    // 导出
    const e = await runExport({ page: 1, pageSize: 50, quoteName: nm }, 'exp06');
    let x = null; if (e.file) x = parseXlsx(e.file);
    console.log('导出:', e.task && e.task.status, 'dataNum=', e.task && e.task.dataNum, 'file=', !!e.file, 'n=', x && x.n);
    let price12 = null, copyPrefix = null, priceAll = [];
    if (x) {
      const ci = x.header.findIndex(h => h.includes('单价'));
      const ni = x.header.findIndex(h => h.includes('报价名称'));
      if (ci >= 0) priceAll = x.rows.map(r => String(r[ci]));
      price12 = ci >= 0 ? x.rows.find(r => String(r[ni]).includes('06' + 'A')) : null;
      copyPrefix = ni >= 0 ? x.rows.some(r => String(r[ni]).includes('（副本）') || String(r[ni]).includes('(副本)')) : false;
    }
    const okPrice = priceAll.some(v => v === '12');
    const okCopy = !!copyPrefix;
    tc('TC-EXP-06', (okPrice && okCopy) ? 'PASS' : 'FAIL',
      `导出单价列=${JSON.stringify(priceAll)}（含"12"不补零=${okPrice}）；副本前缀行=${okCopy}`,
      { priceAll, okPrice, okCopy, header: x && x.header, rows: x && x.rows.slice(0, 5).map(r => r.slice(0, 6).map(String)) });
  } catch (e) { tc('TC-EXP-06', 'FAIL', '异常: ' + e.message.slice(0, 120), { err: e.message }); }

  fs.appendFileSync(LEDGER, JSON.stringify({ run_end: true, run_id: RUN, at: AT(), phase: 'EXP' }) + '\n');
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

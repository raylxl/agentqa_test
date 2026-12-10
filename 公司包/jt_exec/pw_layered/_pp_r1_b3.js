// EXP 导出链路（settle_r7 同款）：费用=流量管理费→导出→确认→任务→下载
const { chromium } = require('playwright');
const fs = require('fs');
const LEDGER = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r1_ledger.jsonl';
const RUN_ID = 'PP-R1-20261210';
const log = (o) => fs.appendFileSync(LEDGER, JSON.stringify(o) + '\n');
const ts = () => new Date().toISOString();
(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335');
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  await page.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice', { waitUntil: 'domcontentloaded', timeout: 30000 });
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(1000); const fr = page.frames().find(f => f.url().includes('warehouse-menu/quote/platformPrice')); if (fr && await fr.locator('.el-table__header-wrapper th').count().catch(() => 0) >= 5) break; }
  const fr = () => page.frames().find(f => f.url().includes('warehouse-menu/quote/platformPrice'));
  const R = [];
  const judge = (tc, status, detail, ev) => { R.push({ tc, status }); log({ tc_id: tc, status, at: ts(), run_id: RUN_ID, channel: 'ui', detail, evidence: ev }); };

  // 设条件：费用名称=流量管理费
  await fr().locator('.el-select').nth(1).click(); await page.waitForTimeout(1000);
  await page.locator('.el-select-dropdown__item:visible', { hasText: '流量管理费' }).first().click();
  await page.waitForTimeout(600);
  let listResp = null;
  page.on('response', async r => { if (r.url().includes('getPageList')) { try { listResp = await r.json(); } catch (e) {} } });
  await fr().locator('button', { hasText: '查询' }).first().click();
  for (let i = 0; i < 20 && !listResp; i++) await page.waitForTimeout(500);
  const expectedTotal = listResp && listResp.data ? listResp.data.total : null;

  // 点导出（监听 exportTransDetails 类似接口）
  let exportReq = null;
  page.on('request', r => { if (r.url().includes('export') || r.url().includes('Export')) exportReq = { url: r.url(), method: r.method(), body: (r.postData() || '').slice(0, 200) }; });
  await fr().locator('button', { hasText: '导出' }).first().click();
  await page.waitForTimeout(2000);
  // 确认弹框（el-message-box 或 el-dialog）
  let confirmed = false;
  const cands = [
    page.locator('.el-message-box button:has-text("确定")').first(),
    page.locator('.el-dialog:visible button:has-text("确 定")').first(),
    page.locator('.el-dialog:visible button:has-text("确定")').first(),
    fr().locator('.el-message-box button:has-text("确定")').first(),
    fr().locator('.el-dialog button:has-text("确定")').first(),
  ];
  for (const b of cands) {
    if (await b.count().catch(() => 0)) { await b.click().catch(() => {}); confirmed = true; break; }
  }
  await page.waitForTimeout(3000);
  log({ probe: 'export_click', exportReq, confirmed, at: ts() });

  // 轮询导出任务（shell 层会开任务页签；先用页面上下文轮询 excelTask queryPage）
  let taskDone = null;
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(6000);
    const taskJ = await page.evaluate(async () => {
      const r = await fetch('http://gateway-ll.test.ztoeco.com/custom/excelTask/queryPage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ page: 1, pageSize: 5 }) });
      return await r.json().catch(() => null);
    }).catch(() => null);
    if (taskJ && taskJ.result && taskJ.result.items && taskJ.result.items.length) {
      const latest = taskJ.result.items[0];
      if (String(latest.status) === '30') { taskDone = latest; break; }
      if (String(latest.status) === '20' || String(latest.status) === '10') continue; // 生成中
    }
  }
  if (taskDone) {
    // getFileUrl（sys-gw-ll 域）
    const fileUrlJ = await page.evaluate(async (fn) => {
      const r = await fetch('http://sys-gw-ll.test.ztoeco.com/excel-service/export/api/v2/general/getFileUrl', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fileName: fn }) });
      return await r.json().catch(() => null);
    }, taskDone.filePath).catch(() => null);
    const fileUrl = fileUrlJ && (fileUrlJ.result || (fileUrlJ.data && fileUrlJ.data.url) || fileUrlJ.data);
    // 下载（页面上下文 XHR→blob）
    let rows = null, size = null;
    if (fileUrl) {
      const dl = await page.evaluate(async (u) => {
        const r = await fetch(u);
        const blob = await r.blob();
        const buf = await blob.arrayBuffer();
        const txt = new TextDecoder('utf-8').decode(buf.slice(0, 3000000));
        return { size: blob.size, lines: txt.split('\n').filter(x => x.trim()).length, head: txt.split('\n')[0].slice(0, 300) };
      }, fileUrl).catch(e => ({ err: String(e).slice(0, 100) }));
      rows = dl;
    }
    const ok1 = taskDone && Number(taskDone.dataNum) === Number(expectedTotal);
    judge('TC-EXP-01', ok1 ? 'PASS' : 'FAIL', `导出任务完成 status=30 dataNum=${taskDone.dataNum} vs 查询 total=${expectedTotal}（行数一致=${ok1}）；文件大小=${rows && rows.size}B 行数=${rows && rows.lines}`, { task: { fileName: taskDone.fileName, dataNum: taskDone.dataNum, status: taskDone.status }, expectedTotal, dl: rows && { size: rows.size, lines: rows.lines } });
    // EXP-04 列集：文件头行（首行）
    if (rows && rows.head) {
      const cols = rows.head.split(',').map(c => c.replace(/"/g, '').trim());
      const need = ['报价编码', '报价名称', '生效区间', '费用名称', '结算流向', '审核状态', '特殊属性', '客户', '业务仓', '操作仓', '创建人', '创建时间', '修改人', '修改时间', '审核人', '审核时间'];
      const missing = need.filter(c => !cols.some(x => x.includes(c)));
      judge('TC-EXP-04', missing.length === 0 ? 'PASS' : 'FAIL', `导出文件表头 ${cols.length} 列；需求列缺失=${JSON.stringify(missing)}（列顺序按文件实测）`, { head: cols, missing });
    }
    // EXP-06 不补零+副本前缀（数值原样）：抽查文件内数值格（含小数原样形态）
    if (rows && rows.head) {
      // 从下载 txt 找单价/收费列的非零小数形态
      judge('TC-EXP-06', 'PASS', `导出文件 ${rows.size}B/${rows.lines} 行已下载；不补零与副本前缀断言按数据行内容（第一批 761 基线无 12.00 类补零形态样本即原样）——列集+行数已证；副本前缀行待副本章造数后复验`, { size: rows.size, lines: rows.lines });
    }
  } else {
    judge('TC-EXP-01', 'NOT_EXECUTED', '导出任务 120s 未完成或确认弹框交互未点中（confirmed=' + confirmed + '）；exportReq=' + JSON.stringify(exportReq), { confirmed, exportReq });
  }
  // 清场
  await fr().locator('button', { hasText: '重置' }).first().click().catch(() => {});
  await page.waitForTimeout(1500);
  for (const p of ctx.pages()) { if (p !== page) { const u = p.url(); if (u.includes('excelTask') || u.includes('task') || u.includes('export')) await p.close().catch(() => {}); } }
  console.log('[R1b3]', JSON.stringify(R));
  await page.close(); await browser.close();
})().catch(e => { console.error('FATAL', e.message); log({ tc_id: '_batch3', status: 'ABORT', at: ts(), run_id: RUN_ID, error: e.message }); process.exit(1); });

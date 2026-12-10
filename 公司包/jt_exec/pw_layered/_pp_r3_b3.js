// R3 批 3：过审+副本链重跑（修勾选定位：先查询精确定位行）
const { chromium } = require('playwright');
const fs = require('fs');
const LEDGER = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r3_ledger.jsonl';
const log = (o) => fs.appendFileSync(LEDGER, JSON.stringify(o) + '\n');
const ts = () => new Date().toISOString();
(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335');
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  let lastList = null, saveResp = null, auditResp = null;
  page.on('response', async r => {
    if (r.url().includes('getPageList')) { try { lastList = await r.json(); } catch (e) {} }
    if (r.url().includes('addOrUpdate')) { try { saveResp = await r.json(); } catch (e) {} }
    if (r.url().includes('quotePlatformFee/audit') && r.request().method() === 'POST') { try { auditResp = await r.json(); } catch (e) {} }
  });
  await page.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice', { waitUntil: 'domcontentloaded', timeout: 30000 });
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(1000); const fr = page.frames().find(f => f.url().includes('warehouse-menu/quote/platformPrice')); if (fr && await fr.locator('.el-table__header-wrapper th').count().catch(() => 0) >= 5) break; }
  const fr = page.frames().find(f => f.url().includes('warehouse-menu/quote/platformPrice'));
  const main = () => fr.locator('.el-table__body-wrapper').first();
  const R = [];
  const judge = (tc, status, detail, ev) => { R.push({ tc, status }); log({ tc_id: tc, status, at: ts(), run_id: 'PP-R3-20261210', channel: 'ui', detail, evidence: ev }); };
  const query = async (kw) => {
    await fr.locator('input.el-input__inner').nth(0).fill(kw, { force: true });
    lastList = null;
    await fr.locator('button', { hasText: '查询' }).first().click({ timeout: 8000 }).catch(() => {});
    for (let i = 0; i < 24 && !lastList; i++) await page.waitForTimeout(500);
    return lastList && lastList.data ? lastList.data.items : [];
  };
  const auditRow = async (code) => {
    // 精确查询该编码→勾选第一行（即目标）→审核通过
    const items = await query(code);
    if (!items.find(x => x.quoteCode === code)) return null;
    await main().locator('tbody tr').first().locator('.el-checkbox').first().click({ timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(600);
    auditResp = null;
    await fr.locator('button', { hasText: '审核通过' }).first().click({ timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(2500);
    const cf = page.locator('.el-message-box button').filter({ hasText: /确\s*认|确\s*定/ }).first();
    if (await cf.count()) { await cf.click({ force: true }); }
    await page.waitForTimeout(4000);
    const items2 = await query(code);
    return items2.find(x => x.quoteCode === code);
  };

  const code = 'PTF092230';
  // ===== 过审 =====
  const audited = await auditRow(code);
  console.log('过审后=', audited && { audit: audited.auditStatus, by: audited.auditBy });
  if (audited && audited.auditStatus === 1) {
    // ===== EDIT-04 已审核编辑→副本 =====
    const rowM = main().locator('tbody tr').first();
    await rowM.locator('button').filter({ hasText: '编辑' }).first().click({ timeout: 10000 });
    await page.waitForTimeout(4000);
    const dlg4 = page.locator('.el-dialog:visible').first();
    if (await dlg4.count().catch(() => 0)) {
      const title4 = await dlg4.locator('.el-dialog__title').first().innerText().catch(() => '');
      const d4Row = dlg4.locator('.el-table').first().locator('.el-table__body-wrapper tbody tr').first();
      await d4Row.locator('input').nth(1).fill('16.5', { force: true });
      await page.waitForTimeout(600);
      saveResp = null;
      const ok4 = page.locator('.el-dialog:visible .el-dialog__footer button').filter({ hasText: /确\s*定/ }).first();
      try { await ok4.click({ timeout: 10000 }); } catch (e) { await ok4.evaluate(el => el.click()).catch(() => {}); }
      await page.waitForTimeout(5000);
      const items4 = await query(code);
      const rows = items4.filter(x => x.quoteCode === code);
      const master = rows.find(x => x.auditStatus === 1);
      const copy = rows.find(x => x.auditStatus === 0);
      const ok04 = master && copy && rows.length >= 2;
      judge('TC-EDIT-04', ok04 ? 'PASS' : 'FAIL', `已审核编辑生成副本：同编码 ${code} 共 ${rows.length} 行（原始已审核=${!!master} 副本未审核=${!!copy}）弹框=${title4}`, { rows: rows.map(x => ({ audit: x.auditStatus, name: x.quoteName })), saveResp: JSON.stringify(saveResp).slice(0, 100) });
      console.log('EDIT-04', ok04 ? 'PASS' : 'FAIL', rows.map(x => x.auditStatus));
      if (copy) {
        const hasPrefix = (copy.quoteName || '').includes('副本');
        judge('TC-EDIT-08', hasPrefix ? 'PASS' : 'FAIL', `副本前缀（列表侧）：副本行名称=${JSON.stringify(copy.quoteName)}`, { copyName: copy.quoteName });
        console.log('EDIT-08', hasPrefix ? 'PASS' : 'FAIL', copy.quoteName);
        // ===== 副本过审→覆盖（LOG-05）=====
        const covered = await auditRow(code);
        if (covered) {
          const itemsF = await query(code);
          const finalRows = itemsF.filter(x => x.quoteCode === code);
          const onlyAudited = finalRows.length === 1 && finalRows[0].auditStatus === 1;
          // 修改记录
          await main().locator('tbody tr').first().locator('button').filter({ hasText: '更多' }).first().click({ timeout: 8000 }).catch(() => {});
          await page.waitForTimeout(1500);
          const logOpt = page.locator('.el-dropdown-menu__item:visible').filter({ hasText: '修改记录' }).first();
          let logText = '';
          if (await logOpt.count()) {
            await logOpt.click({ timeout: 8000 });
            await page.waitForTimeout(3000);
            logText = await page.locator('.el-dialog:visible, .el-drawer:visible').first().innerText().catch(() => '');
          }
          const hasVersions = /版本/.test(logText) && !/暂无数据/.test(logText);
          judge('TC-LOG-05', onlyAudited && hasVersions ? 'PASS' : 'FAIL', `副本过审覆盖：同编码剩 ${finalRows.length} 行已审核=${onlyAudited}；修改记录有数据=${hasVersions}`, { finalRows: finalRows.length, log_head: logText.slice(0, 300) });
          console.log('LOG-05', onlyAudited && hasVersions ? 'PASS' : 'FAIL', 'log 前100=', logText.slice(0, 100));
          console.log('修改记录全文(500)=', JSON.stringify(logText.slice(0, 500)));
        }
      }
    }
  } else {
    judge('TC-EDIT-04', 'NOT_EXECUTED', '过审失败（auditResp=' + JSON.stringify(auditResp).slice(0, 120) + '）', { auditResp });
  }
  await fr.locator('button', { hasText: '重置' }).first().click().catch(() => {});
  await page.screenshot({ path: '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/evidence/r3_copy_chain.png' }).catch(() => {});
  await page.close(); await browser.close();
  console.log('[R3-b3]', JSON.stringify(R));
})().catch(e => { console.error('FATAL', e.message); log({ tc_id: '_r3b3', status: 'ABORT', at: ts(), run_id: 'PP-R3-20261210', error: e.message }); process.exit(1); });

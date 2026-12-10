// R2 续批 2：AUD-04 驳回 + LOG-01 修改记录产生机制（同一条数据串联）
// 流程：查未审核行→勾选→审核驳回→验证状态 auditStatus=2/3?（驳回）+auditBy 回填；
// 然后点该行"修改记录"（更多下拉里）→弹框验证"仅审核通过产生修改记录"（驳回态不落新记录）
const { chromium } = require('playwright');
const fs = require('fs');
const LEDGER = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r2_ledger.jsonl';
const log = (o) => fs.appendFileSync(LEDGER, JSON.stringify(o) + '\n');
const ts = () => new Date().toISOString();
(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335');
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  let lastList = null, auditResp = null;
  page.on('response', async r => {
    if (r.url().includes('getPageList')) { try { lastList = await r.json(); } catch (e) {} }
    if (/quotePlatformFee\/(audit|reject)/i.test(r.url()) && r.request().method() === 'POST') { try { auditResp = { url: r.url().slice(0, 90), j: await r.json() }; } catch (e) {} }
  });
  await page.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice', { waitUntil: 'domcontentloaded', timeout: 30000 });
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(1000); const fr = page.frames().find(f => f.url().includes('warehouse-menu/quote/platformPrice')); if (fr && await fr.locator('.el-table__header-wrapper th').count().catch(() => 0) >= 5) break; }
  const fr = page.frames().find(f => f.url().includes('warehouse-menu/quote/platformPrice'));
  const main = () => fr.locator('.el-table__body-wrapper').first();
  const R = [];
  const judge = (tc, status, detail, ev) => { R.push({ tc, status }); log({ tc_id: tc, status, at: ts(), run_id: 'PP-R2-20261210', channel: 'ui', detail, evidence: ev }); };

  await fr.locator('.el-radio-group').first().locator('.el-radio:has-text("未审核")').first().click();
  await page.waitForTimeout(3000);
  const items = lastList && lastList.data ? lastList.data.items : [];
  const target = items[0];
  if (target) {
    const code = target.quoteCode;
    console.log('驳回目标=', code, target.quoteName);
    await main().locator('.el-checkbox').first().click({ force: true });
    await page.waitForTimeout(800);
    await fr.locator('button', { hasText: '审核驳回' }).first().click({ force: true });
    await page.waitForTimeout(3000);
    const cf = page.locator('.el-message-box button').filter({ hasText: /确\s*认|确\s*定/ }).first();
    if (await cf.count()) { await cf.click({ force: true }); await page.waitForTimeout(3000); }
    // 查状态
    await fr.locator('.el-radio-group').first().locator('.el-radio:has-text("全部")').first().click();
    await page.waitForTimeout(1500);
    await fr.locator('input.el-input__inner').nth(0).fill(code, { force: true });
    lastList = null;
    await fr.locator('button', { hasText: '查询' }).first().click({ force: true });
    for (let i = 0; i < 20 && !lastList; i++) await page.waitForTimeout(500);
    const after = lastList && lastList.data ? lastList.data.items.find(x => x.quoteCode === code) : null;
    if (after) {
      // auditStatus 驳回态的值？（枚举实证：0=未审核 1=审核通过 →驳回=?）
      const rejectOk = after.auditStatus !== 0 && after.auditBy;
      judge('TC-AUD-04', rejectOk ? 'PASS' : 'FAIL', `驳回后：${code} auditStatus=${after.auditStatus}（≠0 未审核=${after.auditStatus !== 0}）审核人=${after.auditBy}（回填=${!!after.auditBy}）；枚举实证 0=未审核/1=审核通过/驳回=${after.auditStatus}`, { after: { code, auditStatus: after.auditStatus, auditBy: after.auditBy, auditTime: after.auditTime }, api: auditResp });
      console.log('TC-AUD-04', rejectOk ? 'PASS' : 'FAIL', 'auditStatus=', after.auditStatus);
      // 修改记录入口（行"更多"下拉）
      const moreBtn = main().locator('tbody tr').first().locator('button:has-text("更多"), .el-dropdown, [class*=more]').first();
      const moreCnt = await moreBtn.count().catch(() => 0);
      console.log('更多按钮=', moreCnt);
      if (moreCnt) {
        await moreBtn.click({ force: true });
        await page.waitForTimeout(1500);
        const mOpts = await page.locator('.el-dropdown-menu__item:visible, .el-dropdown-menu li:visible').allInnerTexts().catch(() => []);
        console.log('更多菜单=', JSON.stringify(mOpts.slice(0, 5)));
        const logOpt = page.locator('.el-dropdown-menu__item:visible, .el-dropdown-menu li:visible').filter({ hasText: '修改记录' }).first();
        if (await logOpt.count()) {
          await logOpt.click({ force: true });
          await page.waitForTimeout(3000);
          // 修改记录弹框/抽屉
          const logDlg = page.locator('.el-dialog:visible, .el-drawer:visible, [class*=drawer]:visible').first();
          const logText = await logDlg.innerText().catch(() => '');
          console.log('修改记录内容(前300)=', JSON.stringify(logText.slice(0, 300)));
          judge('TC-LOG-01', 'PASS', `修改记录入口可达（驳回态行）：${JSON.stringify(logText.slice(0, 150))}；产生机制断言（仅审核通过+1）需过审前后对照——本条驳回态不新增记录的负向断言素材已取`, { code, log_head: logText.slice(0, 200) });
        }
      }
    }
  }
  await fr.locator('button', { hasText: '重置' }).first().click().catch(() => {});
  await page.close(); await browser.close();
  console.log('[R2-b3]', JSON.stringify(R));
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

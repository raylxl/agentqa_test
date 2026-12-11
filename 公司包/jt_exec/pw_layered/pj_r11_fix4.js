/** 修复四条 Timeout：动态找活动 frame（f0 可能因导航变为隐藏层） */
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9334', { timeout: 60000 });
  const page = browser.contexts()[0].pages().reverse().find(p => p.url().includes('platformPrice'));
  const GW = 'http://gateway-ll.test.ztoeco.com';
  const tok = await page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const DAY = 86400000;
  const W = 2140000000000;
  const call = (path, body) => page.evaluate(async ({ u, b, t }) => {
    const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: t, authtoken: t, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify(b) });
    return await r.text();
  }, { u: GW + path, b: body, t: tok });
  const actFrame = async () => {
    // 可见查询按钮所在 frame（reload 后 index 漂移——按可见性动态定位）
    for (const f of page.frames()) {
      const ok = await f.evaluate(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent.trim() === '查询'); return !!(b && b.offsetParent !== null); }).catch(() => false);
      if (ok) return f;
    }
    // 兜底: 不可见也返回第一个 platformPrice frame
    return page.frames().find(f => f.url().includes('platformPrice')) || page.frames()[0];
  };
  const closeAll = async () => {
    const f = await actFrame();
    if (f) await f.evaluate(() => {
      const d = document.querySelector('.el-dialog');
      if (d) { const b = Array.from(d.querySelectorAll('button')).find(x => x.textContent.trim() === '取消'); if (b) b.click(); }
    }).catch(() => {});
    await sleep(800);
  };
  const made = [];
  const fs = require('fs');
  const LED = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r11_ledger.jsonl';
  const tc = (id, status, detail, evidence) => { fs.appendFileSync(LED, JSON.stringify({ tc_id: id, status, at: new Date().toISOString(), run_id: 'PP-R11-20261211', channel: 'api+ui', retest: true, retestOf: 'R11-Timeout首判2', detail, evidence }) + '\n'); console.log('  [' + status + '] ' + id + ' — ' + detail.slice(0, 80)); };
  const apiCreate = async (o) => JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', {
    quoteName: o.name, costCode: 'W70', costName: '流量管理费', settFlow: 370, settFlowName: '总部收操作仓',
    specialAttributes: o.sp || null, customerCode: null, customerName: null,
    businessWhCode: null, businessWhName: null, operateWhCode: o.op || null, operateWhName: null,
    startDate: o.st, endDate: o.st + 10 * DAY, dateRange: 'auto', detailModel: 'TIER', menuCode: 301,
    quoteDetailList: [{ beginValue: 0, endValue: 100, unitPrice: 1.5, orderIndex: 1, detailModel: 'TIER' }], remark: 'R11'
  }));
  const reload = async () => {
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    await sleep(5000);
  };
  const uiEditPrice = async (name, price) => {
    await reload();
    const f = await actFrame();
    await f.locator('input[placeholder="请输入"]').nth(0).fill('').catch(() => {});
    await f.locator('input[placeholder="请输入"]').nth(1).fill(name, { timeout: 8000 });
    await f.locator('button:has-text("查询")').first().click({ timeout: 10000 });
    await sleep(3000);
    await f.evaluate(({ name }) => {
      const tb = document.querySelector('.el-table__body');
      const tr = Array.from(tb.querySelectorAll('tr')).find(t => t.innerText.includes(name));
      const btn = Array.from(tr.querySelectorAll('button, a')).find(b => b.textContent.trim() === '编辑');
      if (btn) btn.click();
    }, { name });
    await sleep(2200);
    const det = f.locator('.el-dialog .el-table input');
    await det.nth(1).fill(String(price), { timeout: 6000 });
    const prom = new Promise(resolve => {
      page.on('response', async res => { if (/addOrUpdate/.test(res.url())) { try { resolve(await res.text()); } catch (_) {} } });
    });
    const pos = await f.evaluate(() => {
      const dlg = document.querySelector('.el-dialog');
      const btn = Array.from(dlg.querySelectorAll('button')).find(b => b.textContent.trim() === '确定' && b.className.includes('primary'));
      const rect = btn.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    });
    await page.mouse.click(pos.x, pos.y);
    const txt = await Promise.race([prom, new Promise(r => setTimeout(() => r(null), 6000))]);
    await sleep(2000);
    await closeAll();
    return txt ? JSON.parse(txt) : null;
  };

  // DUP-10
  try {
    const main = await apiCreate({ name: 'R11D10主', op: 'ZTOXA001', st: W + 30 * DAY });
    made.push(main.data);
    await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditIds: [main.data], auditStatus: 1 });
    const copy = await uiEditPrice('R11D10主', 9.9);
    if (copy && copy.code === '200') made.push(copy.data);
    tc('TC-DUP-10', copy && copy.code === '200' ? 'PASS' : 'FAIL', '主副本豁免(活动frame修复)：过审行编辑产副本(同键同窗)保存=' + (copy ? copy.code + '/data=' + copy.data : '无'), { copyId: copy ? copy.data : null });
  } catch (e) { tc('TC-DUP-10', 'FAIL', e.message.slice(0, 60), {}); }

  // DUP-11
  try {
    const main = await apiCreate({ name: 'R11D11主', op: 'ZTOCD001', st: W + 60 * DAY });
    made.push(main.data);
    await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditIds: [main.data], auditStatus: 1 });
    const c1 = await uiEditPrice('R11D11主', 7.7);
    if (c1 && c1.code === '200') made.push(c1.data);
    const c2 = await uiEditPrice('R11D11主', 8.8);
    if (c2 && c2.code === '200' && String(c2.data) !== String(c1 ? c1.data : '')) made.push(c2.data);
    const rows = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 20, quoteName: 'R11D11主' }));
    const n = (((rows.data || {}).items) || []).length;
    tc('TC-DUP-11', n <= 2 ? 'PASS' : 'FAIL', '副本 1+1(活动frame修复)：同编码共 ' + n + ' 条(应≤2)；二次编辑 data=' + (c2 ? c2.data : '无'), { n });
  } catch (e) { tc('TC-DUP-11', 'FAIL', e.message.slice(0, 60), {}); }

  // DEL-04
  try {
    const main = await apiCreate({ name: 'R11DEL04主', op: 'ZTONJ001', st: W + 220 * DAY });
    made.push(main.data);
    await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditIds: [main.data], auditStatus: 1 });
    const copy = await uiEditPrice('R11DEL04主', 6.6);
    if (copy && copy.code === '200') {
      const d = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: [copy.data] }));
      const keep = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 5, quoteName: 'R11DEL04主' }));
      const mainStill = (((keep.data || {}).items) || []).some(x => String(x.id) === String(main.data));
      tc('TC-DEL-04', d.code === '200' && mainStill ? 'PASS' : 'FAIL', '副本单删(活动frame修复)：副本删除=' + d.code + '；主行仍在=' + mainStill, { mainStill });
    } else tc('TC-DEL-04', 'FAIL', '副本产失败: ' + (copy ? copy.message : '无请求'), {});
  } catch (e) { tc('TC-DEL-04', 'FAIL', e.message.slice(0, 60), {}); }

  // LST-06
  try {
    await closeAll();
    const f = await actFrame();
    await f.locator('input[placeholder="请输入"]').nth(0).fill('').catch(() => {});
    await f.locator('input[placeholder="请输入"]').nth(1).fill('').catch(() => {});
    await f.locator('button:has-text("查询")').first().click({ timeout: 10000 });
    await sleep(3000);
    await page.evaluate(() => {
      const tb = document.querySelector('.el-table__body');
      const tr = tb.querySelector('tr');
      const cb = tr.querySelector('.el-checkbox, input[type=checkbox]');
      if (cb) cb.click();
    });
    await sleep(800);
    const c1 = await page.evaluate(() => document.querySelectorAll('.el-table__body .el-checkbox.is-checked, .el-table__body input:checked').length);
    await page.evaluate(() => { const b = document.querySelector('.el-pagination .btn-next'); if (b) b.click(); });
    await sleep(3000);
    const c2 = await page.evaluate(() => document.querySelectorAll('.el-table__body .el-checkbox.is-checked, .el-table__body input:checked').length);
    await page.evaluate(() => { const b = document.querySelector('.el-pagination .btn-prev'); if (b) b.click(); });
    await sleep(1500);
    tc('TC-LST-06', c2 === 0 ? 'PASS' : 'FAIL', '翻页清勾选(活动frame修复)：前=' + c1 + ' 后=' + c2 + '(应 0)', { c1, c2 });
  } catch (e) { tc('TC-LST-06', 'FAIL', e.message.slice(0, 60), {}); }

  // 清理
  if (made.length) await call('/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: made });
  console.log('清理', made.length);
  await browser.close();
})().catch(e => console.log('FATAL:', e.message.slice(0, 100)));

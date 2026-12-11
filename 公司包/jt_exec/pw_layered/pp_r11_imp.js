/**
 * pp_r11_imp.js — R11：IMP 章导入线 6 条（导入链已通：上传→确定→导入提醒→结果页）
 *
 * 链路（2026-12-11 实证）：
 * - 导入按钮 → 弹框（footer 容器的确定按钮，非 el-dialog__footer）
 * - setInputFiles 上传 → POST upload/basic/fileImport
 * - 确定后弹"导入提醒"(是否去查看导入结果)——取消留在本页/确定跳结果页
 * - 导入记录: POST findImportFileList (gateway-ll /phecda/api/phecda/wbasic/import/)
 *   {id, status(3=失败/成功态待定), statusDesc, importLineSize, errorInfo, errorFileUrl}
 * - 错误详情: getImportErrorFileUrl {importFileId, userName} → 签名 URL → 下载 xlsx（行级错误信息）
 * - 联动校验在导入通道【生效】(费用↔流向不匹配会拦)——B6 拍板后的合法组合
 */
const { chromium } = require('playwright');
const GW = 'http://gateway-ll.test.ztoeco.com';
const CDP = 'http://127.0.0.1:9334';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const { execSync } = require('child_process');

async function call(page, path, body, token) {
  return page.evaluate(async ({ u, b, t }) => {
    const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: t, authtoken: t, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify(b) });
    return await r.text();
  }, { u: GW + path, b: body, t: token });
}
const getToken = p => p.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));

// UI 导入动作
async function uiImport(page, filePath) {
  const f0 = page.frames()[0];
  // 关残留弹框
  await page.evaluate(() => {
    const d = document.querySelector('.el-dialog');
    if (d) { const b = Array.from(d.querySelectorAll('button')).find(x => x.textContent.trim() === '取消'); if (b) b.click(); }
  }).catch(() => {});
  const mb = await page.evaluate(() => !!document.querySelector('.el-overlay-message-box')).catch(() => false);
  if (mb) await page.evaluate(() => { const m = document.querySelector('.el-overlay-message-box'); const b = Array.from(m.querySelectorAll('button')).find(x => x.textContent.trim() === '取消'); if (b) b.click(); }).catch(() => {});
  await sleep(800);
  // 回平台价格页(可能在导入结果页)
  if (!page.url().includes('platformPrice')) {
    await page.goto('http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await sleep(4000);
  }
  await f0.locator('button:has-text("导入")').first().click({ timeout: 10000 });
  await sleep(2000);
  await f0.locator('.el-dialog input[type=file]').first().setInputFiles(filePath, { timeout: 10000 });
  await sleep(2000);
  const r = await f0.evaluate(() => {
    const d = document.querySelector('.el-dialog');
    const btn = Array.from(d.querySelectorAll('button')).find(b => b.textContent.trim() === '确定' && b.className.includes('primary'));
    if (!btn) return null;
    const rect = btn.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });
  await page.mouse.click(r.x, r.y);
  await sleep(5000);
  // 处理导入提醒(取消)
  const rem = await f0.evaluate(() => !!document.querySelector('.el-overlay-message-box')).catch(() => false);
  if (rem) {
    await f0.evaluate(() => {
      const m = document.querySelector('.el-overlay-message-box');
      const b = Array.from(m.querySelectorAll('button')).find(x => x.textContent.trim() === '取消');
      if (b) b.click();
    });
  }
  await sleep(1500);
}

// 导入结果查询
async function importRec(page, tok) {
  const j = JSON.parse(await call(page, '/phecda/api/phecda/wbasic/import/findImportFileList', { pageNum: 1, pageSize: 3 }, tok));
  return ((j.result || {}).items || [])[0] || null;
}
// 错误行下载
async function errorRows(page, tok, importFileId) {
  const urlJ = JSON.parse(await call(page, '/phecda/api/phecda/wbasic/import/getImportErrorFileUrl', { importFileId, userName: 'heyanpeng' }, tok));
  if (!urlJ.result) return null;
  const r = await page.evaluate(async ({ url }) => {
    const f = await fetch(url);
    const buf = await f.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return { size: bytes.length, b64: bin.length < 90000 ? btoa(bin) : null };
  }, { url: urlJ.result });
  if (!r.b64) return { size: r.size, rows: [] };
  const fs = require('fs');
  const tmp = '/tmp/imp_err_' + importFileId + '.xlsx';
  fs.writeFileSync(tmp, Buffer.from(r.b64, 'base64'));
  // 解析 inline strings
  const z = require('child_process');
  const out = execSync('python3 -c "' +
    "import zipfile,re\n" +
    "z=zipfile.ZipFile('" + tmp + "')\n" +
    "s1=z.read('xl/worksheets/sheet1.xml').decode('utf-8',errors='ignore')\n" +
    "rows=re.findall(r'<row r=.(\\d+).[^>]*>(.*?)</row>',s1,re.S)\n" +
    "out=[]\n" +
    "for rn,content in rows[1:]:\n" +
    "    t=re.findall(r'<t[^>]*>([^<]*)</t>',content)\n" +
    "    out.append(t)\n" +
    "print(repr(out))" + '"', { encoding: 'utf8' }).trim();
  try { return { size: r.size, rows: eval(out) }; } catch (e) { return { size: r.size, rows: [], raw: out.slice(0, 200) }; }
}
async function findRow(page, tok, name) {
  const j = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 10, quoteName: name }, tok));
  return ((j.data || {}).items || [])[0] || null;
}

const LED = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r11_ledger.jsonl';
const fs = require('fs');
function log(o) { fs.appendFileSync(LED, JSON.stringify(o) + '\n'); }
function tc(id, status, detail, evidence) {
  log({ tc_id: id, status, at: new Date().toISOString(), run_id: 'PP-R11-20261211', channel: 'ui', detail, evidence });
  console.log(`  [${status}] ${id} — ${detail.slice(0, 95)}`);
}

(async () => {
  log({ run_start: true, run_id: 'PP-R11-IMP-20261211', at: new Date().toISOString(), round: 'R11-导入线', channel: 'ui', note: 'IMP 章 6 条（导入链已通）' });
  const browser = await chromium.connectOverCDP(CDP, { timeout: 60000 });
  const page = browser.contexts()[0].pages().reverse().find(p => p.url().includes('platformPrice') || p.url().includes('importFile'));
  await page.bringToFront().catch(() => {});
  const tok = await getToken(page);
  const made = [];

  // ============ IMP-01 合法 3 行导入 ============
  console.log('== IMP-01 ==');
  try {
    await uiImport(page, '/tmp/imp01_legal.xlsx');
    const rec = await importRec(page, tok);
    const rows = [];
    for (const nm of ['R11IMP01A', 'R11IMP01B', 'R11IMP01C']) {
      const r = await findRow(page, tok, nm);
      if (r) { rows.push({ name: nm, code: r.quoteCode, audit: r.auditStatus, flow: r.settFlowName, sp: r.specialAttributes, op: r.operateWhName }); made.push(r.id); }
      else rows.push({ name: nm, found: false });
    }
    const allIn = rows.length === 3 && rows.every(x => x.found !== false);
    const allUnaudit = rows.every(x => x.found !== false && x.audit === 0);
    tc('TC-IMP-01', (allIn && allUnaudit && rec && rec.statusDesc === '导入成功') ? 'PASS' : 'FAIL',
      `合法导入：记录=${rec ? rec.statusDesc + '/lines=' + rec.importLineSize : '无'}；3 行落库=${rows.filter(x => x.found !== false).length}/3；全部未审核=${allUnaudit}；编码分配=${rows.map(x => x.code).join(',')}`,
      { rec: rec ? { desc: rec.statusDesc, lines: rec.importLineSize, err: (rec.errorInfo || '').slice(0, 40) } : null, rows });
  } catch (e) { tc('TC-IMP-01', 'FAIL', '异常: ' + e.message.slice(0, 80), { err: e.message }); }

  // ============ IMP-02 明细两空非法行整批失败 ============
  console.log('== IMP-02 ==');
  try {
    // 行2/3 合法, 行4 单价+最低都空
    execSync(`python3 -c "
import sys; sys.path.insert(0, '.')
from pj_mkimp import mkimp, DAY
W = 2114697600000 + 100*DAY
mkimp('/tmp/imp02_atomic.xlsx', [
    { 'name': 'R11IMP02A', 'cc': '流量管理费', 'flow': '总部收操作仓', 'sp': None, 'op': '北京直营仓1', 'start': W, 'end': W+10*DAY, 'segs': [[100, 1.5, None, None]] },
    { 'name': 'R11IMP02B', 'cc': '业务管理费', 'flow': '总部收业务仓', 'sp': '贴单即发', 'op': '北京直营仓1', 'start': W+20*DAY, 'end': W+30*DAY, 'segs': [[100, 2.5, None, None]] },
    { 'name': 'R11IMP02C', 'cc': '流量管理费', 'flow': '总部收操作仓', 'sp': None, 'op': '北京直营仓1', 'start': W+40*DAY, 'end': W+50*DAY, 'segs': [[100, None, None, None]] },
])
print('ok')
"`, { cwd: __dirname, encoding: 'utf8' });
    await uiImport(page, '/tmp/imp02_atomic.xlsx');
    const rec = await importRec(page, tok);
    const errs = rec && rec.status !== 1 ? await errorRows(page, tok, rec.id) : null;
    // 库内应无 A/B/C
    const leaks = [];
    for (const nm of ['R11IMP02A', 'R11IMP02B', 'R11IMP02C']) {
      const r = await findRow(page, tok, nm);
      if (r) { leaks.push(nm); made.push(r.id); }
    }
    const atomic = leaks.length === 0;
    const errC = errs && errs.rows ? errs.rows.find(r => JSON.stringify(r).includes('R11IMP02C')) : null;
    tc('TC-IMP-02', (atomic && rec && rec.statusDesc === '导入失败') ? 'PASS' : 'FAIL',
      `整批原子：记录=${rec ? rec.statusDesc + '/' + (rec.errorInfo || '').slice(0, 30) : '无'}；库内泄漏=${leaks.length}行（应 0=合法行也未导入）；错误定位行C=${errC ? '有(' + (JSON.stringify(errC).slice(0, 60)) + ')' : '无'}`,
      { rec: rec ? { desc: rec.statusDesc, err: (rec.errorInfo || '').slice(0, 50) } : null, leaks, errC: errC ? JSON.stringify(errC).slice(0, 120) : null });
  } catch (e) { tc('TC-IMP-02', 'FAIL', '异常: ' + e.message.slice(0, 80), { err: e.message }); }

  // ============ IMP-03 客户业务仓归属不匹配整批失败 ============
  console.log('== IMP-03 ==');
  try {
    // 行1: 客户=契约自测客户172(归属成都)+业务仓=武汉(不匹配) → 拦
    execSync(`python3 -c "
import sys; sys.path.insert(0, '.')
from pj_mkimp import mkimp, DAY
W = 2114697600000 + 200*DAY
mkimp('/tmp/imp03_cust.xlsx', [
    { 'name': 'R11IMP03A', 'cc': '流量管理费', 'flow': '总部收操作仓', 'sp': None, 'cust': '契约自测客户172', 'biz': '武汉直营仓', 'start': W, 'end': W+10*DAY, 'segs': [[100, 1.5, None, None]] },
    { 'name': 'R11IMP03B', 'cc': '流量管理费', 'flow': '总部收操作仓', 'sp': None, 'op': '广州直营仓', 'start': W+20*DAY, 'end': W+30*DAY, 'segs': [[100, 2.5, None, None]] },
])
print('ok')
"`, { cwd: __dirname, encoding: 'utf8' });
    await uiImport(page, '/tmp/imp03_cust.xlsx');
    const rec = await importRec(page, tok);
    const errs = rec ? await errorRows(page, tok, rec.id) : null;
    const leaks = [];
    for (const nm of ['R11IMP03A', 'R11IMP03B']) {
      const r = await findRow(page, tok, nm);
      if (r) { leaks.push(nm); made.push(r.id); }
    }
    const errA = errs && errs.rows ? errs.rows.find(r => JSON.stringify(r).includes('R11IMP03A')) : null;
    tc('TC-IMP-03', (leaks.length === 0 && rec && rec.statusDesc === '导入失败') ? 'PASS' : 'FAIL',
      `客户仓不匹配整批：记录=${rec ? rec.statusDesc : '无'}；泄漏=${leaks.length}（应 0）；错误行A=${errA ? (JSON.stringify(errA).slice(0, 80)) : '无'}`,
      { leaks, errA: errA ? JSON.stringify(errA).slice(0, 150) : null });
  } catch (e) { tc('TC-IMP-03', 'FAIL', '异常: ' + e.message.slice(0, 80), { err: e.message }); }

  // ============ IMP-04 枚举非法行 ============
  console.log('== IMP-04 ==');
  try {
    // 行2/3/4 非法枚举(费用名/流向/特殊属性错值)
    execSync(`python3 -c "
import sys; sys.path.insert(0, '.')
from pj_mkimp import mkimp, DAY
W = 2114697600000 + 300*DAY
mkimp('/tmp/imp04_enum.xlsx', [
    { 'name': 'R11IMP04A', 'cc': '流量管理费', 'flow': '总部收操作仓', 'sp': None, 'op': '青岛直营仓', 'start': W, 'end': W+10*DAY, 'segs': [[100, 1.5, None, None]] },
    { 'name': 'R11IMP04B', 'cc': '仓储管理费', 'flow': '总部收操作仓', 'sp': None, 'op': '青岛直营仓', 'start': W+20*DAY, 'end': W+30*DAY, 'segs': [[100, 2.5, None, None]] },
    { 'name': 'R11IMP04C', 'cc': '流量管理费', 'flow': '总部收网点', 'sp': None, 'op': '青岛直营仓', 'start': W+40*DAY, 'end': W+50*DAY, 'segs': [[100, 3.5, None, None]] },
    { 'name': 'R11IMP04D', 'cc': '流量管理费', 'flow': '总部收操作仓', 'sp': '夜间直发', 'op': '青岛直营仓', 'start': W+60*DAY, 'end': W+70*DAY, 'segs': [[100, 4.5, None, None]] },
])
print('ok')
"`, { cwd: __dirname, encoding: 'utf8' });
    await uiImport(page, '/tmp/imp04_enum.xlsx');
    const rec = await importRec(page, tok);
    const errs = rec ? await errorRows(page, tok, rec.id) : null;
    const leaks = [];
    for (const nm of ['R11IMP04A', 'R11IMP04B', 'R11IMP04C', 'R11IMP04D']) {
      const r = await findRow(page, tok, nm);
      if (r) { leaks.push(nm); made.push(r.id); }
    }
    const errRows = errs && errs.rows ? errs.rows.length : 0;
    tc('TC-IMP-04', (leaks.length === 0 && rec && rec.statusDesc === '导入失败' && errRows >= 3) ? 'PASS' : 'FAIL',
      `枚举非法整批：记录=${rec ? rec.statusDesc : '无'}；错误行=${errRows}（B费用枚举错/C流向枚举错/D特殊属性枚举错，应≥3 行被定位）；泄漏=${leaks.length}（应 0——A 合法行也未导入）`,
      { leaks, errRows, errs: errs ? errs.rows.map(r => JSON.stringify(r).slice(0, 100)) : null });
  } catch (e) { tc('TC-IMP-04', 'FAIL', '异常: ' + e.message.slice(0, 80), { err: e.message }); }

  // ============ IMP-05 库内判重整批失败 ============
  console.log('== IMP-05 ==');
  try {
    // 先造库内行(流量+收操作仓+西安+窗 X)
    const W = 2114697600000 + 400 * 86400000;
    const body = {
      quoteName: 'R11IMP05库', costCode: 'W70', costName: '流量管理费', settFlow: 370, settFlowName: '总部收操作仓',
      specialAttributes: null, customerCode: null, customerName: null,
      businessWhCode: null, businessWhName: null, operateWhCode: 'ZTOXA001', operateWhName: null,
      startDate: W, endDate: W + 10 * 86400000, dateRange: 'auto',
      detailModel: 'TIER', menuCode: 301,
      quoteDetailList: [{ beginValue: 0, endValue: 100, unitPrice: 9.9, orderIndex: 1, detailModel: 'TIER' }],
      remark: 'R11 IMP05'
    };
    const madeJ = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/addOrUpdate', body, tok));
    made.push(madeJ.data);
    // 导入文件: 行1=同键同窗(判重, 单价不同仍重) 行2=合法
    execSync(`python3 -c "
import sys; sys.path.insert(0, '.')
from pj_mkimp import mkimp, DAY
W = ${W}
mkimp('/tmp/imp05_dup.xlsx', [
    { 'name': 'R11IMP05文', 'cc': '流量管理费', 'flow': '总部收操作仓', 'sp': None, 'op': '西安直营仓', 'start': W, 'end': W+10*DAY, 'segs': [[100, 8.8, None, None]] },
    { 'name': 'R11IMP05B', 'cc': '流量管理费', 'flow': '总部收操作仓', 'sp': None, 'op': '南京直营仓', 'start': W+20*DAY, 'end': W+30*DAY, 'segs': [[100, 2.2, None, None]] },
])
print('ok')
"`, { cwd: __dirname, encoding: 'utf8' });
    await uiImport(page, '/tmp/imp05_dup.xlsx');
    const rec = await importRec(page, tok);
    const errs = rec ? await errorRows(page, tok, rec.id) : null;
    // 库内行不受影响
    const keep = await findRow(page, tok, 'R11IMP05库');
    const leaks = [];
    for (const nm of ['R11IMP05文', 'R11IMP05B']) {
      const r = await findRow(page, tok, nm);
      if (r) { leaks.push(nm); made.push(r.id); }
    }
    const errW = errs && errs.rows ? errs.rows.find(r => JSON.stringify(r).includes('R11IMP05文')) : null;
    tc('TC-IMP-05', (leaks.length === 0 && keep && rec && rec.statusDesc === '导入失败') ? 'PASS' : 'FAIL',
      `库内判重整批：记录=${rec ? rec.statusDesc : '无'}；判重行定位=${errW ? '有' : '无'}；泄漏=${leaks.length}（应 0）；库内原行不受影响=${!!keep}（价格=${keep ? keep.quoteCode : '?'}）`,
      { leaks, keep: !!keep, errW: errW ? JSON.stringify(errW).slice(0, 120) : null });
  } catch (e) { tc('TC-IMP-05', 'FAIL', '异常: ' + e.message.slice(0, 80), { err: e.message }); }

  // ============ IMP-06 文件内两行互重 ============
  console.log('== IMP-06 ==');
  try {
    execSync(`python3 -c "
import sys; sys.path.insert(0, '.')
from pj_mkimp import mkimp, DAY
W = 2114697600000 + 500*DAY
mkimp('/tmp/imp06_mutual.xlsx', [
    { 'name': 'R11IMP06A', 'cc': '流量管理费', 'flow': '总部收操作仓', 'sp': None, 'op': '杭州直营仓', 'start': W, 'end': W+10*DAY, 'segs': [[100, 1.5, None, None]] },
    { 'name': 'R11IMP06B', 'cc': '流量管理费', 'flow': '总部收操作仓', 'sp': None, 'op': '杭州直营仓', 'start': W, 'end': W+10*DAY, 'segs': [[100, 2.5, None, None]] },
])
print('ok')
"`, { cwd: __dirname, encoding: 'utf8' });
    await uiImport(page, '/tmp/imp06_mutual.xlsx');
    const rec = await importRec(page, tok);
    const errs = rec ? await errorRows(page, tok, rec.id) : null;
    const leaks = [];
    for (const nm of ['R11IMP06A', 'R11IMP06B']) {
      const r = await findRow(page, tok, nm);
      if (r) { leaks.push(nm); made.push(r.id); }
    }
    const errN = errs && errs.rows ? errs.rows.filter(r => /R11IMP06/.test(JSON.stringify(r))).length : 0;
    tc('TC-IMP-06', (leaks.length === 0 && rec && rec.statusDesc === '导入失败') ? 'PASS' : 'FAIL',
      `文件内互重整批：记录=${rec ? rec.statusDesc : '无'}；互重两行被定位=${errN}行（应 2）；泄漏=${leaks.length}（应 0）`,
      { leaks, errN });
  } catch (e) { tc('TC-IMP-06', 'FAIL', '异常: ' + e.message.slice(0, 80), { err: e.message }); }

  // ============ 收尾 ============
  console.log('== 收尾 ==');
  const delIds = made.filter(v => typeof v === 'number');
  if (delIds.length) {
    const d = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: delIds }, tok));
    console.log('清理', delIds.length, '条:', d.code);
  }
  log({ run_end: true, run_id: 'PP-R11-IMP-20261211', at: new Date().toISOString(), note: 'R11 IMP 链完毕' });
  await browser.close();
  console.log('R11 IMP DONE');
})().catch(e => {
  console.error('FATAL:', e.message);
  log({ run_error: true, run_id: 'PP-R11-IMP-20261211', at: new Date().toISOString(), err: e.message });
  process.exit(1);
});

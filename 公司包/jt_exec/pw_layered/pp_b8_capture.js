/**
 * B8 定性抓包 v2
 *
 * 策略修正：B 不造数（过去日期必撞判重键），直接复用存量中一条「已审核+已生效」记录；
 *          A 造一条「未审核+未开始生效」记录（可删）。
 *
 * 目标：抓 UI 混勾 A+B 删除时的真实 delete 请求体
 *   假说 A：UI 只传首行 id → 真缺陷（多 id 不支持）
 *   假说 B：UI 传全部 id → R7 的 S208 是执行器参数名/格式写错（伪缺陷）
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const PORT = process.env.CDP_PORT || '9334';
const GW = 'http://gateway-ll.test.ztoeco.com';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const OUT = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/evidence';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TS = Date.now().toString().slice(-6);
const D = 24 * 3600 * 1000;

(async () => {
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`, { timeout: 20000 });
  const page = await (await b.contexts()[0]).newPage();
  page.setDefaultTimeout(60000);

  const cap = [];
  const resp = [];
  page.on('request', r => {
    if (/quotePlatformFee\/delete/.test(r.url())) {
      cap.push({ at: new Date().toISOString(), method: r.method(), url: r.url(), body: r.postData(), ct: r.headers()['content-type'] });
    }
  });
  page.on('response', async r => {
    if (!/quotePlatformFee\/delete/.test(r.url())) return;
    try { resp.push({ at: new Date().toISOString(), status: r.status(), body: (await r.text()).slice(0, 500) }); } catch (_) {}
  });

  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(14000);

  const token = await page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
  const call = (p, body) => page.evaluate(async ({ u, bb, tt }) => {
    const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: tt, authtoken: tt, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify(bb) });
    return await r.text();
  }, { u: GW + p, bb: body, tt: token });
  const detail = async id => { try { const d = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id })); return d.data; } catch (e) { return null; } };

  const org = await page.evaluate(() => { try { const ai = JSON.parse(localStorage.getItem('authInfo') || '{}'); return ai.currentOrgName; } catch (e) { return null; } });
  console.log('机构:', org);
  if (org !== '总部') { console.error('非总部，中止'); process.exit(2); }

  // ---------- 1. 从存量取一条「已审核+已生效」作为 B ----------
  console.log('\n=== 1/6 选取 B（存量已审核+已生效） ===');
  const now = Date.now();
  let B = null;
  for (let p = 1; p <= 4 && !B; p++) {
    const q = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: p, pageSize: 100 }));
    B = (q.data.items || []).find(r => r.auditStatus === 1 && r.startDate <= now);
    if (B) console.log(`  批次${p} 命中: id=${B.id} code=${B.quoteCode} name=${B.quoteName} start=${new Date(B.startDate).toISOString().slice(0, 10)}`);
  }
  if (!B) { console.error('未找到可用 B'); process.exit(2); }

  // ---------- 2. 造 A（未审核 + 未开始生效 = 可删） ----------
  console.log('\n=== 2/6 造 A（未审核+未生效） ===');
  const q1 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 1 }));
  const tpl = await detail(q1.data.items[0].id);
  const nameA = `B8CAP_A_${TS}`;
  const s = Date.now() + 9000 * D, e = s + 10 * D;
  const bodyA = {
    ...tpl, id: null, quoteCode: null, quoteName: nameA,
    auditStatus: 0, auditBy: null, auditTime: null,
    createBy: null, createTime: null, modifyBy: null, modifyTime: null,
    startDate: s, endDate: e,
    dateRange: `${new Date(s).toISOString().slice(0, 10)} 至 ${new Date(e).toISOString().slice(0, 10)}`,
    quoteDetailList: (tpl.quoteDetailList || []).map(d => ({ ...d, id: null, quoteId: null })),
  };
  const ra = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', bodyA));
  console.log(`  A 新增: code=${ra.code} msg=${String(ra.message || '').slice(0, 50)} id=${ra.data}`);
  if (!ra.data) { console.error('A 造数失败'); process.exit(2); }
  const A = { id: ra.data, name: nameA };
  await sleep(1800);
  const dA = await detail(A.id);
  A.code = dA.quoteCode;
  console.log(`  复核 A: id=${A.id} code=${A.code} auditStatus=${dA.auditStatus} start=${new Date(dA.startDate).toISOString().slice(0, 10)}`);

  // ---------- 3. 基线：API 单删 B 应被拒 ----------
  console.log('\n=== 3/6 基线：API 单条删 B（应被拒） ===');
  const baseDel = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: [B.id] }));
  console.log(`  → code=${baseDel.code} msg=${String(baseDel.message || '').slice(0, 60)}`);

  // ---------- 4. UI 混勾 A+B 删除 ----------
  console.log('\n=== 4/6 UI 混勾 A+B 删除（抓包） ===');
  let fr = null;
  for (const f of page.frames()) {
    try { if (/platformPrice/i.test(f.url()) && await f.locator('.el-table').count() > 0) { fr = f; break; } } catch (_) {}
  }
  if (!fr) { console.error('FRAME_NOT_FOUND'); process.exit(2); }

  // 查询区结构（2026-12-11 实测）：.el-input__inner 的 nth(0)=报价编码, nth(1)=报价名称
  async function findCodeInput() {
    return fr.locator('.el-input__inner').nth(0);
  }
  async function search(code) {
    const inp = await findCodeInput();
    await inp.fill('');
    if (code) await inp.fill(code);
    await sleep(400);
    await fr.locator('button:has-text("查询")').first().click({ timeout: 10000 });
    await sleep(3500);
  }

  // 勾 A
  await search(A.code);
  let rows = await fr.locator('.el-table tbody tr').count();
  console.log(`  查 A(${A.code}): ${rows} 行`);
  if (!rows) { console.error('A 未查到'); process.exit(2); }
  await fr.locator('.el-table tbody tr').first().locator('.el-checkbox').first().click({ timeout: 10000 });
  await sleep(900);
  console.log('  已勾 A');

  // 勾 B（跨查询后勾选状态是否保留，实测）
  await search(B.quoteCode);
  rows = await fr.locator('.el-table tbody tr').count();
  console.log(`  查 B(${B.quoteCode}): ${rows} 行`);
  if (!rows) { console.error('B 未查到'); process.exit(2); }
  await fr.locator('.el-table tbody tr').first().locator('.el-checkbox').first().click({ timeout: 10000 });
  await sleep(900);
  console.log('  已勾 B');

  // 点批量删除
  const delBtn = fr.locator('button:has-text("删除")').first();
  console.log(`  删除按钮 count=${await delBtn.count()}`);
  await delBtn.click({ timeout: 10000 });
  await sleep(2500);

  // 二次确认
  const confirmBtn = page.locator('.el-message-box__btns button:has-text("确定"), .el-dialog__footer button:has-text("确定")').first();
  const cCnt = await confirmBtn.count();
  console.log(`  确认按钮 count=${cCnt}`);
  if (cCnt) { console.log('  点确认…'); await confirmBtn.click({ timeout: 10000 }); await sleep(4000); }

  // 页面提示
  const msgs = await page.locator('.el-message, .el-message__content').allInnerTexts().catch(() => []);
  console.log('  页面提示:', JSON.stringify(msgs).slice(0, 300));

  console.log(`\n  >>>>>> 混勾抓到 ${cap.length} 个 delete 请求 <<<<<<`);
  cap.forEach((c, i) => console.log(`   [${i + 1}] ${c.method} ${c.url}\n       content-type: ${c.ct}\n       body: ${c.body}`));
  console.log('  响应:', JSON.stringify(resp.slice(-3)).slice(0, 500));

  // 混勾结果落库核查
  const aAfter = await detail(A.id).catch(() => null);
  const bAfter = await detail(B.id).catch(() => null);
  console.log(`\n  混勾后 A: ${aAfter ? '仍存在' : '已删'} | B: ${bAfter ? '仍存在' : '已删'}`);

  // ---------- 5. 对照：只勾 A 删除（应成功） ----------
  console.log('\n=== 5/6 对照：只勾 A 删除（应成功） ===');
  const capMixed = [...cap];
  const respMixed = [...resp];
  cap.length = 0; resp.length = 0;

  await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
  await sleep(13000);
  fr = null;
  for (const f of page.frames()) {
    try { if (/platformPrice/i.test(f.url()) && await f.locator('.el-table').count() > 0) { fr = f; break; } } catch (_) {}
  }
  await search(A.code);
  const rA = await fr.locator('.el-table tbody tr').count();
  console.log(`  查 A: ${rA} 行`);
  if (rA > 0) {
    await fr.locator('.el-table tbody tr').first().locator('.el-checkbox').first().click({ timeout: 10000 });
    await sleep(800);
    await fr.locator('button:has-text("删除")').first().click({ timeout: 10000 });
    await sleep(2500);
    const cb2 = page.locator('.el-message-box__btns button:has-text("确定"), .el-dialog__footer button:has-text("确定")').first();
    if (await cb2.count()) { await cb2.click({ timeout: 10000 }); await sleep(3500); }
    console.log(`  >>>>>> 单勾抓到 ${cap.length} 个 delete 请求 <<<<<<`);
    cap.forEach((c, i) => console.log(`   [${i + 1}] body: ${c.body}`));
    console.log('  响应:', JSON.stringify(resp.slice(-2)).slice(0, 400));
    const a2 = await detail(A.id).catch(() => null);
    console.log(`  单勾后 A: ${a2 ? '仍存在' : '已删 ✅'}`);
  } else {
    console.log('  A 已不存在（混勾时已被删？）');
  }

  // ---------- 6. 落盘 ----------
  console.log('\n=== 6/6 落盘 ===');
  const result = {
    at: new Date().toISOString(), ts: TS, org,
    A: { id: A.id, code: A.code, name: A.name, auditStatus: dA.auditStatus, startDate: dA.startDate, expect: '可删' },
    B: { id: B.id, code: B.quoteCode, name: B.quoteName, auditStatus: B.auditStatus, startDate: B.startDate, expect: '不可删' },
    baselineApiDeleteB: { code: baseDel.code, message: baseDel.message },
    mixed: { requests: capMixed.map(c => ({ method: c.method, url: c.url, contentType: c.ct, body: c.body })), responses: respMixed },
    single: { requests: cap.map(c => ({ method: c.method, url: c.url, contentType: c.ct, body: c.body })), responses: resp },
  };
  fs.writeFileSync(path.join(OUT, `B8_抓包_${TS}.json`), JSON.stringify(result, null, 2));
  fs.writeFileSync('/tmp/pp_b8_cap.json', JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ A: A.code, B: B.quoteCode, mixedReq: capMixed.length, singleReq: cap.length }, null, 2));
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message, e.stack); process.exit(1); });

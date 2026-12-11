/**
 * B8 定性抓包 v3 —— 同屏混勾（不切查询，避免勾选被清空）
 *
 * v2 教训：
 *   1. UI 提示其实是 `报价【XXX】已生效且审核通过，不允许删除`——**已含不可操作项标识**，B7 疑为伪缺陷
 *   2. 跨查询后勾选状态被清空，只勾上了 B → deleteIds 只有 1 个元素，无法证明多 id 支持
 *
 * v3 策略：pageSize=100 全量单屏 → 在 DOM 里按 quoteCode 定位 A/B 两行 → 分别勾选 → 删除 → 抓包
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
    if (/quotePlatformFee\/delete/.test(r.url())) cap.push({ at: Date.now(), method: r.method(), url: r.url(), body: r.postData(), ct: r.headers()['content-type'] });
  });
  page.on('response', async r => {
    if (!/quotePlatformFee\/delete/.test(r.url())) return;
    try { resp.push({ at: Date.now(), status: r.status(), body: (await r.text()).slice(0, 500) }); } catch (_) {}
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
  if (org !== '总部') { console.error('非总部'); process.exit(2); }

  // ---------- 1. 造 A（未审核+未生效=可删），startDate 设近未来使排序靠前 ----------
  console.log('\n=== 1/5 造 A（可删） ===');
  const q1 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 1 }));
  const tpl = await detail(q1.data.items[0].id);
  const nameA = `B8CAP_A_${TS}`;
  const s = Date.now() + 3 * D, e = s + 5 * D;
  const ra = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', {
    ...tpl, id: null, quoteCode: null, quoteName: nameA,
    auditStatus: 0, auditBy: null, auditTime: null,
    createBy: null, createTime: null, modifyBy: null, modifyTime: null,
    startDate: s, endDate: e,
    dateRange: `${new Date(s).toISOString().slice(0, 10)} 至 ${new Date(e).toISOString().slice(0, 10)}`,
    quoteDetailList: (tpl.quoteDetailList || []).map(d => ({ ...d, id: null, quoteId: null })),
  }));
  console.log(`  A: code=${ra.code} id=${ra.data}`);
  if (!ra.data) process.exit(2);
  const A = { id: ra.data, name: nameA };
  await sleep(1800);
  const dA = await detail(A.id);
  A.code = dA.quoteCode;
  console.log(`  复核 A: id=${A.id} code=${A.code} auditStatus=${dA.auditStatus}`);

  // ---------- 2. 取一条 B（已审核+已生效=不可删） ----------
  const qb = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 100 }));
  const now = Date.now();
  const B = (qb.data.items || []).find(r => r.auditStatus === 1 && r.startDate <= now);
  if (!B) { console.error('未找到 B'); process.exit(2); }
  console.log(`  B: id=${B.id} code=${B.quoteCode} name=${B.quoteName}`);

  // ---------- 3. 刷新页面 → 设 100 条/页 → 同屏勾选 ----------
  console.log('\n=== 2/5 刷新 + 设 100 条/页 ===');
  await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
  await sleep(14000);
  let fr = null;
  for (const f of page.frames()) {
    try { if (/platformPrice/i.test(f.url()) && await f.locator('.el-table').count() > 0) { fr = f; break; } } catch (_) {}
  }
  if (!fr) { console.error('FRAME_NOT_FOUND'); process.exit(2); }

  // 切 100 条/页
  try {
    const szSel = fr.locator('.el-pagination .el-select').first();
    await szSel.click({ timeout: 8000 });
    await sleep(1200);
    const opt = fr.locator('.el-select-dropdown:visible .el-select-dropdown__item').filter({ hasText: /100\s*条/ }).first();
    if (await opt.count()) { await opt.click({ timeout: 8000 }); await sleep(5000); console.log('  已切 100 条/页'); }
  } catch (e) { console.log('  切页大小失败:', e.message.slice(0, 60)); }

  // 在 DOM 里按 quoteCode 找行
  async function findRow(code) {
    const rows = fr.locator('.el-table tbody tr');
    const n = await rows.count();
    for (let i = 0; i < n; i++) {
      const t = await rows.nth(i).innerText().catch(() => '');
      if (t.includes(code)) return { row: rows.nth(i), idx: i, text: t.replace(/\s+/g, ' ').slice(0, 90) };
    }
    return null;
  }

  const rowA = await findRow(A.code);
  const rowB = await findRow(B.quoteCode);
  console.log(`\n=== 3/5 同屏定位 ===`);
  console.log(`  A(${A.code}): ${rowA ? `行${rowA.idx} ✅` : '❌ 不在本屏'} | ${rowA?.text || ''}`);
  console.log(`  B(${B.quoteCode}): ${rowB ? `行${rowB.idx} ✅` : '❌ 不在本屏'} | ${rowB?.text || ''}`);

  if (!rowA || !rowB) {
    console.log('\n  !! 无法同屏，改走「名称模糊查询」双命中策略');
    // 兜底：直接看第一页是否有 A
    process.exit(3);
  }

  // ---------- 4. 依次勾选 A、B（同屏，不切查询） ----------
  console.log('\n=== 4/5 同屏勾选 A + B ===');
  await rowA.row.locator('.el-checkbox').first().click({ timeout: 10000 });
  await sleep(900);
  console.log('  已勾 A');
  await rowB.row.locator('.el-checkbox').first().click({ timeout: 10000 });
  await sleep(900);
  console.log('  已勾 B');

  // 确认勾选数
  const checked = await fr.locator('.el-table tbody tr .el-checkbox__input.is-checked').count();
  console.log(`  当前勾选数 = ${checked}（期望 2）`);

  // 点删除
  cap.length = 0; resp.length = 0;
  await fr.locator('button:has-text("删除")').first().click({ timeout: 10000 });
  await sleep(2500);

  // 二次确认
  const confirmBtn = page.locator('.el-message-box__btns button:has-text("确定"), .el-dialog__footer button:has-text("确定")').first();
  const cCnt = await confirmBtn.count();
  console.log(`  确认弹框 count=${cCnt}`);
  if (cCnt) { console.log('  点确认…'); await confirmBtn.click({ timeout: 10000 }); await sleep(4000); }

  const msgs = await page.locator('.el-message, .el-message__content').allInnerTexts().catch(() => []);
  console.log('  页面提示:', JSON.stringify([...new Set(msgs)]).slice(0, 400));

  console.log(`\n  >>>>>> 混勾抓到 ${cap.length} 个 delete 请求 <<<<<<`);
  cap.forEach((c, i) => console.log(`   [${i + 1}] ${c.method} ${c.url}\n       ct: ${c.ct}\n       body: ${c.body}`));
  console.log('  响应:', JSON.stringify(resp).slice(0, 500));

  const aAfter = await detail(A.id).catch(() => null);
  const bAfter = await detail(B.id).catch(() => null);
  console.log(`\n  混勾后 A: ${aAfter ? '仍存在' : '已删'} | B: ${bAfter ? '仍存在' : '已删'}`);

  // ---------- 5. 落盘 ----------
  const result = {
    at: new Date().toISOString(), ts: TS, org,
    A: { id: A.id, code: A.code, name: A.name, auditStatus: 0, expect: '可删' },
    B: { id: B.id, code: B.quoteCode, name: B.quoteName, auditStatus: B.auditStatus, expect: '不可删' },
    checkedCount: checked,
    uiMessages: [...new Set(msgs)],
    mixed: { requests: cap.map(c => ({ method: c.method, url: c.url, contentType: c.ct, body: c.body })), responses: resp },
    after: { A: aAfter ? 'exists' : 'deleted', B: bAfter ? 'exists' : 'deleted' },
  };
  fs.writeFileSync(path.join(OUT, `B8_抓包_${TS}.json`), JSON.stringify(result, null, 2));
  fs.writeFileSync('/tmp/pp_b8_cap.json', JSON.stringify(result, null, 2));
  console.log('\n落盘:', `B8_抓包_${TS}.json`);
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message, e.stack); process.exit(1); });

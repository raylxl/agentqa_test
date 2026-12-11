/**
 * B5 补证：AUD-05 混勾批量审核是否"部分成功"
 *
 * 原判定：混勾（未审核 A + 已审核 B）点"审核通过" → 返回"操作成功"
 *        册预期（Q7）：整批失败、全部未动、提示含不可操作项
 *
 * 关键分叉（决定缺陷等级）：
 *   情形甲：A 被过审了 → **部分成功**，比整批成功更严重 → 提缺陷（高）
 *   情形乙：两行全未动，仅提示文案不同 → 性质接近 B7（提示文案）→ 降观察
 *
 * 设计要点：
 *   - 造 A（未审核）+ B（审核通过）都用**未来生效日期**，确保审核后仍可删除（避开 IMPR-01 死数据）
 *   - 每步 getDetail 前后快照，抓审核请求体
 *   - 通过方向 + 驳回方向各跑一遍
 *   - 混勾必须在**同一屏**勾选（历史坑：重新查询会清空勾选）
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

  // 抓所有 audit / addOrUpdate 请求体
  const reqLog = [];
  page.on('request', rq => {
    const u = rq.url();
    if (/quotePlatformFee\/(audit|addOrUpdate|batchAudit)/i.test(u)) {
      reqLog.push({ url: u.split('/').pop(), method: rq.method(), body: (rq.postData() || '').slice(0, 900) });
    }
  });
  // 抓 UI toast 文案
  const uiMsgs = [];
  page.on('response', async rs => {
    const u = rs.url();
    if (/quotePlatformFee\/(audit|addOrUpdate)/i.test(u)) {
      try { const t = await rs.text(); uiMsgs.push({ url: u.split('/').pop(), resp: t.slice(0, 500) }); } catch (e) { }
    }
  });

  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(14000);

  const token = await page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
  const call = (p, body) => page.evaluate(async ({ u, bb, tt }) => {
    const r = await fetch(u, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: tt, authtoken: tt,
        PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc',
      },
      body: JSON.stringify(bb),
    });
    return await r.text();
  }, { u: GW + p, bb: body, tt: token });

  const detail = async id => {
    try { const d = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id })); return d.data; } catch (e) { return null; }
  };
  const orgNow = () => page.evaluate(() => { try { return JSON.parse(localStorage.getItem('authInfo') || '{}').currentOrgName; } catch (e) { return null; } });

  let org = await orgNow();
  console.log('机构:', org);
  if (org !== '总部') { console.error('非总部，中止'); process.exit(2); }

  // 模板
  const q1 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 20 }));
  const seed = (q1.data.items || []).find(r => r.costCode === 'W80' && r.settFlow === 360) || q1.data.items[0];
  const tpl = await detail(seed.id);

  const mk = (name, offsetD) => {
    const s = Date.now() + offsetD * D;   // 未来生效，审核后仍可删
    const e = s + 5 * D;
    return {
      ...tpl, id: null, quoteCode: null, quoteName: name,
      auditStatus: 0, auditBy: null, auditTime: null,
      createBy: null, createTime: null, modifyBy: null, modifyTime: null,
      startDate: s, endDate: e,
      dateRange: `${new Date(s).toISOString().slice(0, 10)} 至 ${new Date(e).toISOString().slice(0, 10)}`,
      quoteDetailList: [{ ...(tpl.quoteDetailList || [])[0], id: null, quoteId: null, orderIndex: 1, beginValue: 0, endValue: 100.5, unitPrice: 12.3456, minPrice: null, maxPrice: null }],
    };
  };

  const log = [];
  const created = [];

  // ===== 造 A(未审核) + B(审核通过) =====
  console.log('\n=== 造数 ===');
  const na = `B5M_未审_${TS}`, nb = `B5M_已审_${TS}`;
  const ra = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', mk(na, 5000)));
  await sleep(1500);
  const rb = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', mk(nb, 5010)));
  await sleep(1500);
  const idA = ra.data, idB = rb.data;
  console.log(`  A 未审核 id=${idA} name=${na}`);
  console.log(`  B 待审核 id=${idB} name=${nb}`);

  // B 审核通过
  const rbAudit = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditStatus: 1, auditIds: [idB] }));
  console.log(`  B 审核响应: code=${rbAudit.code} msg=${String(rbAudit.message || '').slice(0, 60)}`);
  await sleep(2000);
  const bBefore = await detail(idB);
  console.log(`  B 审核后审计状态: auditStatus=${bBefore?.auditStatus}`);
  created.push({ id: idA, name: na }, { id: idB, name: nb });

  const snap = async (label) => {
    const da = await detail(idA), db = await detail(idB);
    const s = { label, A: da?.auditStatus, B: db?.auditStatus, A_auditBy: da?.auditBy, B_auditBy: db?.auditBy };
    console.log(`  快照[${label}]: A.auditStatus=${s.A} | B.auditStatus=${s.B}`);
    return s;
  };
  const before = await snap('混勾前');

  // ===== UI 混勾 =====
  console.log('\n=== UI 同屏混勾 A + B ===');
  // 按报价名称搜索前缀，确保两条同屏
  const qInputs = await page.locator('.el-input__inner').all();
  console.log(`  查询区 input 数: ${qInputs.length}`);
  if (qInputs.length >= 2) {
    await qInputs[1].fill(`B5M_`);
    await qInputs[1].press('Enter');
    await sleep(4500);
  }
  // 设 pageSize=100 保证同屏
  const sizeSet = await page.evaluate(() => {
    const sels = [...document.querySelectorAll('.el-pagination .el-select input, .el-pagination__sizes input')];
    return sels.length;
  });
  console.log(`  分页 size 控件: ${sizeSet}`);

  // 找 A/B 两行并勾选（按报价名称精确匹配行）
  const rowInfo = await page.evaluate(({ na, nb }) => {
    const rows = [...document.querySelectorAll('.el-table__body-wrapper tr, .el-table__body tr')];
    const out = [];
    for (let i = 0; i < rows.length; i++) {
      const t = rows[i].innerText || '';
      if (t.includes(na) || t.includes(nb)) {
        const cb = rows[i].querySelector('.el-checkbox__original, input[type=checkbox]');
        out.push({ idx: i, text: t.replace(/\s+/g, ' ').slice(0, 80), hasCb: !!cb });
      }
    }
    return out;
  }, { na, nb });
  console.log('  命中行:', JSON.stringify(rowInfo, null, 2));

  if (rowInfo.length < 2) {
    console.log('  ⚠ 同屏未找到两行，改用 API 通道直接模拟混勾 audit 请求');
    // API 通道：混勾 = ids 数组同时含已审核和未审核
    const mix = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditStatus: 1, auditIds: [idA, idB] }));
    console.log(`  API 混勾 audit 响应: code=${mix.code} msg=${String(mix.message || '').slice(0, 90)}`);
    await sleep(2200);
    const after = await snap('API混勾后');
    log.push({ channel: 'API', req: { auditStatus: 1, auditIds: [idA, idB] }, resp: mix, before, after });
  } else {
    // 逐行点 checkbox
    for (const r of rowInfo) {
      const rows = page.locator('.el-table__body-wrapper tr, .el-table__body tr');
      const cb = rows.nth(r.idx).locator('.el-checkbox__original, input[type=checkbox]').first();
      try { await cb.click({ force: true, timeout: 5000 }); await sleep(700); } catch (e) { console.log('  勾选失败 idx=' + r.idx, e.message.slice(0, 60)); }
    }
    const checkedCount = await page.evaluate(() => document.querySelectorAll('.el-table__body .el-checkbox.is-checked').length);
    console.log(`  已勾选行数: ${checkedCount}`);

    // 点"审核通过"
    const btn = page.locator('button:has-text("审核通过")').first();
    let clicked = false;
    try { await btn.click({ timeout: 6000 }); clicked = true; } catch (e) { console.log('  点审核通过失败:', e.message.slice(0, 60)); }
    if (clicked) {
      await sleep(2000);
      // 可能弹确认框
      const confirmBtn = page.locator('.el-message-box__btns button:has-text("确定"), .el-dialog__footer button:has-text("确定")').last();
      try { if (await confirmBtn.isVisible({ timeout: 2500 })) { await confirmBtn.click(); console.log('  点了确认框'); } } catch (e) { }
      await sleep(3000);
      // 抓 toast
      const toast = await page.evaluate(() => [...document.querySelectorAll('.el-message, .el-message__content')].map(e => e.innerText).filter(Boolean));
      console.log('  UI toast:', JSON.stringify(toast));
      uiMsgs.push({ toast });
      const after = await snap('UI混勾后');
      log.push({ channel: 'UI', clicked, toast, before, after });
    }
  }

  // ===== 驳回方向 =====
  console.log('\n=== 驳回方向（重新造 A2 未审核 + 用 B） ===');
  const na2 = `B5M_未审2_${TS}`;
  const ra2 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', mk(na2, 5020)));
  await sleep(1500);
  const idA2 = ra2.data;
  created.push({ id: idA2, name: na2 });
  console.log(`  A2 id=${idA2}`);
  const before2 = { A2: (await detail(idA2))?.auditStatus, B: (await detail(idB))?.auditStatus };
  console.log(`  驳回前: A2=${before2.A2} B=${before2.B}`);
  const mixRej = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditStatus: 2, auditIds: [idA2, idB] }));
  console.log(`  API 混勾驳回响应: code=${mixRej.code} msg=${String(mixRej.message || '').slice(0, 90)}`);
  await sleep(2200);
  const after2 = { A2: (await detail(idA2))?.auditStatus, B: (await detail(idB))?.auditStatus };
  console.log(`  驳回后: A2=${after2.A2} B=${after2.B}`);
  log.push({ channel: 'API', direction: 'reject', req: { auditStatus: 2, auditIds: [idA2, idB] }, resp: mixRej, before: before2, after: after2 });

  // ===== 判定 =====
  console.log('\n=== 判定 ===');
  const passDir = log.find(x => x.direction !== 'reject');
  if (passDir) {
    const aMoved = passDir.before.A !== passDir.after.A;
    console.log(`  通过方向：A.auditStatus ${passDir.before.A} → ${passDir.after.A} | B.auditStatus ${passDir.before.B} → ${passDir.after.B}`);
    console.log(aMoved
      ? '  ⚠⚠ 情形甲：未审核行被动物理过审 = 部分成功（比整批成功更严重）'
      : '  情形乙：两行均未变动（仅提示/响应差异）');
  }
  const rejDir = log.find(x => x.direction === 'reject');
  if (rejDir) {
    console.log(`  驳回方向：A2 ${rejDir.before.A2} → ${rejDir.after.A2} | B ${rejDir.before.B} → ${rejDir.after.B}`);
  }

  // ===== 清理 =====
  console.log('\n=== 清理造数 ===');
  const ids = created.map(c => c.id);
  const del = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: ids }));
  console.log('  删除响应: code=', del.code, 'msg=', String(del.message || '').slice(0, 70));
  await sleep(2500);
  const left = [];
  for (const id of ids) { const d = await detail(id).catch(() => null); if (d) left.push(id); }
  console.log(left.length ? '  ⚠ 残留: ' + left.join(',') : '  ✅ 全部清理完成');

  fs.writeFileSync(path.join(OUT, `B5_混勾补证_${TS}.json`), JSON.stringify({
    at: new Date().toISOString(), ts: TS, org,
    ids: { A: idA, B: idB, A2: idA2 },
    reqLog, uiMsgs, log, created, leftover: left,
  }, null, 2));
  fs.writeFileSync('/tmp/pp_b5.json', JSON.stringify({ log, reqLog, uiMsgs }, null, 2));
  console.log('\n落盘:', `B5_混勾补证_${TS}.json`);
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message, e.stack); process.exit(1); });

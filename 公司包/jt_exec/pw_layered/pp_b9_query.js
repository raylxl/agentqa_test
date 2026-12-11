/**
 * B9 探针：新增/过审后行查询不可见 —— 分清「查询缺陷」与「执行器竞态」
 *
 * 原判定：跨 R6/R7 四轮复现「fill+查询后 tbody 行不渲染」，四次全归因执行器竞态，零现象取证。
 *
 * 判据设计（三步走，能证伪自己）：
 *   S1 新增一条唯一命名记录 → 记 id/quoteCode
 *   S2 主查：用列表接口 getPageList 精确查 quoteName=<唯一名>
 *        - total=0                 → **真查询缺陷**（新增可写但查不到）
 *        - total=1 且 items 有该行 → 接口正常，转 S3 看 UI 渲染
 *   S3 UI 查：在查询区输入唯一名点查询，抓 list 请求体 + 响应 total + DOM 行文本
 *        - 请求体正确 & 响应 total=1 & DOM 无该行 → **UI 渲染缺陷**
 *        - 请求体正确 & 响应 total=0            → **UI 传参缺陷 / 后端条件不一致**
 *        - 请求体不含该名                        → 执行器填参失败（我方问题）
 *   S4 重置后再查（排除查询区残留）
 *   S5 过审后再走一次 S2/S3（验证"过审后"这个特定场景）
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

  // 抓 list 请求/响应
  const net = [];
  page.on('request', rq => {
    if (/quotePlatformFee\/getPageList/i.test(rq.url())) {
      net.push({ dir: 'req', body: (rq.postData() || '').slice(0, 800), t: Date.now() });
    }
  });
  page.on('response', async rs => {
    if (/quotePlatformFee\/getPageList/i.test(rs.url())) {
      try {
        const j = JSON.parse(await rs.text());
        net.push({ dir: 'resp', total: j?.data?.total, count: (j?.data?.items || []).length, t: Date.now() });
      } catch (e) { }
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

  const detail = async id => { try { const d = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id })); return d.data; } catch (e) { return null; } };
  const org = await page.evaluate(() => { try { return JSON.parse(localStorage.getItem('authInfo') || '{}').currentOrgName; } catch (e) { return null; } });
  console.log('机构:', org);
  if (org !== '总部') { console.error('非总部，中止'); process.exit(2); }

  const q1 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 20 }));
  const seed = (q1.data.items || []).find(r => r.costCode === 'W80' && r.settFlow === 360) || q1.data.items[0];
  const tpl = await detail(seed.id);

  const result = { at: new Date().toISOString(), ts: TS, org, steps: {} };

  // ===== S1 造一条唯一命名记录 =====
  const uName = `B9Q_${TS}`;
  const s = Date.now() + 6000 * D, e = s + 5 * D;
  const rAdd = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', {
    ...tpl, id: null, quoteCode: null, quoteName: uName,
    auditStatus: 0, auditBy: null, auditTime: null,
    createBy: null, createTime: null, modifyBy: null, modifyTime: null,
    startDate: s, endDate: e,
    dateRange: `${new Date(s).toISOString().slice(0, 10)} 至 ${new Date(e).toISOString().slice(0, 10)}`,
    quoteDetailList: [{ ...(tpl.quoteDetailList || [])[0], id: null, quoteId: null, orderIndex: 1, beginValue: 0, endValue: 100.5, unitPrice: 12.3456, minPrice: null, maxPrice: null }],
  }));
  await sleep(2000);
  const newId = rAdd.data;
  const dNew = await detail(newId);
  const uCode = dNew?.quoteCode;
  console.log(`\n=== S1 造数 ===`);
  console.log(`  id=${newId} code=${uCode} name=${uName}`);
  result.steps.S1 = { id: newId, code: uCode, name: uName, respCode: rAdd.code };

  // ===== S2 接口侧精确查（按名称）=====
  console.log('\n=== S2 接口 getPageList 按 quoteName 精确查 ===');
  const s2 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 50, quoteName: uName }));
  const s2items = s2?.data?.items || [];
  const s2found = s2items.some(x => x.id === newId);
  console.log(`  total=${s2?.data?.total} 返回${s2items.length}条 命中本行=${s2found}`);
  result.steps.S2 = { req: { quoteName: uName }, total: s2?.data?.total, count: s2items.length, found: s2found };

  // 再按编码查
  const s2b = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 50, quoteCode: uCode }));
  const s2bfound = (s2b?.data?.items || []).some(x => x.id === newId);
  console.log(`  按编码查: total=${s2b?.data?.total} 命中=${s2bfound}`);
  result.steps.S2b = { req: { quoteCode: uCode }, total: s2b?.data?.total, found: s2bfound };

  // ===== S3 UI 侧查询 =====
  console.log('\n=== S3 UI 查询区输入名称并查询 ===');
  net.length = 0;
  const inputs = page.locator('.el-input__inner');
  const n = await inputs.count();
  console.log(`  查询区 input 数=${n}`);
  // 先重置，避免残留
  try {
    const reset = page.locator('button:has-text("重置")').first();
    if (await reset.isVisible({ timeout: 2500 })) { await reset.click(); await sleep(2200); console.log('  已点重置'); }
  } catch (e) { }

  // nth(1) = 报价名称（历史探测结论）
  let fillOk = false;
  if (n >= 2) {
    try { await inputs.nth(1).fill(uName); fillOk = true; await sleep(600); } catch (e) { console.log('  填入失败:', e.message.slice(0, 60)); }
  }
  console.log(`  填入成功=${fillOk}`);
  const qbtn = page.locator('button:has-text("查询")').first();
  try { await qbtn.click({ timeout: 6000 }); } catch (e) { console.log('  点查询失败:', e.message.slice(0, 60)); }
  await sleep(4500);

  const s3net = net.filter(x => x.dir === 'req').map(x => x.body);
  const s3resp = net.filter(x => x.dir === 'resp');
  const domText = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.el-table__body-wrapper tr, .el-table__body tr')];
    return rows.slice(0, 5).map(r => (r.innerText || '').replace(/\s+/g, ' ').slice(0, 100));
  });
  const domHasRow = domText.some(t => t.includes(uName));
  console.log(`  发出 ${s3net.length} 个 list 请求`);
  s3net.forEach((bd, i) => console.log(`   req[${i}]: ${bd.slice(0, 260)}`));
  console.log(`  响应: ${JSON.stringify(s3resp)}`);
  console.log(`  DOM 前5行: ${JSON.stringify(domText, null, 1)}`);
  console.log(`  DOM 含目标行=${domHasRow}`);
  result.steps.S3 = { fillOk, reqBodies: s3net, resps: s3resp, domTop5: domText, domHasRow };

  // ===== S4 过审后再查 =====
  console.log('\n=== S4 审核通过后再查（验证"过审后"场景）===');
  const au = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditStatus: 1, auditIds: [newId] }));
  await sleep(2200);
  const dAfter = await detail(newId);
  console.log(`  审核响应 code=${au.code} → auditStatus=${dAfter?.auditStatus}`);
  const s4 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 50, quoteName: uName }));
  const s4found = (s4?.data?.items || []).some(x => x.id === newId);
  console.log(`  过审后接口查: total=${s4?.data?.total} 命中=${s4found}`);
  result.steps.S4 = { auditResp: au.code, auditStatus: dAfter?.auditStatus, total: s4?.data?.total, found: s4found };

  // ===== S5 结论 =====
  console.log('\n=== S5 判定 ===');
  let verdict;
  if (result.steps.S2.found && result.steps.S3.domHasRow) {
    verdict = '无缺陷：接口与 UI 均能查到新增行';
  } else if (result.steps.S2.found && !result.steps.S3.domHasRow) {
    if (s3net.length === 0) verdict = '执行器问题：UI 未发出查询请求';
    else if (s3net.some(bd => bd.includes(uName))) verdict = '⚠ UI 渲染缺陷：请求参数正确、接口有数据但 DOM 未渲染';
    else verdict = '执行器问题：UI 请求体未带查询条件';
  } else if (!result.steps.S2.found && result.steps.S2.total === 0) {
    verdict = '⚠⚠ 真查询缺陷：新增成功但接口按名称查不到（total=0）';
  } else {
    verdict = `需人工判读：S2.found=${result.steps.S2.found} total=${result.steps.S2.total}`;
  }
  console.log('  →', verdict);
  result.verdict = verdict;

  // ===== 清理 =====
  console.log('\n=== 清理 ===');
  const del = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: [newId] }));
  await sleep(2200);
  const left = await detail(newId).catch(() => null);
  console.log(`  删除 code=${del.code} msg=${String(del.message || '').slice(0, 50)} → ${left ? '⚠ 仍存在' : '✅ 已清理'}`);
  result.cleanup = { code: del.code, deleted: !left };

  fs.writeFileSync(path.join(OUT, `B9_查询探针_${TS}.json`), JSON.stringify(result, null, 2));
  fs.writeFileSync('/tmp/pp_b9.json', JSON.stringify(result, null, 2));
  console.log('\n落盘:', `B9_查询探针_${TS}.json`);
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message, e.stack); process.exit(1); });

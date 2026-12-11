/**
 * D1 工具层排除探针（DF-01 / DF-02 提单前置）
 *
 * 目的：证明 pp_stock_full3.js 得到的 398 条与 67 条非法组合，
 *       不是「跨租户混淆 / 跨业务类型混淆 / 分页重复计数 / 字段错配」造成的假象。
 *
 * 检查项：
 *   1. 抓取完整性 scanned == total
 *   2. 唯一性 quoteCode 去重数 == scanned（排除翻页重复/粘连）
 *   3. 租户维度 全量记录出现的 tenant* 字段取值集合（应唯一=当前租户）
 *   4. 业务类型 businessType 取值集合
 *   5. 字段自洽性 costCode↔costName、settFlow↔settFlowName 是否一一对应
 *      （若不一一对应，则「非法组合」判断口径本身有误 → 销案）
 *   6. 非法组合按 quoteCode 前缀/时间分布（排除集中在某次导入批次）
 */
const { chromium } = require('playwright');
const fs = require('fs');
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const LEGAL = new Set(['流量管理费|370', '业务管理费|360']);
const R = { at: new Date().toISOString() };

const uniq = a => Array.from(new Set(a));

(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335', { timeout: 15000 });
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();

  let pending = null;
  const allRecs = [];
  page.on('response', async r => {
    if (!/quotePlatformFee\/getPageList/.test(r.url())) return;
    try {
      const j = await r.json();
      const d = j?.data || {};
      const recs = d.records || d.list || d.items || d.rows || [];
      pending = { recs, total: d.total ?? d.totalCount ?? null, keys: Object.keys(d) };
    } catch (_) {}
  });

  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 45000 });
  let fr = null;
  for (let i = 0; i < 40; i++) {
    await sleep(1000);
    for (const f of page.frames()) {
      try { if (/platformPrice/i.test(f.url()) && await f.locator('.el-table').count() > 0) { fr = f; break; } } catch (_) {}
    }
    if (fr) break;
  }
  if (!fr) { console.error('FRAME_NOT_FOUND'); process.exit(2); }
  await sleep(5000);

  // 切 100 条/页
  try {
    const szSel = fr.locator('.el-pagination .el-select').first();
    await szSel.click({ timeout: 8000 });
    await sleep(1200);
    const opt100 = fr.locator('.el-select-dropdown:visible .el-select-dropdown__item').filter({ hasText: /100\s*条/ }).first();
    if (await opt100.count()) {
      pending = null;
      await opt100.click({ timeout: 8000 });
      for (let i = 0; i < 30 && !pending; i++) await sleep(500);
    }
  } catch (e) { console.log('切页大小失败:', e.message.slice(0, 80)); }

  if (pending) allRecs.push(...pending.recs);
  const total = pending?.total ?? null;

  let guard = 0;
  while (allRecs.length < (total || 0) && guard < 20) {
    guard++;
    const nextBtn = fr.locator('.el-pagination button.btn-next, .el-pagination .btn-next').first();
    const disabled = await nextBtn.getAttribute('disabled').catch(() => null);
    if (disabled !== null) break;
    pending = null;
    await nextBtn.click({ timeout: 10000 }).catch(() => {});
    for (let i = 0; i < 30 && !pending; i++) await sleep(500);
    if (!pending || !pending.recs.length) break;
    allRecs.push(...pending.recs);
  }

  // ---------- 1. 完整性 ----------
  R.total = total;
  R.scanned = allRecs.length;
  R.complete = (total === allRecs.length);

  // ---------- 2. 唯一性 ----------
  const codes = allRecs.map(r => r.quoteCode || r.code || null);
  R.codesPresent = codes.filter(Boolean).length;
  R.uniqueCodes = uniq(codes.filter(Boolean)).length;
  R.dupCodes = R.codesPresent - R.uniqueCodes;
  // 重复的具体条目
  const cnt = {};
  codes.filter(Boolean).forEach(c => cnt[c] = (cnt[c] || 0) + 1);
  R.dupList = Object.entries(cnt).filter(([, v]) => v > 1).slice(0, 20);

  // ---------- 3/4. 租户 & 业务类型维度 ----------
  const fieldCandidates = ['tenantId', 'tenantCode', 'tenantName', 'tenant', 'orgCode', 'orgName',
    'businessType', 'businessTypeName', 'bizType', 'productType', 'companyId', 'companyCode'];
  R.dims = {};
  for (const f of fieldCandidates) {
    const vals = allRecs.map(r => r[f]).filter(v => v !== undefined && v !== null && v !== '');
    if (vals.length) R.dims[f] = { present: vals.length, distinct: uniq(vals).length, sample: uniq(vals).slice(0, 8) };
  }
  // 全字段清单（首次记录的 keys，用于后续核对有无遗漏维度字段）
  R.recordKeys = allRecs.length ? Object.keys(allRecs[0]) : [];

  // ---------- 5. 字段自洽性 ----------
  const feeMap = {};   // costCode -> Set(costName)
  const flowMap = {};  // settFlow -> Set(settFlowName)
  for (const r of allRecs) {
    const cc = String(r.costCode ?? '∅'), cn = String(r.costName ?? '∅');
    const sf = String(r.settFlow ?? '∅'), sn = String(r.settFlowName ?? '∅');
    (feeMap[cc] = feeMap[cc] || new Set()).add(cn);
    (flowMap[sf] = flowMap[sf] || new Set()).add(sn);
  }
  R.feeCodeToName = Object.fromEntries(Object.entries(feeMap).map(([k, v]) => [k, Array.from(v)]));
  R.flowCodeToName = Object.fromEntries(Object.entries(flowMap).map(([k, v]) => [k, Array.from(v)]));
  R.feeConsistent = Object.values(R.feeCodeToName).every(v => v.length === 1);
  R.flowConsistent = Object.values(R.flowCodeToName).every(v => v.length === 1);

  // ---------- 6. 非法组合明细 ----------
  const pairs = {}, illegal = [];
  for (const r of allRecs) {
    const k = `${r.costName} + ${r.settFlowName}(${r.settFlow})`;
    pairs[k] = (pairs[k] || 0) + 1;
    if (!LEGAL.has(`${r.costName}|${r.settFlow}`)) {
      illegal.push({
        code: r.quoteCode, name: r.quoteName, fee: r.costName, feeCode: r.costCode,
        flow: r.settFlow, flowName: r.settFlowName,
        createTime: r.createTime || r.gmtCreate || r.createDate || null,
        creator: r.creator || r.createBy || r.createUserName || null,
        tenantId: r.tenantId, businessType: r.businessType
      });
    }
  }
  R.pairs = pairs;
  R.illegalCount = illegal.length;
  R.illegalRate = allRecs.length ? +(illegal.length / allRecs.length * 100).toFixed(1) : null;
  R.illegal = illegal;
  // 非法集合内部是否也混多租户
  R.illegalTenants = uniq(illegal.map(x => x.tenantId).filter(v => v !== undefined && v !== null));
  R.illegalBizTypes = uniq(illegal.map(x => x.businessType).filter(v => v !== undefined && v !== null));
  // 非法条目创建人分布（判断是否同一批次导入）
  R.illegalCreators = uniq(illegal.map(x => x.creator).filter(Boolean));

  // ---------- 输出 ----------
  console.log('=== D1 工具层排除 ===');
  console.log(`完整性: total=${R.total} scanned=${R.scanned} → ${R.complete ? 'OK 全量' : '!! 不全'}`);
  console.log(`唯一性: 有编码 ${R.codesPresent} 条, 唯一 ${R.uniqueCodes} 条, 重复 ${R.dupCodes} 条`);
  if (R.dupList.length) console.log(`  重复明细: ${JSON.stringify(R.dupList)}`);
  console.log(`\n--- 维度字段 ---`);
  if (!Object.keys(R.dims).length) console.log('  !! 记录中无 tenant/businessType 类字段');
  Object.entries(R.dims).forEach(([k, v]) => console.log(`  ${k}: 出现 ${v.present} 次, 去重 ${v.distinct} 个 → ${JSON.stringify(v.sample)}`));
  console.log(`\n--- 字段自洽性 ---`);
  console.log(`  costCode→costName: ${JSON.stringify(R.feeCodeToName)}  ${R.feeConsistent ? 'OK 一一对应' : '!! 一对多，配对口径有误'}`);
  console.log(`  settFlow→settFlowName: ${JSON.stringify(R.flowCodeToName)}  ${R.flowConsistent ? 'OK 一一对应' : '!! 一对多，配对口径有误'}`);
  console.log(`\n--- 配对分布 ---`);
  Object.entries(pairs).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => console.log(`  ${k}: ${v}`));
  console.log(`\n--- 非法组合 ---`);
  console.log(`  ${R.illegalCount} 条 / ${R.scanned} 条 = ${R.illegalRate}%`);
  console.log(`  非法集合租户: ${JSON.stringify(R.illegalTenants)}`);
  console.log(`  非法集合业务类型: ${JSON.stringify(R.illegalBizTypes)}`);
  console.log(`  非法集合创建人: ${JSON.stringify(R.illegalCreators)}`);
  illegal.slice(0, 15).forEach(x => console.log(`    ${x.code} | ${x.fee}(${x.feeCode}) + ${x.flowName}(${x.flow}) | ${x.createTime || '-'}`));
  console.log(`\n--- 记录字段清单 ---`);
  console.log('  ' + R.recordKeys.join(', '));

  fs.writeFileSync('/tmp/pp_d1_tenant.json', JSON.stringify(R, null, 2));
  console.log('\n已写 /tmp/pp_d1_tenant.json');
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

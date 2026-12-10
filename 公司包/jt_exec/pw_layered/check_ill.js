const { chromium } = require('playwright');
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const LEGAL = new Set(['流量管理费|370', '业务管理费|360']);
(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335', { timeout: 15000 });
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  let pending = null; const all = [];
  page.on('response', async r => {
    if (!/quotePlatformFee\/getPageList/.test(r.url())) return;
    try { const j = await r.json(); const d = j?.data || {}; pending = { recs: d.records || d.items || [], total: d.total }; } catch (_) {}
  });
  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 45000 });
  let fr = null;
  for (let i = 0; i < 40; i++) { await sleep(1000); for (const f of page.frames()) { try { if (/platformPrice/i.test(f.url()) && await f.locator('.el-table').count() > 0) { fr = f; break; } } catch (_) {} } if (fr) break; }
  await sleep(5000);
  // 切 100/页
  try { await fr.locator('.el-pagination .el-select').first().click({ timeout: 8000 }); await sleep(1200);
    const o = fr.locator('.el-select-dropdown:visible .el-select-dropdown__item').filter({ hasText: /100\s*条/ }).first();
    if (await o.count()) { pending = null; await o.click(); for (let i=0;i<30&&!pending;i++) await sleep(500); } } catch (_) {}
  if (pending) all.push(...pending.recs);
  const total = pending?.total ?? 0;
  let g = 0;
  while (all.length < total && g < 20) { g++;
    const nb = fr.locator('.el-pagination .btn-next').first();
    if (await nb.getAttribute('disabled') !== null) break;
    pending = null; await nb.click().catch(()=>{});
    for (let i=0;i<30&&!pending;i++) await sleep(500);
    if (!pending || !pending.recs.length) break;
    all.push(...pending.recs);
  }
  const ill = all.filter(r => !LEGAL.has(`${r.costName}|${r.settFlow}`));
  console.log(`总 ${all.length} 条，非法 ${ill.length} 条`);
  console.log('\n=== 非法记录创建信息（判定来源通道）===');
  const byCreator = {};
  ill.forEach(r => {
    const k = `${r.createBy || '?'} | ${new Date(r.createTime||0).toISOString().slice(0,16)}`;
    byCreator[k] = (byCreator[k]||0)+1;
  });
  Object.entries(byCreator).sort().forEach(([k,v]) => console.log(`  ${k}: ${v} 条`));
  console.log('\n=== 全部非法记录明细（前 20）===');
  ill.slice(0,20).forEach(r => console.log(`  ${r.quoteCode} | ${r.quoteName} | ${r.costName}+${r.settFlowName}(${r.settFlow}) | 创建人=${r.createBy} 创建时间=${new Date(r.createTime||0).toISOString().slice(0,16)} | 审核状态=${r.auditStatus}`));
  console.log('\n=== 时间跨度 ===');
  const times = ill.map(r=>r.createTime).filter(Boolean).sort();
  console.log(`  最早 ${new Date(times[0]).toISOString()}  最晚 ${new Date(times[times.length-1]).toISOString()}`);
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

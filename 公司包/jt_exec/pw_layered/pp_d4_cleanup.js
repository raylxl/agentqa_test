/**
 * 清理本轮 D4c/D4d 造的验证数据（PTF092569~PTF092575）
 * 只删本轮明确造出的 7 条，白名单严格限定，删后复核
 */
const { chromium } = require('playwright');
const fs = require('fs');
const { execSync } = require('child_process');
const path = require('path');
const GW = 'http://gateway-ll.test.ztoeco.com';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 本轮造的 7 条（D4c: 569-572, D4d: 573-575）
const TARGET_CODES = ['PTF092569', 'PTF092570', 'PTF092571', 'PTF092572', 'PTF092573', 'PTF092574', 'PTF092575'];

async function call(page, p, body, token) {
  return page.evaluate(async ({ u, b, t }) => {
    const r = await fetch(u, { method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: t, authtoken: t, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' },
      body: JSON.stringify(b) });
    return await r.text();
  }, { u: GW + p, b: body, t: token });
}
const getToken = page => page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
async function orgNow(page, token) {
  try { const j = JSON.parse(await call(page, '/uas/user/queryDetailInfo', { containsOrg: true }, token)); return j.data && j.data.currentOrgName; } catch (e) { return null; }
}

(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335', { timeout: 15000 });
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await sleep(12000);
  const token = await getToken(page);
  let org = await orgNow(page, token);
  console.log('机构态:', org);
  if (org !== '总部') {
    console.log('切回总部…');
    execSync(`node "${path.join(__dirname, 'pj_org_9335.js')}" switch 总部`, { encoding: 'utf8', timeout: 120000 });
    await sleep(7000);
    org = await orgNow(page, token);
    console.log('切后机构态:', org);
  }
  if (org !== '总部') { console.error('机构非总部，中止清理'); process.exit(2); }

  // 逐个查 id（白名单校验：必须 quoteName 以 D4c/D4d 开头）
  const toDelete = [];
  for (const code of TARGET_CODES) {
    const q = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 10, quoteCode: code }, token));
    const rows = (q.data && (q.data.items || q.data.list || q.data.records || [])) || [];
    const hit = rows.find(r => r.quoteCode === code);
    if (!hit) { console.log(`  ${code} 未找到（可能已删）`); continue; }
    const safe = /^D4[cd]/.test(String(hit.quoteName || ''));
    console.log(`  ${code} id=${hit.id} name=${hit.quoteName} 安全校验=${safe ? 'OK' : '!! 名称不符，跳过'}`);
    if (safe) toDelete.push(hit.id);
    await sleep(300);
  }

  if (!toDelete.length) { console.log('\n无可删项'); process.exit(0); }
  console.log(`\n待删 ${toDelete.length} 条: ${JSON.stringify(toDelete)}`);
  const del = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: toDelete }, token));
  console.log('删除响应:', JSON.stringify(del).slice(0, 300));
  await sleep(3000);

  // 复核
  console.log('\n=== 删后复核 ===');
  let remain = 0;
  for (const code of TARGET_CODES) {
    const q = JSON.parse(await call(page, '/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 10, quoteCode: code }, token));
    const rows = (q.data && (q.data.items || q.data.list || q.data.records || [])) || [];
    const hit = rows.find(r => r.quoteCode === code);
    console.log(`  ${code}: ${hit ? '仍存在 !!' : '已删 ✅'}`);
    if (hit) remain++;
  }
  console.log(`\n残留 ${remain} 条 ${remain === 0 ? '— 清理完成' : '— 需人工处理'}`);
  process.exit(remain === 0 ? 0 : 1);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

/**
 * 验证反审核通道：对「已审核+已生效」的记录先 audit(2) 再删
 * 用真实受限记录的小样本（5 条）测试，成功再批量
 */
const { chromium } = require('playwright');
const fs = require('fs');
const PORT = process.env.CDP_PORT || '9334';
const GW = 'http://gateway-ll.test.ztoeco.com';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`, { timeout: 20000 });
  const page = await (await b.contexts()[0]).newPage();
  page.setDefaultTimeout(60000);
  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(14000);
  const token = await page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
  const call = (p, body) => page.evaluate(async ({ u, bb, tt }) => {
    const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: tt, authtoken: tt, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify(bb) });
    return await r.text();
  }, { u: GW + p, bb: body, tt: token });
  const detail = async id => { try { const d = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id })); return d.data; } catch (e) { return null; } };

  // 取 5 条受限记录（从 v2 结果拿）
  const r = JSON.parse(fs.readFileSync('/tmp/pp_cleanup_v2.json', 'utf8'));
  const sample = r.blocked.slice(0, 5);
  console.log('样本:', sample.map(x => `${x.id}/${x.quoteCode}`).join(', '));

  const log = [];
  for (const s of sample) {
    const before = await detail(s.id);
    if (!before) { console.log(`  ${s.quoteCode} 已不存在`); continue; }
    // 1) 审核不通过
    const a2 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditIds: [s.id], auditStatus: 2 }));
    await sleep(1500);
    const afterA2 = await detail(s.id);
    const a2ok = a2.code === '200' || a2.code === 200 || a2.success === true;
    console.log(`  ${s.quoteCode}: audit(2) → code=${a2.code} msg=${String(a2.message || '').slice(0, 50)} | auditStatus ${before.auditStatus}→${afterA2 ? afterA2.auditStatus : 'gone'}`);
    if (!afterA2) { log.push({ id: s.id, code: s.quoteCode, step: 'audit2', result: 'gone' }); continue; }

    // 2) 尝试删除
    const del = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: [s.id] }));
    await sleep(1500);
    const afterDel = await detail(s.id).catch(() => null);
    const delOk = (del.code === '200' || del.code === 200 || del.success === true) && !afterDel;
    console.log(`      删 → code=${del.code} msg=${String(del.message || '').slice(0, 40)} | ${afterDel ? '仍存在' : '已删 ✅'}`);
    log.push({ id: s.id, code: s.quoteCode, auditStatusBefore: before.auditStatus, auditStatusAfter: afterA2.auditStatus, deleted: delOk, delMsg: del.message || '' });
    await sleep(1000);
  }

  const okCount = log.filter(x => x.deleted).length;
  console.log(`\n=== 结果：${okCount}/${log.length} 条通过「先 audit(2) 再删」清掉 ===`);
  fs.writeFileSync('/tmp/pp_a2_batch.json', JSON.stringify(log, null, 2));
  process.exit(okCount === log.length ? 0 : 1);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

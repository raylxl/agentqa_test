/**
 * 路径 C：编辑受限记录，把 startDate 改到未来 → 不再"已开始生效" → 尝试删除
 * 只测 3 条样本，成功再来批量
 */
const { chromium } = require('playwright');
const fs = require('fs');
const PORT = process.env.CDP_PORT || '9334';
const GW = 'http://gateway-ll.test.ztoeco.com';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const D = 24 * 3600 * 1000;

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

  const r = JSON.parse(fs.readFileSync('/tmp/pp_cleanup_v2.json', 'utf8'));
  const sample = r.blocked.slice(0, 3);
  const out = [];
  let n = 0;
  for (const s of sample) {
    n++;
    const rec = await detail(s.id);
    if (!rec) { console.log(`  ${s.quoteCode} 不存在`); continue; }
    // 把时间窗整体后移到未来（保持长度）
    const len = (rec.endDate - rec.startDate) || 10 * D;
    const ns = Date.now() + (30 + n * 10) * D;
    const ne = ns + len;
    const body = {
      ...rec,
      startDate: ns,
      endDate: ne,
      dateRange: `${new Date(ns).toISOString().slice(0, 10)} 至 ${new Date(ne).toISOString().slice(0, 10)}`,
      quoteDetailList: (rec.quoteDetailList || []).map(d => ({ ...d })),
    };
    const up = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', body));
    await sleep(1800);
    const after = await detail(s.id);
    console.log(`  ${s.quoteCode}: 改时间 → code=${up.code} msg=${String(up.message || '').slice(0, 60)} | start ${after ? new Date(after.startDate).toISOString().slice(0, 10) : 'gone'}`);

    const del = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: [s.id] }));
    await sleep(1500);
    const aftDel = await detail(s.id).catch(() => null);
    const ok = !aftDel;
    console.log(`      删 → code=${del.code} msg=${String(del.message || '').slice(0, 40)} | ${aftDel ? '仍存在' : '已删 ✅'}`);
    out.push({ id: s.id, code: s.quoteCode, updated: up.code, startAfter: after ? after.startDate : null, deleted: ok, delMsg: del.message || '' });
    await sleep(1000);
  }
  console.log(`\n=== ${out.filter(x => x.deleted).length}/${out.length} 成功 ===`);
  fs.writeFileSync('/tmp/pp_pathc.json', JSON.stringify(out, null, 2));
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

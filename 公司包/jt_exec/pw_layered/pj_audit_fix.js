/**
 * pj_audit_fix.js — 收尾修正：①清重复造数（B9A 系列跑了两次）②对需要"生效中"的报价过审（baseQuoteAuditPass）
 * 只处理 PJTEST 前缀（AI 造数自有数据，不碰真实数据）
 */
const { chromium } = require('playwright');
const GW = 'http://gateway-ll.test.ztoeco.com';

async function api(f, path, body) {
  return f.evaluate(async ({ u, b }) => {
    const token = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    const r = await fetch(u, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' },
      body: JSON.stringify(b)
    });
    const t = await r.text();
    return { status: r.status, text: t.slice(0, 1500) };
  }, { u: GW + path, b: body });
}

(async () => {
  const b = await chromium.connectOverCDP('http://127.0.0.1:9334', { timeout: 6000 });
  const p = await b.contexts()[0].newPage();
  await p.goto('http://jt-ll.test.ztoeco.com/app/#/phecda/quote/basePrice1', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  let f = null;
  for (let w = 0; w < 15; w++) {
    await new Promise(r => setTimeout(r, 2000));
    for (const fr of p.frames()) { if (fr.url().includes('basePrice1')) { f = fr; break; } }
    if (f) break;
  }
  // 全量 PJTEST 列表（拿 id+名称+audit 状态）
  const full = await f.evaluate(async () => {
    const token = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    const r = await fetch('http://gateway-ll.test.ztoeco.com/phecda/api/quote/getBaseQuoteList', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' },
      body: JSON.stringify({ quoteName: 'PJTEST', pageNo: 1, pageSize: 50 })
    });
    return await r.text();
  }).catch(() => '{}');
  let j = null;
  try { j = JSON.parse(full); } catch (e) {}
  const items = (j && j.result && j.result.items) || [];
  console.log('PJTEST total:', j && j.result ? j.result.total : '?');
  // ① 去重：同名只留第一条，其余 deleteBaseQuoteById
  const seen = new Set();
  const delIds = [];
  const keep = [];
  for (const it of items) {
    if (seen.has(it.quoteName)) delIds.push(it.id);
    else { seen.add(it.quoteName); keep.push(it); }
  }
  console.log('重复待删:', delIds.length, '条');
  for (const id of delIds) {
    const r = await api(f, '/phecda/api/quote/deleteBaseQuoteById', { quoteIds: [id] });
    let ok = false;
    try { ok = JSON.parse(r.text).status === true; } catch (e) {}
    console.log('  删', id, ok ? 'OK' : r.text.slice(0, 60));
  }
  // ② 过审：目标名单（E2A 否-生效中 / B9A 甲 是-生效中）
  const auditTargets = keep.filter(it => /E2A-否-生效中|B9A-甲-是-生效中/.test(it.quoteName));
  for (const it of auditTargets) {
    const r = await api(f, '/phecda/api/quote/baseQuoteAuditPass', { quoteIds: [it.id], id: it.id, quoteId: it.id });
    let ok = false;
    try { ok = JSON.parse(r.text).status === true; } catch (e) {}
    console.log('过审', it.quoteName, it.id, ok ? 'OK' : r.text.slice(0, 80));
    await new Promise(r2 => setTimeout(r2, 1200));
  }
  // 终验
  const chk = await f.evaluate(async () => {
    const token = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    const r = await fetch('http://gateway-ll.test.ztoeco.com/phecda/api/quote/getBaseQuoteList', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' },
      body: JSON.stringify({ quoteName: 'PJTEST', pageNo: 1, pageSize: 50 })
    });
    return await r.text();
  }).catch(() => '{}');
  let cj = null;
  try { cj = JSON.parse(chk); } catch (e) {}
  const finalItems = (cj && cj.result && cj.result.items) || [];
  console.log('=== 终态（total=' + (cj && cj.result ? cj.result.total : '?') + '）===');
  for (const it of finalItems) {
    const small = it.isSingleSmallReceipt === null || it.isSingleSmallReceipt === undefined ? '空' : (it.isSingleSmallReceipt === 1 ? '是' : '否');
    const audit = it.auditStatus === 1 ? '生效中' : (it.auditStatus === 0 ? '待审核' : '状态' + it.auditStatus);
    console.log([it.quoteName, '小票=' + small, audit, it.rangeDate].join(' | '));
  }
  await p.close();
  await b.close();
  process.exit(0);
})().catch(e => { console.log('ERR', e.message.slice(0, 80)); process.exit(1); });

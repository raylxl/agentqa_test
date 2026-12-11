/**
 * 对照实验：新建 → 审核通过 → 尝试删除
 * 目的：证明「已审核通过不可删」是系统硬约束，而非脚本/参数问题
 * 纪律：D2 对照组——同一批数据，只改审核状态一个变量
 */
const { chromium } = require('playwright');
const fs = require('fs');
const PORT = process.env.CDP_PORT || '9334';
const GW = 'http://gateway-ll.test.ztoeco.com';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TS = Date.now().toString().slice(-6);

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

  // 取一条已存在的记录做模板（复制关键字段）
  const q = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 1 }));
  const tpl = q.data.items[0];
  const detail = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id: tpl.id })).data;

  const mk = (name, start, end) => ({
    ...detail,
    id: null,
    quoteCode: null,
    quoteName: name,
    auditStatus: 0,
    auditBy: null,
    auditTime: null,
    // 关键：判重键 6 维之一=时间区间，必须与模板错开，否则撞 DEF001
    startDate: start,
    endDate: end,
    dateRange: `${new Date(start).toISOString().slice(0, 10)} 至 ${new Date(end).toISOString().slice(0, 10)}`,
    createBy: null, createTime: null, modifyBy: null, modifyTime: null,
    quoteDetailList: (detail.quoteDetailList || []).map(d => ({ ...d, id: null, quoteId: null })),
  });
  const D = 24 * 3600 * 1000;
  const baseStart = Date.now() + 3000 * D; // 远未来，避免与现有数据撞时间窗

  const results = [];
  // 造两条：A 保持待审核，B 审核通过
  const made = [];
  let idx = 0;
  for (const tag of ['A', 'B']) {
    const name = `ZZCTRL_${tag}_${TS}`;
    const s = baseStart + idx * 40 * D;
    const e = s + 10 * D;
    idx++;
    const r = await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', mk(name, s, e));
    console.log(`新增 ${name} → ${r.slice(0, 180)}`);
    await sleep(1500);
    const qq = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 10, quoteName: name }));
    const hit = (qq.data.items || []).find(x => x.quoteName === name);
    console.log(`  查到: ${hit ? `id=${hit.id} code=${hit.quoteCode} auditStatus=${hit.auditStatus}` : '未找到'}`);
    if (hit) made.push({ tag, ...hit });
    await sleep(800);
  }

  if (made.length < 2) { console.error('造数不足，中止'); process.exit(2); }

  // B 审核通过
  const bRec = made.find(x => x.tag === 'B');
  const ar = await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditIds: [bRec.id], auditStatus: 1 });
  console.log(`\nB 审核通过 → ${ar.slice(0, 200)}`);
  await sleep(2000);
  const bNow = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id: bRec.id })).data;
  console.log(`B 当前 auditStatus = ${bNow.auditStatus}`);

  // 分别删除
  console.log('\n=== 对照删除 ===');
  for (const m of made) {
    const cur = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id: m.id })).data;
    const dr = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: [m.id] }));
    const ok = dr.code === 200 || dr.code === 0 || dr.success === true;
    console.log(`  ${m.tag} (auditStatus=${cur.auditStatus}) → ${ok ? '✅ 删除成功' : '⛔ ' + (dr.message || dr.code)}`);
    results.push({ tag: m.tag, auditStatus: cur.auditStatus, deleted: ok, msg: dr.message || dr.code });
    await sleep(1200);
  }

  fs.writeFileSync('/tmp/pp_ctrl_result.json', JSON.stringify({ ts: TS, results }, null, 2));
  console.log('\n=== 结论 ===');
  const pass0 = results.find(r => r.auditStatus === 0);
  const pass1 = results.find(r => r.auditStatus === 1);
  console.log(`待审核(0) 可删: ${pass0 ? pass0.deleted : 'n/a'}`);
  console.log(`已审核(1) 可删: ${pass1 ? pass1.deleted : 'n/a'}`);
  console.log(pass0?.deleted && pass1 && !pass1.deleted ? '=> 证实：已审核不可删，与参数无关 ✅' : '=> 结论不明确，需复查');
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

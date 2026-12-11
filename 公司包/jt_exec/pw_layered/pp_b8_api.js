/**
 * B8 定性（decisive）：API 层多 id 支持性直接验证
 *
 * B8 原描述：「`deleteIds` 双元素传参返回 S208『deleteIds不能为空』」
 * 待验：API 到底支不支持多元素数组？
 *
 * 三组实验：
 *   T1: 造 2 条可删记录（未审核+未生效）→ deleteIds=[id1, id2] → 应双双删除
 *   T2: 造 1 条可删 + 取 1 条不可删 → deleteIds=[可删, 不可删] → 应整批回滚
 *   T3: 对照 —— 单条 deleteIds=[id] 传参，确认基线正常
 *   T4: 复现 R7 的 S208 —— 试各种错误参数形态，定位 S208 真因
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
  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(14000);

  const token = await page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
  const call = (p, body) => page.evaluate(async ({ u, bb, tt }) => {
    const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: tt, authtoken: tt, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify(bb) });
    return await r.text();
  }, { u: GW + p, bb: body, tt: token });
  const detail = async id => { try { const d = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id })); return d.data; } catch (e) { return null; } };
  const org = await page.evaluate(() => { try { return JSON.parse(localStorage.getItem('authInfo') || '{}').currentOrgName; } catch (e) { return null; } });
  console.log('机构:', org);
  if (org !== '总部') { console.error('非总部'); process.exit(2); }

  const q1 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 1 }));
  const tpl = await detail(q1.data.items[0].id);
  const mk = (name, s, e) => ({
    ...tpl, id: null, quoteCode: null, quoteName: name,
    auditStatus: 0, auditBy: null, auditTime: null,
    createBy: null, createTime: null, modifyBy: null, modifyTime: null,
    startDate: s, endDate: e,
    dateRange: `${new Date(s).toISOString().slice(0, 10)} 至 ${new Date(e).toISOString().slice(0, 10)}`,
    quoteDetailList: (tpl.quoteDetailList || []).map(d => ({ ...d, id: null, quoteId: null })),
  });
  const mkOne = async (tag, offsetD) => {
    const s = Date.now() + offsetD * D, e = s + 5 * D;
    const r = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', mk(`B8D_${tag}_${TS}`, s, e)));
    await sleep(1400);
    const d = await detail(r.data);
    return { id: r.data, code: d.quoteCode, name: `B8D_${tag}_${TS}` };
  };

  const log = [];

  // ===== T1: 两条可删 → 多 id 应全删 =====
  console.log('\n=== T1: 造 2 条可删记录 → deleteIds=[id1,id2] ===');
  const a1 = await mkOne('T1A', 20);
  const a2 = await mkOne('T1B', 30);
  console.log(`  a1: id=${a1.id} ${a1.code} | a2: id=${a2.id} ${a2.code}`);
  const t1 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: [a1.id, a2.id] }));
  await sleep(2000);
  const a1After = await detail(a1.id).catch(() => null);
  const a2After = await detail(a2.id).catch(() => null);
  console.log(`  响应: code=${t1.code} msg=${String(t1.message || '').slice(0, 60)}`);
  console.log(`  a1: ${a1After ? '仍存在' : '已删 ✅'} | a2: ${a2After ? '仍存在' : '已删 ✅'}`);
  log.push({ test: 'T1 双可删', reqIds: [a1.id, a2.id], code: t1.code, msg: t1.message, a1: a1After ? 'exists' : 'deleted', a2: a2After ? 'exists' : 'deleted' });

  // ===== T2: 可删 + 不可删 混勾 → 应整批回滚 =====
  console.log('\n=== T2: 混勾[可删, 不可删] → 应整批回滚 ===');
  const a3 = await mkOne('T2A', 40);
  const qb = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 100 }));
  const now = Date.now();
  const bad = (qb.data.items || []).find(r => r.auditStatus === 1 && r.startDate <= now);
  console.log(`  a3(可删): id=${a3.id} ${a3.code} | bad(不可删): id=${bad.id} ${bad.quoteCode}`);
  const t2 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: [a3.id, bad.id] }));
  await sleep(2000);
  const a3After = await detail(a3.id).catch(() => null);
  const badAfter = await detail(bad.id).catch(() => null);
  console.log(`  响应: code=${t2.code} msg=${String(t2.message || '').slice(0, 80)}`);
  console.log(`  a3: ${a3After ? '仍存在（整批回滚）' : '已删'} | bad: ${badAfter ? '仍存在' : '已删'}`);
  log.push({ test: 'T2 混勾', reqIds: [a3.id, bad.id], code: t2.code, msg: t2.message, a3: a3After ? 'exists' : 'deleted', bad: badAfter ? 'exists' : 'deleted' });

  // ===== T3: 对照——单条删（证基线正常） =====
  console.log('\n=== T3: 对照 单条 deleteIds=[id] ===');
  const a4 = await mkOne('T3A', 50);
  const t3 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: [a4.id] }));
  await sleep(1800);
  const a4After = await detail(a4.id).catch(() => null);
  console.log(`  a4: id=${a4.id} → code=${t3.code} msg=${String(t3.message || '').slice(0, 50)} | ${a4After ? '仍存在' : '已删 ✅'}`);
  log.push({ test: 'T3 单条', reqIds: [a4.id], code: t3.code, msg: t3.message, a4: a4After ? 'exists' : 'deleted' });

  // ===== T4: 复现 R7 的 S208 =====
  console.log('\n=== T4: 复现 S208「deleteIds不能为空」的各形态 ===');
  const a5 = await mkOne('T4A', 60);
  const forms = [
    ['空数组 []', { deleteIds: [] }],
    ['字符串 "id"', { deleteIds: String(a5.id) }],
    ['单数字 id', { deleteIds: a5.id }],
    ['错名 ids', { ids: [a5.id] }],
    ['错名 idList', { idList: [a5.id] }],
    ['无字段 {}', {}],
    ['null', { deleteIds: null }],
    ['嵌套 [[id]]', { deleteIds: [[a5.id]] }],
  ];
  for (const [name, body] of forms) {
    let r;
    try { r = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/delete', body)); } catch (e) { r = { err: e.message.slice(0, 60) }; }
    const msg = String(r.message || r.err || '').slice(0, 90);
    console.log(`  ${name.padEnd(16)} → code=${r.code ?? r.err ? (r.code || 'EXC') : '-'} statusCode=${r.statusCode || '-'} msg=${msg}`);
    log.push({ test: `T4 ${name}`, code: r.code, statusCode: r.statusCode, msg });
    await sleep(900);
  }
  // 兜底清掉 a5
  const a5After = await detail(a5.id).catch(() => null);
  if (a5After) {
    const cl = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: [a5.id] }));
    console.log(`  清 a5(${a5.code}): code=${cl.code} msg=${String(cl.message || '').slice(0, 50)}`);
  }

  // ===== 汇总 =====
  console.log('\n=== 汇总 ===');
  console.log(JSON.stringify({
    T1_双可删: `${log[0].a1}/${log[0].a2} code=${log[0].code}`,
    T2_混勾: `a3=${log[1].a3} bad=${log[1].bad} code=${log[1].code}`,
    T3_单条: `${log[2].a4} code=${log[2].code}`,
    T4_S208形态: log.filter(x => x.test.startsWith('T4')).map(x => `${x.test}=${x.statusCode || x.code || '-'}`).join(' | '),
  }, null, 2));

  fs.writeFileSync(path.join(OUT, `B8_API定性_${TS}.json`), JSON.stringify({ at: new Date().toISOString(), ts: TS, org, log }, null, 2));
  fs.writeFileSync('/tmp/pp_b8_api.json', JSON.stringify({ at: new Date().toISOString(), ts: TS, log }, null, 2));
  console.log('\n落盘:', `B8_API定性_${TS}.json`);
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message, e.stack); process.exit(1); });

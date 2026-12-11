/**
 * B4 / B3 落库实证（补证：原账本只有"操作成功"，从未可靠回查落库值）
 *
 * 背景疑点：
 *   1. ADD-16 原证据只记 response=操作成功，detail 明写"需查库值（截断 or 四舍五入 or 原样存）"
 *   2. r4_ledger:30 probe 指向 quoteId=92476，回查得 unitPrice=12.3457 但 beginValue/endValue 双 null
 *      —— 而 :26 那次提交的响应里根本没有单价字段，证据归属存疑
 *   3. 若 beginValue/endValue 落 null，性质是"整个字段被丢弃"而非"四舍五入"，与报告描述完全不同
 *
 * 本脚本按维度拆开，每次独立窗 + 独立 getDetail 回查：
 *   T1 仅重量 3 位（endWeight=100.555）           → 查 endValue 落什么
 *   T2 仅单价 5 位（unitPrice=12.34567）           → 查 unitPrice 落什么
 *   T3 双维同超（100.555 + 12.34567）              → 复现 R4 场景
 *   T4 全部精度内（100.55 + 12.3456）              → 正向对照，必须全额落库
 *   T5 ADD-07：minPrice 空 + maxPrice=66.5        → 查 maxPrice 是否落库（B3）
 *   T6 ADD-07 对照：minPrice=55.25 + maxPrice=66.5 → 正常成对应全额落库
 *
 * 判定基线：需求 PS3「所有数字都以用户输入为准，不要自动补齐小数位」
 *          需求明细①重量 2 位小数、②单价 4 位小数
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

// 每维独立远期窗，避开存量 313 条与判重键
const BASE = Date.now() + 4000 * D;

(async () => {
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`, { timeout: 20000 });
  const page = await (await b.contexts()[0]).newPage();
  page.setDefaultTimeout(60000);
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
    try {
      const d = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id }));
      return d.data;
    } catch (e) { return null; }
  };
  // 机构态校验 + 自动切回总部（历史坑：连续请求会漂移）
  const orgNow = () => page.evaluate(() => {
    try { return JSON.parse(localStorage.getItem('authInfo') || '{}').currentOrgName; } catch (e) { return null; }
  });
  let org = await orgNow();
  console.log('机构:', org);
  if (org !== '总部') {
    console.error('非总部，尝试 API 切回');
    await page.evaluate(async () => {
      const t = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
      await fetch('http://gateway-ll.test.ztoeco.com/uas/auth/changeOrg/999999', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: t, authtoken: t },
        body: JSON.stringify({ orgCode: '999999' }),
      });
    });
    await sleep(2000);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await sleep(9000);
    org = await orgNow();
    console.log('切换后机构:', org);
    if (org !== '总部') { console.error('仍非总部，中止'); process.exit(2); }
  }

  // 取一条模板（复用合法耦合对 W80+360 的结构）
  const q1 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 20 }));
  const seed = (q1.data.items || []).find(r => r.costCode === 'W80' && r.settFlow === 360) || q1.data.items[0];
  const tpl = await detail(seed.id);
  console.log('模板:', seed.quoteCode, 'costCode=', tpl.costCode, 'settFlow=', tpl.settFlow);

  // 造一条：指定明细字段，其余沿用模板合法值
  const build = (name, offsetD, detailOverride) => {
    const s = BASE + offsetD * D;
    const e = s + 5 * D;
    return {
      ...tpl,
      id: null, quoteCode: null, quoteName: name,
      auditStatus: 0, auditBy: null, auditTime: null,
      createBy: null, createTime: null, modifyBy: null, modifyTime: null,
      startDate: s, endDate: e,
      dateRange: `${new Date(s).toISOString().slice(0, 10)} 至 ${new Date(e).toISOString().slice(0, 10)}`,
      quoteDetailList: [{
        ...(tpl.quoteDetailList || [])[0],
        id: null, quoteId: null, orderIndex: 1, detailModel: 'TIER',
        beginValue: 0,
        ...detailOverride,
      }],
    };
  };

  const cases = [
    // tag,   名称后缀,           窗偏移, 明细字段
    ['T1', '重量3位', 0, { endValue: 100.555, unitPrice: 12.3456 }],
    ['T2', '单价5位', 10, { endValue: 100.5, unitPrice: 12.34567 }],
    ['T3', '双目同超', 20, { endValue: 100.555, unitPrice: 12.34567 }],
    ['T4', '全精度内', 30, { endValue: 100.55, unitPrice: 12.3456 }],
    ['T5', 'B3最低空上限66.5', 40, { endValue: 100.5, unitPrice: 12.3456, minPrice: null, maxPrice: 66.5 }],
    ['T6', 'B3对照成对', 50, { endValue: 100.5, unitPrice: 12.3456, minPrice: 55.25, maxPrice: 66.5 }],
  ];

  const log = [];
  const created = [];

  for (const [tag, label, off, ov] of cases) {
    const name = `B4P_${tag}_${TS}`;
    const body = build(name, off, ov);
    const sent = {
      endValue: body.quoteDetailList[0].endValue,
      unitPrice: body.quoteDetailList[0].unitPrice,
      minPrice: body.quoteDetailList[0].minPrice,
      maxPrice: body.quoteDetailList[0].maxPrice,
      beginValue: body.quoteDetailList[0].beginValue,
    };
    console.log(`\n=== ${tag} ${label} ===`);
    console.log('  提交:', JSON.stringify(sent));

    let r, id = null;
    try {
      r = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', body));
      id = r.data;
      console.log(`  响应: code=${r.code} statusCode=${r.statusCode || '-'} msg=${String(r.message || '').slice(0, 70)} data=${id}`);
    } catch (e) {
      console.log('  请求异常:', e.message.slice(0, 120));
      log.push({ tag, label, sent, reqError: e.message });
      continue;
    }
    await sleep(1600);

    // 机构态复核（漂移保护）
    const o2 = await orgNow();
    if (o2 !== '总部') {
      console.log('  ⚠ 机构漂移 →', o2, '，尝试切回后重查');
      await page.evaluate(async () => {
        const t = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
        await fetch('http://gateway-ll.test.ztoeco.com/uas/auth/changeOrg/999999', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: t, authtoken: t },
          body: JSON.stringify({ orgCode: '999999' }),
        });
      });
      await sleep(2500);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await sleep(9000);
    }

    let got = null;
    if (id) {
      const d = await detail(id);
      if (d) {
        const dl = (d.quoteDetailList || [])[0] || {};
        got = {
          quoteCode: d.quoteCode,
          beginValue: dl.beginValue,
          endValue: dl.endValue,
          unitPrice: dl.unitPrice,
          minPrice: dl.minPrice,
          maxPrice: dl.maxPrice,
          auditStatus: d.auditStatus,
        };
        created.push({ id, quoteCode: d.quoteCode, name });
      } else {
        got = { detail: 'null（getDetail 未返回）' };
      }
      console.log('  落库:', JSON.stringify(got));
    }
    log.push({ tag, label, sent, respCode: r.code, respMsg: r.message, respData: id, got });
    await sleep(900);
  }

  // ===== 差异判定 =====
  console.log('\n=== 差异判定（提交 vs 落库）===');
  for (const e of log) {
    if (!e.got || e.got.detail) { console.log(`  ${e.tag}: 无落库数据，跳过`); continue; }
    const diffs = [];
    for (const k of ['beginValue', 'endValue', 'unitPrice', 'minPrice', 'maxPrice']) {
      const a = e.sent[k], b2 = e.got[k];
      if (a === undefined) continue;
      if (a !== b2) diffs.push(`${k}: ${a} → ${b2}`);
    }
    console.log(`  ${e.tag} ${e.label}: ${diffs.length ? '⚠ ' + diffs.join(' | ') : '✅ 完全一致'}`);
    e.diffs = diffs;
  }

  // ===== 汇总 =====
  const summary = {
    at: new Date().toISOString(), ts: TS, org,
    T1_重量3位: log.find(x => x.tag === 'T1')?.got,
    T2_单价5位: log.find(x => x.tag === 'T2')?.got,
    T3_双目同超: log.find(x => x.tag === 'T3')?.got,
    T4_全精度内对照: log.find(x => x.tag === 'T4')?.got,
    T5_B3最低空: log.find(x => x.tag === 'T5')?.got,
    T6_B3对照: log.find(x => x.tag === 'T6')?.got,
    created,
  };
  console.log('\n=== 汇总 ===');
  console.log(JSON.stringify(summary, null, 2));

  fs.writeFileSync(path.join(OUT, `B4_B3_落库实证_${TS}.json`), JSON.stringify({ summary, log }, null, 2));
  fs.writeFileSync('/tmp/pp_b4_precision.json', JSON.stringify({ summary, log }, null, 2));
  console.log('\n落盘:', `B4_B3_落库实证_${TS}.json`);
  console.log('本次造数（需清理）:', created.map(c => `${c.quoteCode}(${c.name})`).join(', ') || '无');
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message, e.stack); process.exit(1); });

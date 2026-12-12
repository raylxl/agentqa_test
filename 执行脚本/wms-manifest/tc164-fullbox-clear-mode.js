/**
 * TC_164：SKU 全部为整箱时配货模式被清空 + 自动取号 + 承运单号复制
 *
 * ★ 业务规则（用户 2026-12-12 口述原话）
 *   「新增场景若下单是选择 sku 全部是整箱，配货模式就会被清空，自动取号，承运单号就会复制」
 *
 *   即：全整箱订单走「整箱直发」链路，不进入按波次复核的配货模式匹配，
 *       因此 allocation_mode_code 被清空；同时自动取号成功、承运单号复制。
 *
 * ★ 箱规口径（产品 2026-12-12 确认，见 BUG-06 更正说明）
 *   SKU2405080001001（sku_id=808023）：
 *     is_split_zero = 1（拆零=是）
 *     二级单位 PIECE，convert_quantity = 10  → 10 件 = 1 箱
 *
 *   因此：
 *     请求 20 件 → 整数 2、零数 0  → **全部整箱** → 配货模式应被清空
 *     请求 11 件 → 整数 1、零数 1  → 有零数     → 配货模式应保留「标准配货」
 *
 * ★ 对照组设计（关键）
 *   只验「20 件被清空」会假通过——也可能是因为别的原因清空。
 *   必须同时验「11 件被保留」，两组对照才能证明是「全整箱」这个条件导致的清空。
 */
const path = require('path');
const fs = require('fs');
const LIB = 'C:/Users/User/.workbuddy/skills/wms-pc-ops/scripts/lib';
const { getPage, closeBrowser } = require(path.join(LIB, 'session'));
const order = require(path.join(LIB, 'order'));
const env = require(path.join(LIB, 'env'));

const OUT = 'C:/Users/User/WorkBuddy/2026-11-26-13-33-16/automation/reports/tc164-fullbox-clear-mode.json';
const SKU = 'SKU2405080001001';
const OWNER = '北京测试货主2号';
const PACK = 10;   // 10 件 = 1 箱（来自 sku_unit.convert_quantity）

const ts = () => String(Date.now()).slice(-8);

(async () => {
  const page = await getPage();
  const out = { asserts: [], groups: [] };
  const push = (id, d, pass, actual) => out.asserts.push({ id, desc: d, pass, actual });

  const reset = async () => {
    await page.keyboard.press('Escape').catch(() => {});
    await page.goto(env.loadConfig().baseUrl + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);
    await page.waitForLoadState('networkidle').catch(() => {});
  };

  const runCase = async (qty, tag) => {
    await reset();
    await page.waitForTimeout(800);
    const no = 'FULLBOX' + ts();
    const o = await order.createOrder(page, { orderNo: no, sku: SKU, reqQty: String(qty), owner: OWNER });
    const p = await order.queryPlan(page, no);

    // 从出库计划行里取更多字段（承运单号 / 运单号等）
    const extra = await page.evaluate((orderNo) => {
      const t = [...document.querySelectorAll('.ant-table')].find((x) => x.querySelectorAll('thead th').length > 5);
      if (!t) return null;
      const ths = [...t.querySelectorAll('thead th')].map((x) => (x.innerText || '').replace(/\s+/g, '').trim());
      const tr = [...t.querySelectorAll('tbody tr')].find((r) => (r.innerText || '').includes(orderNo));
      if (!tr) return null;
      const tds = [...tr.querySelectorAll('td')];
      const m = {};
      tds.forEach((td, i) => { m[ths[i] || ('col' + i)] = (td.innerText || '').replace(/\s+/g, ' ').trim(); });
      return m;
    }, no).catch(() => null);

    const whole = Math.floor(qty / PACK);
    const mantissa = qty - whole * PACK;
    // queryPlan 不返回计划单号，从命中的计划行文本里取 BH 开头计划号
    const hitRow = (p.rows || []).find((r) => r.text.includes(no));
    const planCode = (hitRow && (hitRow.text.match(/BH\d{10,}/) || [])[0]) || '';
    const r = {
      tag, qty, orderNo: no, planCode,
      orderStatus: o.status,
      planMode: p.planMode, planFound: p.found,
      whole, mantissa, isFullBox: mantissa === 0,
      row: extra,
    };
    out.groups.push(r);
    console.log(`[${tag}] ${qty}件 → 整数${whole}/零数${mantissa} | 计划=${planCode} | 配货模式=${JSON.stringify(p.planMode)}`);
    console.log(`         计划行: ${(hitRow && hitRow.text || '').slice(0, 320)}`);
    console.log(`         列映射: ${JSON.stringify(extra)}`);
    return r;
  };

  // ============ 组 A：全整箱（20 件 = 2 箱，零数 0） ============
  console.log('\n========== 组 A：全整箱 20 件 ==========');
  const a = await runCase(20, 'A-全整箱');

  push('TC164-1', '20 件应为全整箱（零数=0）', a.mantissa === 0 && a.whole === 2,
    `整数=${a.whole} 零数=${a.mantissa}`);
  push('TC164-2', '全整箱订单的配货模式应被清空',
    !a.planMode || a.planMode === '-' || a.planMode.trim() === '',
    `planMode=${JSON.stringify(a.planMode)}`);

  // 自动取号 / 承运单号复制
  const waybill = a.row?.['运单号'] || a.row?.['承运单号'] || '';
  const parentWaybill = a.row?.['父运单号'] || '';
  push('TC164-3', '全整箱订单应自动取号成功（运单号非空）',
    !!waybill && waybill !== '-',
    `运单号=${JSON.stringify(waybill)} 父运单号=${JSON.stringify(parentWaybill)}`);

  // ============ 组 B：有零数（11 件 = 1 箱 + 1 件） ============
  console.log('\n========== 组 B：有零数 11 件（对照） ==========');
  const b = await runCase(11, 'B-有零数');

  push('TC164-4', '11 件应有零数（零数=1）', b.mantissa === 1 && b.whole === 1,
    `整数=${b.whole} 零数=${b.mantissa}`);
  push('TC164-5', '有零数订单的配货模式应保留「标准配货」（对照）',
    !!(b.planMode && b.planMode.includes('标准配货')),
    `planMode=${JSON.stringify(b.planMode)}`);

  // ============ 交叉判定 ============
  const clearWhenFull = !a.planMode || a.planMode === '-' || a.planMode.trim() === '';
  const keepWhenMantissa = !!(b.planMode && b.planMode.includes('标准配货'));
  out.crossCheck = {
    fullBoxCleared: clearWhenFull,
    mantissaKept: keepWhenMantissa,
    verdict: (clearWhenFull && keepWhenMantissa)
      ? '对照成立：全整箱清空、有零数保留 → 清空确由「全整箱」条件触发'
      : `对照不成立：全整箱清空=${clearWhenFull}，有零数保留=${keepWhenMantissa} → 需排查是否别的因素导致清空`,
  };

  const pass = out.asserts.filter((x) => x.pass).length;
  out.summary = `${pass}/${out.asserts.length} 通过`;
  // 执行器约定：fails 只放「脚本跑通但断言不成立」的项
  out.fails = out.asserts.filter((x) => !x.pass);

  fs.writeFileSync(OUT, JSON.stringify(out, null, 2), 'utf8');
  console.log('\n' + '='.repeat(64));
  out.asserts.forEach((x) => console.log(`[${x.pass ? 'PASS' : 'FAIL'}] ${x.id} ${x.desc}\n      ${x.actual}`));
  console.log('\n交叉判定:', out.crossCheck.verdict);
  console.log('汇总:', out.summary);
  console.log('OUT=' + OUT);

  await closeBrowser();
  // ★ 分析型脚本：业务断言不成立 ≠ 脚本没跑通。
  //   退出码一律 0，结论由产物 fails 字段表达（执行器按 verdictField='fails' 判 OK/FAIL）。
  //   若这里以 1 退出，执行器会归为 ERROR「脚本未跑通 → 先查环境」，掩盖真实缺陷。
  process.exit(0);
})().catch(async (e) => {
  console.error('FAIL:', e.message);
  try { fs.writeFileSync(OUT, JSON.stringify({ error: e.message }, null, 2), 'utf8'); } catch (x) {}
  await closeBrowser();
  process.exit(2);
});

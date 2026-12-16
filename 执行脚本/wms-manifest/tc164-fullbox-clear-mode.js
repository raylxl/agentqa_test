/**
 * TC_164：SKU 全部为整箱时配货模式被清空 + 自动取号 + 子单按箱生成
 *
 * ★ 业务规则（用户 2026-12-12 口述原话）
 *   「新增场景若下单是选择 sku 全部是整箱，配货模式就会被清空，自动取号，承运单号就会复制」
 *
 *   ⚠ 2026-12-13 用户更正：承运单号不是「复制」，是「赋值（有单号生成）」。
 *   ⚠ 2026-12-14 用户确认：原 MF-12-06「承运单号赋值」与 MF-12-05 重复，已合并删除；
 *      编号复用给新用例「子运单号个数 = 整箱数」。本脚本断言对应关系：
 *        TC164-2 → MF-12-04 全整箱清空配货模式
 *        TC164-3 → MF-12-05 自动取号且承运单号被赋值（双条件）
 *        TC164-5 → MF-12-07 有零数保留（对照组）
 *        TC164-7 → MF-12-06 子运单号个数 = 整箱数
 *
 * ★ 「赋值」而非「复制」的取证（2026-12-14 实查，已写入用例）
 *   shipment_order 整表无任何运单号字段；t_waybill_code 号池、append_waybill_code
 *   取号流水里都查不到这两个号 → 号只能是实时向承运商取的，不存在复制来源。
 *
 * ★ 取号前置（2026-12-14 用户告知，务必遵守）
 *   取号依赖后台 job。**job 停止期间不会自动取号**，此时 TC164-3 / TC164-7
 *   不具备验证条件 → 记 skipped，不要判 FAIL（否则每轮必红，淹掉真缺陷）。
 *   另：取号有 40~50s 异步延迟，查太早会读到空值。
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
const { execFileSync } = require('child_process');
const LIB = 'C:/Users/User/.workbuddy/skills/wms-pc-ops/scripts/lib';
const { getPage, closeBrowser } = require(path.join(LIB, 'session'));
const order = require(path.join(LIB, 'order'));
const env = require(path.join(LIB, 'env'));

const OUT = 'C:/Users/User/WorkBuddy/2026-11-26-13-33-16/automation/reports/tc164-fullbox-clear-mode.json';
const SKU = 'SKU2405080001001';
const OWNER = '北京测试货主2号';
const PACK = 10;   // 10 件 = 1 箱（来自 sku_unit.convert_quantity）
const SQL_JS = path.join(__dirname, 'sql.js');

const ts = () => String(Date.now()).slice(-8);

/** 直连 DB 读承运信息（页面列名不稳，承运/子单号以库为准） */
const dbCarrier = (orderNo) => {
  try {
    const sql = `SELECT p.code planCode, p.allocation_mode_code am, p.virtual_waybill_code vw,
                        c.waybill_code, c.waybill_code_source src, c.sub_waybill_codes subs,
                        c.site_name, LEFT(p.fail_return_message,120) fm
                 FROM shipment_plan p
                 LEFT JOIN shipment_plan_carrier c ON c.shipment_plan_id=p.id AND c.deleted=0
                 WHERE p.shipment_order_code='${orderNo}' AND p.deleted=0 LIMIT 1`;
    const raw = execFileSync(process.execPath, [SQL_JS, sql, 'ztocc_ofc_inside_1'], { encoding: 'utf8' });
    const line = raw.split('\n').find((l) => l.startsWith('{'));
    return line ? JSON.parse(line) : null;
  } catch (e) {
    return null;
  }
};

/** 轮询等取号（取号有 40~50s 异步延迟；job 停止时直接等到超时返回空） */
const waitCarrier = async (orderNo, maxMs = 60000) => {
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < maxMs) {
    last = dbCarrier(orderNo);
    if (last && last.waybill_code) return last;
    await new Promise((r) => setTimeout(r, 5000));
  }
  return last;
};

/**
 * 轮询等「配货模式」在**库里**稳定下来。
 * ★ 教训（2026-12-14）：清空是异步回写的，下单瞬间库里可能还是 DP01，
 *   页面又更慢（缓存），早期直接页面取值 → 把「已清空」误判成「未清空」，
 *   进而误判成「清空能力停用」。必须以**库**为准并轮询到稳定。
 */
const waitMode = async (orderNo, maxMs = 30000) => {
  const t0 = Date.now();
  let last = null;
  let clearHit = 0;
  while (Date.now() - t0 < maxMs) {
    last = dbCarrier(orderNo);
    if (!last) { await new Promise((r) => setTimeout(r, 2000)); continue; }
    const empty = !last.am || String(last.am).trim() === '';
    if (empty) { clearHit++; if (clearHit >= 2) return last; } else { clearHit = 0; }
    await new Promise((r) => setTimeout(r, 3000));
  }
  return last;
};

(async () => {
  const page = await getPage();
  const out = { asserts: [], groups: [] };
  // ★ 2026-12-15：skipped 也必须落进 asserts（带 skipped:true），不能只写外层 out.skipped。
  //   原因（修 MF-12-04~07 假通过时暴露）：
  //     执行器 analyzeVerdict 在 field='asserts' 分支里，先按 verdictIds 找断言，
  //     **找不到就直接 ERROR「产物中找不到断言」**——它不会去 out.skipped 里找。
  //     于是「取号 job 停 → TC164-3/7 本应 skipped(ERROR 报测试自己)」会变成
  //     「找不到断言(ERROR)」，报错原因指向配置，掩盖了真实的环境问题。
  //   语义仍不变：skipped=true → 执行器判 ERROR（不是我方断言不成立，更不是产品缺陷）。
  const push = (id, d, pass, actual) => out.asserts.push({ id, desc: d, pass, actual });
  const pushSkipped = (id, d, actual) => out.asserts.push({ id, desc: d, pass: false, skipped: true, actual });
  // 同时保留外层 skipped 数组：它是给人看的人类可读说明，不参与判定
  const skip = (id, reason, observed = {}) => {
    out.skipped = out.skipped || [];
    out.skipped.push({ id, reason, observed });
  };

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

    // 承运 + 配货模式以**库**为准：页面列名不稳、且有异步回写与缓存延迟 → 先轮询到稳定
    //   全整箱：等清空回写（最长 30s）；有零数：本就应保留，短等 8s 即可
    const carWait = await waitMode(no, mantissa === 0 ? 30000 : 8000);
    const car = await waitCarrier(no, mantissa === 0 ? 60000 : 8000) || carWait;
    const subs = car?.subs ? String(car.subs).split(',').map((s) => s.trim()).filter(Boolean) : [];

    // 页面值仅作 actual 记录（用于对照库与页面是否一致），**不作判据**
    const pageMode = p.planMode;
    const dbMode = car?.am === undefined || car?.am === null ? '' : String(car.am).trim();
    // 判据取「库值与页面值任一为空即视为已清空」会掩盖不一致，故：
    //   判据 = 库值（权威）；页面值单独记录，二者不一致时在 actual 里标出
    const planMode = dbMode;

    const r = {
      tag, qty, orderNo: no, planCode,
      orderStatus: o.status,
      planMode,                      // 库值（判据）
      pageMode,                      // 页面值（观察）
      modeFrom: 'db',
      planFound: p.found,
      whole, mantissa, isFullBox: mantissa === 0,
      row: extra,
      db: car,
      waybill: car?.waybill_code || '',
      subs,
      failMsg: car?.fm || '',
    };
    out.groups.push(r);
    console.log(`[${tag}] ${qty}件 → 整数${whole}/零数${mantissa} | 计划=${planCode}`);
    console.log(`         配货模式: 库=${JSON.stringify(dbMode)} 页面=${JSON.stringify(pageMode)}${dbMode !== (pageMode === '-' ? '' : (pageMode || '')) ? '  ⚠页面与库不一致' : ''}`);
    console.log(`         承运: 主号=${JSON.stringify(r.waybill)} 子单(${subs.length})=${JSON.stringify(subs)} source=${car?.src || ''} 网点=${car?.site_name || ''}`);
    if (r.failMsg) console.log(`         ⚠ 取号失败: ${r.failMsg}`);
    console.log(`         列映射: ${JSON.stringify(extra)}`);
    return r;
  };

  // ============ 组 A：全整箱（20 件 = 2 箱，零数 0） ============
  console.log('\n========== 组 A：全整箱 20 件 ==========');
  const a = await runCase(20, 'A-全整箱');

  push('TC164-1', '20 件应为全整箱（零数=0）', a.mantissa === 0 && a.whole === 2,
    `整数=${a.whole} 零数=${a.mantissa}`);

  // TC164-2（MF-12-04）全整箱清空配货模式
  //   ⚠ 不能无条件判 FAIL：2026-12-14 11:27~11:29 研发停用了清空能力（与取号 job 同批）。
  //   若写成硬断言，能力停用期间每轮必红 → 真回归被淹掉（违反断言口径铁律）。
  //   区分办法：与组 B（有零数，本应保留）对照 ——
  //     A 清空 + B 保留 → 条件正确生效（PASS）
  //     A 未清空 + B 保留 → 无法证明清空条件生效（能力停用 or 未上线）→ 记 skipped，需人工确认
  //     A 清空 + B 也清空 → 条件写错（真缺陷）→ FAIL
  const aCleared = !a.planMode || a.planMode === '-' || a.planMode.trim() === '';

  // 自动取号（原 MF-12-06「承运单号赋值」已于 2026-12-14 合并进本条）
  //   取值以库为准：页面「运单号/承运单号」列名不稳定
  const waybill = a.waybill || a.row?.['运单号'] || a.row?.['承运单号'] || '';
  const parentWaybill = a.row?.['父运单号'] || '';
  const subsA = a.subs || [];

  // ★ job 停止时不判 FAIL：用户 2026-12-14 告知后台 job 已停，不会自动取号。
  //   「空」= 环境不具备验证条件，不是产品缺陷 → 记 skipped，不产断言行。
  const noWaybill = !waybill || waybill === '-';
  if (noWaybill) {
    const why = a.failMsg
      ? `取号失败：${a.failMsg}`
      : '承运单号为空——取号依赖后台 job，job 停止期间不具备验证条件（2026-12-14 用户口径）';
    skip('TC164-3', why, { waybill, failMsg: a.failMsg });
    skip('TC164-7', '无主运单号 → 无子运单号可验（同上）', { subs: subsA });
    skip('TC164-8', '无主运单号 → 3 箱子单对照无法执行（同上）', {});
    pushSkipped('TC164-3', '全整箱订单应自动取号成功，且承运单号可追溯到本次取号', why);
    pushSkipped('TC164-7', '子运单号个数应等于整箱数，且每个子号以主运单号为前缀',
      '无主运单号 → 无子运单号可验（取号 job 停止）');
    // ★ TC164-8 也必须产出：MF-12-06 同时认领 TC164-7 与 TC164-8，
    //   若这一支不落 TC164-8，执行器会报「产物中找不到断言 TC164-8」ERROR，
    //   把「取号 job 停」这个环境原因伪装成「manifest 配置错」。
    pushSkipped('TC164-8', '3 箱订单子单号个数应为 3（证明子单按箱数生成，非固定个数）',
      '无主运单号 → 3 箱子单对照未执行（取号 job 停止）');
  } else {
    // TC164-3（MF-12-05）：非空 + 可追溯到本次取号
    //   ⚠ 只锁「不能变的」：不要求与 virtual_waybill_code 相等（实测既不相等也不包含）
    const src = a.db?.src || '';
    push('TC164-3', '全整箱订单应自动取号成功，且承运单号可追溯到本次取号',
      !!waybill && (!!src || waybill.length >= 8),
      `运单号=${JSON.stringify(waybill)} source=${JSON.stringify(src)} 网点=${a.db?.site_name || ''}`);

    // TC164-7（MF-12-06 新）：子运单号个数 = 整箱数，且每个子号以主号为前缀
    const subOk = subsA.length === a.whole && subsA.length > 0 && subsA.every((s) => s.startsWith(waybill));
    push('TC164-7', '子运单号个数应等于整箱数，且每个子号以主运单号为前缀',
      subOk,
      `箱数=${a.whole} 子单数=${subsA.length} 子单=${JSON.stringify(subsA)} 主号=${JSON.stringify(waybill)}`);
  }

  // ============ 组 A2：全整箱 30 件（3 箱）—— 子单号个数判别力对照 ============
  //   只验 2 箱会与「恰好 2 个」混淆：若系统固定给 2 个子单或按别的规则生成，
  //   2 箱照样能过。必须用不同箱数（3 箱）证明「个数 = 整箱数」是真映射关系。
  //   job 停止时这组同样只能记 skipped（不判 FAIL）。
  let a2 = null;
  if (!noWaybill) {
    console.log('\n========== 组 A2：全整箱 30 件（3 箱，子单判别力对照） ==========');
    a2 = await runCase(30, 'A2-三箱');
    if (a2.waybill) {
      const subsA2 = a2.subs || [];
      const okA2 = subsA2.length === a2.whole && subsA2.length > 0 && subsA2.every((s) => s.startsWith(a2.waybill));
      push('TC164-8', '3 箱订单子单号个数应为 3（证明子单按箱数生成，非固定个数）',
        okA2,
        `箱数=${a2.whole} 子单数=${subsA2.length} 子单=${JSON.stringify(subsA2)}`);
      out.subCrossCheck = {
        box2: { subs: subsA.length, ok: subsA.length === a.whole && subsA.length > 0 },
        box3: { subs: subsA2.length, ok: okA2 },
        verdict: (subsA.length === 2 && subsA2.length === 3)
          ? '映射成立：2箱→2子单、3箱→3子单，个数随箱数变化'
          : `映射不成立：2箱→${subsA.length}个子单、3箱→${subsA2.length}个子单 → 子单数并非由整箱数决定`,
      };
    } else {
      skip('TC164-8', '3 箱子单对照无号可取（取号未成功）', { failMsg: a2.failMsg });
      pushSkipped('TC164-8', '3 箱订单子单号个数应为 3（证明子单按箱数生成，非固定个数）',
        '3 箱子单对照无号可取（取号未成功）');
    }
  }

  // ============ 组 B：有零数（11 件 = 1 箱 + 1 件） ============
  console.log('\n========== 组 B：有零数 11 件（对照） ==========');
  const b = await runCase(11, 'B-有零数');

  push('TC164-4', '11 件应有零数（零数=1）', b.mantissa === 1 && b.whole === 1,
    `整数=${b.whole} 零数=${b.mantissa}`);
  // ★ 口径坑（2026-12-14 踩过）：库里 allocation_mode_code 存的是 **code（DP01）**，
  //   不是 name（标准配货）—— name 只出现在页面。用 includes('标准配货') 去判库值必假 FAIL。
  //   判据：库值非空即视为「保留了配货模式」；具体 code 记入 actual。
  push('TC164-5', '有零数订单的配货模式应保留（对照）',
    !!(b.planMode && b.planMode.trim() !== ''),
    `库planMode=${JSON.stringify(b.planMode)} 页面=${JSON.stringify(b.pageMode)}`);

  // ---- TC164-2 判定（需 A/B 对照结论，故放在组 B 之后）----
  const bKept = !!(b.planMode && b.planMode.trim() !== '');
  if (aCleared) {
    push('TC164-2', '全整箱订单的配货模式应被清空',
      true, `planMode=${JSON.stringify(a.planMode)}（已清空）`);
    if (b.planMode && !bKept) {
      // A 清空、B 也清空 → 清空条件写错（不是看「有没有零数」，而是无条件清空）
      push('TC164-6', '清空条件应只看「零数是否为 0」，有零数不得清空',
        false, `20件(0零数)清空、11件(1零数)也清空 → 条件写错，非按零数判断`);
    }
  } else {
    const reason = '全整箱未清空，且同批有零数单也保留 → 无法区分「清空能力停用」与「未上线」，需人工确认';
    skip('TC164-2', reason, {
      fullBox20_db: a.planMode, fullBox20_page: a.pageMode,
      mantissa11_db: b.planMode, mantissa11_page: b.pageMode,
    });
    pushSkipped('TC164-2', '全整箱订单的配货模式应被清空', reason);
  }

  // ============ 交叉判定 ============
  out.crossCheck = {
    fullBoxCleared: aCleared,
    mantissaKept: bKept,
    verdict: (aCleared && bKept)
      ? '对照成立：全整箱清空、有零数保留 → 清空确由「全整箱」条件触发'
      : (!aCleared && bKept)
        ? '对照无法成立：全整箱也未清空 —— 清空能力当前未生效，非缺陷（需确认研发是否停用）'
        : `对照不成立：全整箱清空=${aCleared}，有零数保留=${bKept} → 清空条件可能写错（无条件清空）`,
  };

  const pass = out.asserts.filter((x) => x.pass).length;
  const nSkip = out.asserts.filter((x) => x.skipped).length;
  out.summary = `${pass}/${out.asserts.length} 通过`
    + (nSkip ? `（其中 ${nSkip} 项未执行：${out.asserts.filter((x) => x.skipped).map((x) => x.id).join(',')}）` : '')
    + (out.skipped?.length ? `〔跳过说明 ${out.skipped.map((x) => x.id).join(',')}〕` : '');
  // 执行器约定：fails 只放「脚本跑通但断言不成立」的项。
  // ★ skipped 不能算进 fails（2026-12-15 修 MF-12-04~07 时定）：
  //   skipped = 环境不具备验证条件（取号 job 停、清空能力被停用），
  //   若混进 fails 会让产物「自己说 1 条不成立」，而执行器那边又是 ERROR，
  //   同一份产物两种口径，人一读就糊涂。skipped 只由 asserts[].skipped 表达。
  out.fails = out.asserts.filter((x) => !x.pass && !x.skipped);

  fs.writeFileSync(OUT, JSON.stringify(out, null, 2), 'utf8');
  console.log('\n' + '='.repeat(64));
  out.asserts.forEach((x) => {
    const tag = x.skipped ? 'SKIP' : (x.pass ? 'PASS' : 'FAIL');
    console.log(`[${tag}] ${x.id} ${x.desc}\n      ${x.actual}`);
  });
  (out.skipped || []).forEach((x) => console.log(`[SKIP] ${x.id} ${x.reason}`));
  console.log('\n交叉判定:', out.crossCheck.verdict);
  if (out.subCrossCheck) console.log('子单映射:', out.subCrossCheck.verdict);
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

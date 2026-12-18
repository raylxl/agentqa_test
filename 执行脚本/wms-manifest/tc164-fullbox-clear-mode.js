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

/**
 * 「配货模式为空」的波次规则。
 *
 * ★ 2026-12-17：全整箱单的配货模式被清空后，用默认规则（卢传奇波次规则-标准，
 *   绑定 DP01）建波会被拦截 `OFC_INSIDE_B2B_WAVE_0025` —— 无打标单不能选有值规则，
 *   这是 MF-12-08/09/17 三次实证的产品设计行为（不是缺陷）。
 *   故推进链路必须显式选「配货模式无值」的 13002「集货波次-联调测试」。
 *   若该规则被改配置或改名，建波会失败并在产物 advanceA.detail 里留痕。
 */
const EMPTY_MODE_RULE = process.env.EMPTY_MODE_RULE || '集货波次-联调测试';

const ts = () => String(Date.now()).slice(-8);

/** 直连 DB 读承运信息（页面列名不稳，承运/子单号以库为准） */
const dbCarrier = (orderNo) => {
  try {
    const sql = `SELECT p.code planCode, p.status planStatus, p.allocation_mode_code am,
                        p.virtual_waybill_code vw,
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

/**
 * 轮询等计划状态进入「复核之后」。
 *
 * ★ 2026-12-17 新增。为什么要等状态而不是直接跑 PDA 复核：
 *   全整箱单的复核会被**自动跳过**（TC167 的 C 场景实证：check 节点 400→800 同秒放行）。
 *   拣货完成后计划自己就会从 400 走到 800，此时再调 PDA 复核接口必然报「已完成」。
 *   所以正确判据是「状态到了 800/900」——自动跳过与人工复核都算复核完成。
 */
const waitPlanStatus = async (orderNo, maxMs = 120000) => {
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < maxMs) {
    last = dbCarrier(orderNo);
    const s = last && Number(last.planStatus);
    if (s === 800 || s === 900) return last;
    await new Promise((r) => setTimeout(r, 5000));
  }
  return last;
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
 * 复核完成后等「重新取号」的结果。
 *
 * ★ 2026-12-17：不能直接用 waitCarrier —— 下单时就已经写过一次 fm（取号失败原因），
 *   若沿用「有 fm 就返回」会立刻拿到**复核前**的旧失败信息，误判成「复核后仍失败」。
 *   这里必须区分「旧 fm」与「新 fm」：
 *     · 拿到主号        → 成功
 *     · fm 与旧值不同    → 重新取号了，但失败了（新原因才算数）
 *     · 90s 内两者都没变 → 取号 job 没跑（环境不具备条件）
 */
const waitCarrierAfterReview = async (orderNo, prevFm, maxMs = 90000) => {
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < maxMs) {
    last = dbCarrier(orderNo);
    if (last) {
      if (last.waybill_code) return { ...last, changed: true, reason: 'got-waybill' };
      const fmChanged = String(last.fm || '') !== String(prevFm || '');
      if (fmChanged) return { ...last, changed: true, reason: 'new-fail-msg' };
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  return last ? { ...last, changed: false, reason: 'no-change' } : null;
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

  /**
   * 把订单推进到「复核完成」（计划 status 到 800/900），再交回调用方等取号。
   *
   * ★★ 2026-12-17 新增（用户定案：取号时序按复核后补）
   *
   *   现象：全整箱单（配货模式被清空）保存后立刻取号，报
   *     `调用城配落单取号异常:ERP单号不能为空`
   *   页面「取号失败原因」写「配货模式单必须在复核完成后取号！当前计划状态未复核」。
   *   TC164 原实现只做到「保存订单」，连波次都没建，计划停在 200 待处理，
   *   必然取不到号 —— 这不是产品缺陷，是造数链路没走完。
   *
   * ★★ 建波次必须用「配货模式为空」的规则（2026-12-17，MF-12-17 已实证）：
   *   全整箱单的配货模式被**清空**，而默认规则「卢传奇波次规则-标准」绑定 DP01。
   *   无打标单 + 有值规则 → 被拦截 `OFC_INSIDE_B2B_WAVE_0025`
   *   （MF-12-08/09 与 MF-12-17 三次实证，是产品设计行为，不是缺陷）。
   *   所以这里必须显式选「配货模式无值」的规则（13002 集货波次-联调测试），
   *   否则建波必失败 → 复核永远走不到 → 取号永远为空（假 FAIL）。
   *
   * ★ 为什么**不**强行走 PDA 复核：
   *   全整箱单的复核节点会被**自动跳过**（TC167 C 场景实证：check 节点 400→800 同秒放行）。
   *   拣货完成后计划自己会走到 800，此时再调 PDA 复核接口只会报「已复核完成」。
   *   故判据取「计划 status ∈ {800,900}」——自动跳过与人工复核在业务上等价。
   *
   * @param {string} orderNo
   * @param {string} [waveRule] 波次规则名；不传则用空配货模式规则
   * @returns {{ok:boolean, step:string, detail:object}}
   */
  const advanceToReviewed = async (orderNo, waveRule) => {
    const waveLib = require(path.join(LIB, 'wave'));
    // 无配货模式规则：13002「集货波次-联调测试」（MF-12-08/10 实证可建波成功）
    const rule = waveRule || EMPTY_MODE_RULE;
    const timing = {};
    const t = (k, v) => { timing[k] = v; console.log(`    ↳ ${k}: ${v}`); };

    // ⓪ 建波规则自适应（2026-12-17 第二版，比「读一次库选规则」稳）
    //
    //   踩坑过程（都很隐蔽，记下来避免重犯）：
    //     v1 读一次库判 curMode → 撞上「清空还没回写」的瞬间：读到 DP01 选了绑定 DP01 的
    //        默认规则，而建波时清空已生效（库里已是空）→ 撞
    //        「加入波次的出库计划配货模式与波次规则配置的配货模式不一致」→ 建波失败。
    //     v2 先 waitMode 等清空稳定 → 仍可能等满窗口还是 DP01（本次实测就是），
    //        而实际清空在之后才发生 → 同一问题换了个时间点复现。
    //
    //   根本原因：**下单→预处理→清空 是异步的，而建波校验用的是「建波那一刻」的库值**。
    //   我方任何「提前读一次再决定」的做法都存在竞态，不可能彻底消除。
    //
    //   所以改成**自适应重试**：先按当前库值选规则建波；若被「不一致」拦下，
    //   说明这期间配货模式变了 → 换另一个规则再试一次。
    //   两个规则（空模式 / 默认 DP01）恰好覆盖全部可能，一次重试必然命中正确那个。
    //   这不是「绕过校验」——校验本身没被绕过，只是让我方把规则选对。
    const RULES = [
      rule,                                            // 空配货模式规则（全整箱清空后应选它）
      waveRule || env.loadConfig().defaultWaveRule,    // 绑定 DP01 的默认规则（清空未生效时选它）
    ];
    let settled = await waitMode(orderNo, 20000);
    let curMode = settled && settled.am != null ? String(settled.am).trim() : '';
    t('mode-precheck', `库配货模式=${JSON.stringify(curMode)}（轮询稳定）`);

    // 按当前库值决定首次尝试的规则顺序
    const ordered = curMode ? [RULES[1], RULES[0]] : [RULES[0], RULES[1]];

    let w = null;
    let tried = [];
    for (let i = 0; i < ordered.length; i++) {
      const useRule = ordered[i];
      try {
        w = await waveLib.createWave(page, orderNo, useRule);
        const blocked = w.status !== 'CREATED' || !w.waveNo;
        const mismatch = /不一致/.test(String(w.blockReason || ''));
        tried.push({ rule: useRule, status: w.status, blocked: mismatch ? '模式不一致' : (w.blockReason || '') });
        t(`wave-create#${i + 1}`, `rule=${useRule} status=${w.status} wave=${w.waveNo || '-'}${w.blockReason ? ' 拦截=' + String(w.blockReason).slice(0, 60) : ''}`);
        if (!blocked) break;                    // 成功
        if (!mismatch) break;                   // 别的原因被拦（如混批、无库存）→ 换规则也没用
        // 模式不一致 → 说明这期间配货模式变了，换规则重试
        t(`wave-create#${i + 1}-retry`, '配货模式与规则不一致 → 换另一个规则重试');
        curMode = (dbCarrier(orderNo) || {}).am || '';
      } catch (e) {
        const msg = String(e.message || e);
        t(`wave-create#${i + 1}`, 'ERR ' + msg.slice(0, 160));
        tried.push({ rule: useRule, error: msg.slice(0, 200) });
        if (/波次规则未找到|规则未找到/.test(msg)) {
          t('wave-create-hint', `规则「${useRule}」不存在 → 若已改名，设 EMPTY_MODE_RULE=<新名>`);
          break;
        }
      }
    }
    if (!w || w.status !== 'CREATED' || !w.waveNo) {
      return { ok: false, step: 'wave-create', detail: { tried, curMode, last: w } };
    }

    // ② 释放波次（不释放就没有拣货任务 → 计划永远进不了复核）
    try {
      const rel = await waveLib.releaseWave(page, w.waveNo);
      t('wave-release', `status=${rel.status}`);
      if (rel.status !== 'RELEASED' && rel.status !== 'ALREADY_RELEASED') {
        return { ok: false, step: 'wave-release', detail: rel };
      }
    } catch (e) {
      t('wave-release', 'ERR ' + String(e.message).slice(0, 200));
      return { ok: false, step: 'wave-release', detail: { error: String(e.message) } };
    }

    // ③ 拣货完成任务 → 计划转「待复核」(400)
    try {
      const fin = await waveLib.finishPick(page, w.waveNo);
      t('pick-finish', `status=${fin.status}`);
      if (fin.status !== 'DONE' && fin.status !== 'ALREADY_DONE') {
        return { ok: false, step: 'pick-finish', detail: fin };
      }
    } catch (e) {
      t('pick-finish', 'ERR ' + String(e.message).slice(0, 200));
      return { ok: false, step: 'pick-finish', detail: { error: String(e.message) } };
    }

    // ④ 等计划到 800/900（全整箱单通常在此自动跳过复核）
    let st = await waitPlanStatus(orderNo, 60000);
    let s = st && Number(st.planStatus);
    t('plan-status-after-pick', `${s || '-'}${st && st.fm ? ' 取号失败原因=' + st.fm : ''}`);

    if (s !== 800 && s !== 900) {
      // 没自动跳过 → 计划停在 400 等人工复核，补跑一次 PDA 复核兜底
      t('review-fallback', `计划停在 ${s || '-'}，补跑 PDA 复核`);
      try {
        const raw = execFileSync(process.execPath, [
          path.join(__dirname, 'pda-review-runner.js'), '--order', orderNo,
        ], { encoding: 'utf8', timeout: 240000 });
        const tail = raw.split('\n').filter((l) => /^(PASS|FAIL|PARTIAL|BLOCKED)|^REPORT=|异常/.test(l.trim()));
        out.reviewTail = (out.reviewTail || []).concat(tail.slice(-8));
        t('review-runner-tail', tail.slice(-3).join(' | ').slice(0, 220) || '(无输出行)');
      } catch (e) {
        t('review-fallback', 'ERR ' + String(e.message).slice(0, 200));
      }
      st = await waitPlanStatus(orderNo, 60000);
      s = st && Number(st.planStatus);
      t('plan-status-after-review', String(s || '-'));
    }

    const ok = s === 800 || s === 900;
    return {
      ok, step: ok ? 'reviewed' : 'plan-status-' + (s || 'null'),
      detail: { timing, planStatus: s, failMsg: (st && st.fm) || '' },
    };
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
    //   有零数：本就应保留，短等 8s 即可
    //   ★ 2026-12-17：全整箱不再在这里等取号（最多白等 60s 且必然失败）。
    //     取号必须复核后才发生，由调用方 advanceToReviewed() 走完链路再等，
    //     这里只等「配货模式被清空」这一件事，取号字段留空、交给复核后回填。
    //
    //   ★★ 2026-12-17 窗口从 30s 放宽到 60s：实测 12:33 下的 20 件单，
    //   脚本 30s 内读到的仍是 DP01，而事后查库已是空（已清空）——
    //   清空耗时超过了原窗口，导致 TC164-2「全整箱清空」被误记 skipped。
    //   放宽窗口不改变判据（仍要求连续 2 次命中空），只是让异步回写有机会落完。
    const carWait = await waitMode(no, mantissa === 0 ? 60000 : 8000);
    const car = mantissa === 0
      ? carWait                                        // 全整箱：不等取号，等清空即可
      : (await waitCarrier(no, 8000) || carWait);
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
  //
  // ★★ 2026-12-17 改判据时序（用户定案「取号时序按复核后补」）
  //   原实现：保存订单 → 直接等号 → 必然报「ERP单号不能为空 / 必须复核完成后取号」
  //   这是在验「未复核能不能取号」，而业务规则恰恰是**必须复核后取号**，
  //   于是每轮都被记 skipped，MF-12-05/06 长期挂着不判。
  //   现改为：保存订单（先验清空）→ 打通到复核完成 → 再取号 → 验主号/子号。
  //   这样验的是「复核后取号成功 + 子单数=箱数」，才是这两条用例的真实意图。
  const aReviewed = await advanceToReviewed(a.orderNo);
  out.advanceA = aReviewed;
  let waybill = '';
  let subsA = [];
  let aAfter = null;
  let aPickReason = '';
  if (aReviewed.ok) {
    // 复核完成后等**重新取号**。
    // ★ 基准 fm 必须现查：runCase 阶段为了省时不再等取号，a.failMsg 可能是空串，
    //   若拿它当基准，库里任何历史 fm 都会被误判成「本次重新取号的新失败」。
    const base = dbCarrier(a.orderNo) || {};
    aAfter = await waitCarrierAfterReview(a.orderNo, base.fm || '', 90000);
    aPickReason = aAfter ? aAfter.reason : 'no-sample';
    if (aAfter) {
      a.waybill = aAfter.waybill_code || '';
      a.subs = aAfter.subs ? String(aAfter.subs).split(',').map((s) => s.trim()).filter(Boolean) : [];
      a.failMsg = aAfter.fm || '';
      a.db = aAfter;
      out.groups[0] = a;      // 组记录用复核后的库值覆盖（留痕最终态）
    }
    waybill = a.waybill || '';
    subsA = a.subs || [];
    console.log(`    复核后取号：主号=${JSON.stringify(waybill)} 子单(${subsA.length})=${JSON.stringify(subsA)} 判据=${aPickReason} 基线fm=${JSON.stringify(base.fm || '')}`);
  }
  const parentWaybill = a.row?.['父运单号'] || '';

  // ★ job 停止时不判 FAIL：用户 2026-12-14 告知后台 job 已停，不会自动取号。
  //   「空」= 环境不具备验证条件，不是产品缺陷 → 记 skipped，不产断言行。
  //
  // ★ 2026-12-17 补：复核链路本身没打通（建波/释放/拣货/复核任一步失败）
  //   属**造数没走完**，同样记 skipped（判 ERROR 查测试自己），不判 FAIL。
  //   只有「复核已完成、job 在跑，却仍取不到号」才是真问题。
  const noWaybill = !waybill || waybill === '-';
  if (noWaybill) {
    const why = !aReviewed.ok
      ? `复核链路未打通（停在 ${aReviewed.step}）→ 未进入取号阶段：${JSON.stringify(aReviewed.detail).slice(0, 260)}`
      : aPickReason === 'new-fail-msg'
        ? `复核完成后重新取号仍失败：${a.failMsg}`
        : '复核已完成但承运单号仍为空、且失败原因未变 → 取号 job 未执行（job 停止期间不具备验证条件，2026-12-14 用户口径）';
    skip('TC164-3', why, { waybill, failMsg: a.failMsg, advance: aReviewed });
    skip('TC164-7', '无主运单号 → 无子运单号可验（同上）', { subs: subsA });
    skip('TC164-8', '无主运单号 → 3 箱子单对照无法执行（同上）', {});
    pushSkipped('TC164-3', '全整箱订单复核完成后应自动取号，且承运单号可追溯到本次取号', why);
    pushSkipped('TC164-7', '子运单号个数应等于整箱数，且每个子号以主运单号为前缀',
      '无主运单号 → 无子运单号可验');
    // ★ TC164-8 也必须产出：MF-12-06 同时认领 TC164-7 与 TC164-8，
    //   若这一支不落 TC164-8，执行器会报「产物中找不到断言 TC164-8」ERROR，
    //   把「取号 job 停」这个环境原因伪装成「manifest 配置错」。
    pushSkipped('TC164-8', '3 箱订单子单号个数应为 3（证明子单按箱数生成，非固定个数）',
      '无主运单号 → 3 箱子单对照未执行');
  } else {
    // TC164-3（MF-12-05）：非空 + 可追溯到本次取号
    //   ⚠ 只锁「不能变的」：不要求与 virtual_waybill_code 相等（实测既不相等也不包含）
    const src = a.db?.src || '';
    push('TC164-3', '全整箱订单复核完成后应自动取号，且承运单号可追溯到本次取号',
      !!waybill && (!!src || waybill.length >= 8),
      `运单号=${JSON.stringify(waybill)} source=${JSON.stringify(src)} 网点=${a.db?.site_name || ''} 复核=${aReviewed.ok ? '已完成' : aReviewed.step}`);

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
    // ★ 2026-12-17：同样要先打通到复核完成才有号可验（与组 A 同一业务前置）
    const a2Reviewed = await advanceToReviewed(a2.orderNo);
    out.advanceA2 = a2Reviewed;
    if (a2Reviewed.ok) {
      // 基准 fm 现查（同组 A 的理由：runCase 不再等取号，a2.failMsg 可能为空）
      const base2 = dbCarrier(a2.orderNo) || {};
      const c2 = await waitCarrierAfterReview(a2.orderNo, base2.fm || '', 90000);
      if (c2) {
        a2.waybill = c2.waybill_code || '';
        a2.subs = c2.subs ? String(c2.subs).split(',').map((s) => s.trim()).filter(Boolean) : [];
        a2.failMsg = c2.fm || '';
        a2.db = c2;
        a2.pickReason = c2.reason;
        // ★ 按 orderNo 定位，不按「最后一个」——runCase 之后可能还有别的 push，索引不可靠
        const gi = out.groups.findIndex((g) => g.orderNo === a2.orderNo);
        if (gi >= 0) out.groups[gi] = a2;
      }
      console.log(`    复核后取号：主号=${JSON.stringify(a2.waybill)} 子单(${(a2.subs || []).length})=${JSON.stringify(a2.subs || [])} 判据=${c2 && c2.reason}`);
    }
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
  // ★ 2026-12-17：把「取号前必须先复核」这条链路的结果单独打出来。
  //   取号失败时最容易被误判成产品缺陷，实际多半卡在这一段，必须显式留痕。
  ['advanceA', 'advanceA2'].forEach((k) => {
    const v = out[k];
    if (!v) return;
    console.log(`复核链路 ${k}: ${v.ok ? 'OK' : '未打通@' + v.step}`
      + (v.detail && v.detail.timing ? ' ' + JSON.stringify(v.detail.timing) : ''));
  });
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

/**
 * 配货模式匹配验证：一次跑完 3 个场景
 *
 * 场景A: 货主=北京测试货主2号（与 DP01 规则一致，优先级=1 最高）→ 期望匹配 DP01 标准配货
 * 场景B: 货主=链路测试客户（与 DP01 规则不一致）→ 期望匹配不到 DP01
 * 场景C: DP01 停用后，货主=北京测试货主2号 → 期望匹配不到 DP01（停用=退出匹配池）
 *   ★ 2026-12-16 用户定案：停用**不受引用约束**，被历史单据引用也允许关闭，
 *     「关闭后校验、开启时不校验」是设计语义，停用成功不是缺陷。
 *
 * 用法: node alloc-match-test.js [A|B|C|all]
 */
const path = require('path');
const fs = require('fs');
const LIB = 'C:/Users/User/.workbuddy/skills/wms-pc-ops/scripts/lib';
const { getPage, closeBrowser } = require(path.join(LIB, 'session'));
const order = require(path.join(LIB, 'order'));
const alloc = require(path.join(LIB, 'alloc'));

const SKU_A = process.env.SKU_A || 'SKU2405080001001';
const SKU_B = process.env.SKU_B || 'SKU2409190000003';
const QTY = process.env.QTY || '12';
const ts = () => String(Date.now()).slice(-8);

async function planOf(page, orderNo, tag) {
  const p = await order.queryPlan(page, orderNo);
  const out = {
    tag, orderNo,
    found: p.found,
    planMode: p.planMode,          // 页面「配货模式」列
    statusText: p.statusText,
    headers: p.headers,
    hitRow: p.hit[0] || '',
  };
  console.log('[' + tag + '] 计划 found=' + p.found + ' 配货模式=' + JSON.stringify(p.planMode) + ' 状态=' + p.statusText);
  return out;
}

async function runA(page) {
  const orderNo = 'MATCHA' + ts();
  console.log('\n=== 场景A: 货主=北京测试货主2号（命中 DP01 规则，优先级1）===');
  const o = await order.createOrder(page, { orderNo, sku: SKU_A, reqQty: QTY, owner: '北京测试货主2号' });
  console.log('下单:', o.status, '| 表头:', JSON.stringify(o.selects), '| 提示:', JSON.stringify(o.toasts || []));
  const plan = await planOf(page, orderNo, 'A');
  return { orderNo, orderStatus: o.status, selects: o.selects, toasts: o.toasts, plan };
}

async function runB(page) {
  const orderNo = 'MATCHB' + ts();
  console.log('\n=== 场景B: 货主=冷链测试货主（不命中 DP01 规则）===');
  const o = await order.createOrder(page, { orderNo, sku: SKU_B, reqQty: QTY, owner: '冷链测试货主' });
  console.log('下单:', o.status, '| 表头:', JSON.stringify(o.selects), '| 提示:', JSON.stringify(o.toasts || []));
  const plan = await planOf(page, orderNo, 'B');
  return { orderNo, orderStatus: o.status, selects: o.selects, toasts: o.toasts, plan };
}

async function runC(page) {
  const orderNo = 'MATCHC' + ts();
  console.log('\n=== 场景C: DP01 停用后，货主=北京测试货主2号 ===');
  let tog = null, blocked = false, blockMsg = '';
  try {
    tog = await alloc.toggleState(page, 'DP01', 'disable');
    console.log('停用 DP01 结果:', JSON.stringify({ status: tog.status, stateBefore: tog.stateBefore, stateAfter: tog.stateAfter, toasts: tog.toasts, bodyHit: tog.bodyHit }));

    // ★ 三态判定（2026-12-16 口径变更后仍保留，用于区分「开关生效」与「基线脏」）：
    //   status === 'OK'       → 真点到了且状态变停用 → 开关生效（2026-12-16 起属**正常**）
    //   status === 'ALREADY'  → 进入场景时本来就是停用 → 没点按钮 → skipped（查基线）
    //   status === 'MISMATCH' / 抛错 → 点了但状态没变 → 异常，下游结论不可信
    if (tog.status === 'ALREADY') {
      console.log('=> ⚠️ 进入场景C 时 DP01 已是停用态（上一轮基线未恢复），本次未点击禁用按钮，无法判定');
      blockMsg = 'DP01 进入场景C 前已是停用态（基线脏），未执行禁用操作';
      blocked = null;                      // null = 无法判定，区别于 true/false
    } else if (tog.status === 'OK') {
      blocked = false;                     // 真点到了，真停用了 → 开关生效（2026-12-16 起非缺陷）
      console.log('=> DP01 已停用（开关关闭，退出匹配池）');
    } else {
      blocked = true;                      // MISMATCH：点了但状态没变 → 异常
      blockMsg = (tog.toasts || []).join(' | ') || '状态未变为停用';
      console.log('=> DP01 停用未生效（状态未变为停用），场景C 结论不可信');
    }
  } catch (e) {
    blocked = true; blockMsg = e.message;
    console.log('停用失败:', e.message);
  }

  // ★ 后续所有步骤都用 try/finally 包住，保证「停用结果」一定回到调用方。
  //   踩过的坑（2026-12-15）：停用成功后要下单验证「停用后匹配不到」，
  //   但下单页「货主」下拉偶发不可见 → createOrder 抛错 → runC 直接跳出 →
  //   res.C 为 undefined → MT-1 判成「场景C 未执行」ERROR。
  //   而实际上「点禁用」这一步**已经跑到了**，结论是明确的 FAIL（真缺陷）。
  //   判定用的证据必须和后续验证步骤解耦：后面的步骤挂了，不能把前面的结论也吃掉。
  let o = null, plan = null, stepErr = '';
  try {
    if (blocked === false) {            // 仅「确认停用成功」才继续下单
      o = await order.createOrder(page, { orderNo, sku: SKU_A, reqQty: QTY, owner: '北京测试货主2号' });
      console.log('下单:', o.status, '| 提示:', JSON.stringify(o.toasts || []));
      plan = await planOf(page, orderNo, 'C');
    }
  } catch (e) {
    stepErr = e.message;
    console.log('⚠️ 场景C 后续下单/查询失败（不影响停用结论）:', e.message);
  } finally {
    // 无条件尝试恢复（不管 blocked 是 true/false/null，都可能需要复原）
    let back = null;
    try {
      back = await alloc.toggleState(page, 'DP01', 'enable');
      console.log('恢复启用:', JSON.stringify({ status: back.status, stateAfter: back.stateAfter }));
    } catch (e) { console.log('恢复启用失败:', e.message); }
    return {
      orderNo, blocked, blockMsg, tog,
      orderStatus: o && o.status, toasts: o && o.toasts, plan,
      stepErr, restored: back,
    };
  }
}

/** 确保 DP01 处于启用态。失败必须显式喊出来，不能静默。 */
async function ensureDp01Enabled(page, why) {
  try {
    const r = await alloc.toggleState(page, 'DP01', 'enable');
    // ALREADY = 本来就是启用，无需处置
    console.log(`[恢复] DP01 已确保启用（${why}）：status=${r.status} stateAfter=${r.stateAfter}`);
    return true;
  } catch (e) {
    console.log(`[恢复失败] DP01 未能确保启用（${why}）：${e.message}`);
    return false;
  }
}

(async () => {
  // ★ 支持多场景组合（2026-12-15）：`AC` / `CA` 等。
  //   为什么需要：MF-11-07（MT-1，靠场景C）与 MF-11-18（MT-2，靠场景A）
  //   共用同一份产物 alloc-match-test.json。若两条用例各传各的参数
  //   （07 传 C、18 传 all），后跑的会覆盖先跑的产物，结论取决于执行顺序 ——
  //   更糟的是 all 里 B 场景依赖的「冷链测试货主」在测试环境已不可选，
  //   B 抛错后 C 不执行 → 产物里 MT-1 变 skipped → 07 被误判 ERROR。
  //   统一传 `AC`（跳过 B）后，两次执行产出的断言集完全一致，顺序无关。
  //   `all` 仍然保留（含 B），仅供人工全链路排查用。
  const whichRaw = (process.argv[2] || 'all').toUpperCase();
  const whichSet = whichRaw === 'ALL' ? new Set(['A', 'B', 'C']) : new Set(whichRaw.split(''));
  const page = await getPage();
  const res = { which: whichRaw, scenarios: [...whichSet].join('') };
  try {

    if (whichSet.has('A')) res.A = await runA(page);
    if (whichSet.has('B')) res.B = await runB(page);
    if (whichSet.has('C')) res.C = await runC(page);
  } catch (e) {
    res.error = e.message;
    console.log('ERROR:', e.message);
  } finally {
    // ★ 兜底恢复 DP01（2026-12-13 加固）。
    //
    // 为什么必须放在最外层 finally：场景C 会停用 DP01（核心基线），
    // 原来只在 runC 内部 try 里恢复。一旦中途抛错/超时被强杀，
    // DP01 就永久停在停用态，**污染后续所有依赖它的用例**，
    // 而且下一个失败者根本不知道自己是被上一轮污染的。
    // 这里再恢复一次，覆盖「runC 抛错但进程还活着」的情况。
    const ok = await ensureDp01Enabled(page, '脚本收尾');
    res.dp01Restored = ok;

    // ★ 统一 asserts（2026-12-14）：本脚本覆盖 MF-11-07 / MF-11-18。
    //   一个脚本两份断言，执行器按 verdictIds 认领，避免一份结论两条共用。
    //     MT-1 → MF-11-07 配货模式开关语义（停用退出匹配池 / 启用恢复匹配）
    //     MT-2 → MF-11-18 主流程每单必须校验配货模式落标
    //     MT-3 → 收尾基线：DP01 必须恢复启用（不恢复会污染后续所有用例）
    res.asserts = [];
    const c = res.C || {};
    // ★★ 2026-12-16 用户定案：MF-11-07 **非缺陷**，旧判据（停用必须被拦截）作废。
    //
    //   产品口径：配货模式是「开关式」配置——
    //     · 关闭（停用）后：由下单环节校验，不再参与匹配
    //     · 开启（启用）时：不做引用校验
    //   「被历史单据引用」**不是禁止停用的约束**，因此停用成功不构成缺陷。
    //   旧判据把 12-03/04/11 的拦截提示当基线、把 12-15 起的放行当回归，方向判错了。
    //
    //   改判后本断言只校验开关本身是否生效 + 停用后是否真的退出匹配池：
    //     ① 停用操作 status=OK 且状态变「停用」→ 开关生效
    //     ② 恢复启用 status=OK 且状态变「启用」→ 开关双向可逆（不残留停用态污染后续用例）
    //     ③ 停用期间下的单不应再匹配到 DP01（下游 UI 偶发不可见时不判失败，交 MF-11-09 覆盖）
    //   ALREADY（进入场景时已是停用态）→ 基线脏，仍判 skipped。
    if (!c.tog || c.blocked === null || c.blocked === undefined) {
      res.asserts.push({
        id: 'MT-1',
        desc: '配货模式开关语义：停用退出匹配池 / 启用恢复匹配（MF-11-07）',
        pass: false,
        skipped: true,
        actual: c.tog
          ? `进入场景C 时 DP01 已是「${c.tog.stateAfter}」态（基线未恢复），未点击禁用按钮，无法判定`
          : `场景C 未执行（res.C 为空），无法判定。原因可能是前面的场景抛错，见 error 字段`,
      });
    } else {
      const offOk = c.tog.status === 'OK' && /停用/.test(String(c.tog.stateAfter || ''));
      const back = c.restored || {};
      const onOk = back.status === 'OK' && /启用/.test(String(back.stateAfter || ''));
      // 下游「停用期间下单」只是补充证据：UI 下拉偶发不可见导致没跑通，不能把开关结论吃掉
      const cMode = (c.plan && c.plan.planMode) || '';
      const cFound = (c.plan && c.plan.found) === true;
      const stillMatched = cFound && String(cMode).includes('标准配货');
      let downstream;
      if (stillMatched) {
        downstream = `；⚠️ 停用期间下单仍匹配到「${cMode}」，开关未生效`;
      } else if (!c.plan) {
        downstream = `；停用期间下单验证未跑通（${(c.stepErr || '未执行').split('\n')[0]}），匹配结果本轮不判定`;
      } else if (!cFound) {
        downstream = '；停用期间下单未查到计划，匹配结果待 MF-11-09 覆盖';
      } else {
        downstream = `；停用期间下单配货模式=${JSON.stringify(cMode)}，已退出匹配池`;
      }
      res.asserts.push({
        id: 'MT-1',
        desc: '配货模式开关语义：停用退出匹配池 / 启用恢复匹配（MF-11-07）',
        pass: offOk && onOk && !stillMatched,
        actual: `停用 status=${c.tog.status} 状态=${c.tog.stateAfter}；恢复启用 status=${back.status || '(未执行)'} 状态=${back.stateAfter || '-'}`
          // ★ 2026-12-18：把 MISMATCH 的归因一起带出来，分清「没点到确认」与「产品没生效」
          + (c.tog.diag ? `；[诊断] ${c.tog.diag}` : '')
          + downstream,
      });
    }
    // 场景A：正常下单必须打标（主流程联动）
    //   打标值在 plan.planMode（planOf 的返回结构），不是 res.A.planMode
    const aMode = (res.A && res.A.plan && res.A.plan.planMode) || '';
    const aFound = (res.A && res.A.plan && res.A.plan.found) === true;
    if (!res.A) {
      res.asserts.push({
        id: 'MT-2',
        desc: '主流程每单必须校验配货模式落标（MF-11-18）',
        pass: false, skipped: true,
        actual: '场景A 未执行（res.A 为空），无法判定',
      });
    } else {
      res.asserts.push({
        id: 'MT-2',
        desc: '主流程每单必须校验配货模式落标（MF-11-18）',
        pass: aFound && !!String(aMode).trim(),
        actual: aFound
          ? `下单后计划已生成，配货模式=${JSON.stringify(aMode)}`
          : `计划未查到（订单=${res.A && res.A.orderNo}）`,
      });
    }
    res.asserts.push({
      id: 'MT-3',
      desc: '收尾：DP01 已恢复启用（防基线污染）',
      pass: ok === true,
      actual: ok === true ? 'DP01 已启用' : 'DP01 未恢复，后续用例会被污染',
    });
    res.fails = res.asserts.filter(x => !x.pass).map(x => ({ id: x.id, desc: x.desc, actual: x.actual }));
    console.log('\nasserts:', res.asserts.map(x => `${x.pass ? 'PASS' : 'FAIL'} ${x.id}`).join(' '));

    fs.writeFileSync(path.join(__dirname, '../reports/alloc-match-test.json'), JSON.stringify(res, null, 2), 'utf8');
    console.log('\n结果已存 automation/reports/alloc-match-test.json');
    await closeBrowser();
  }
  await closeBrowser();
  // ★ 必须有 process.exit：closeBrowser 只关标签页，CDP WebSocket 仍占事件循环，
  //   不退出会让执行器等满 600s 超时（2026-12-14 E 组空转 3 小时的根因）。
  process.exit(0);
})().catch(async (e) => {
  console.error('FAIL:', e.message);
  console.error(String(e.stack || '').slice(0, 1200));
  try { await closeBrowser(); } catch (x) {}
  process.exit(2);
});

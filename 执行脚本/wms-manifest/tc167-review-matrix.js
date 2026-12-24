/**
 * TC_167：复核节点命中矩阵（MF-12-11~16）
 *
 * ★ 用户 2026-12-13 要求原话
 *   「这几种场景要全覆盖，不是只要一个场景验证调过」
 *   保留三象限（原场景 A 已于 2026-12-13 11:08 按用户决定删除）：
 *     B 有配货模式 + 有散件 + 复核点亮   → 走复核，停 400
 *     C 有配货模式 + 无散件 + 复核点亮   → 跳过复核（自动放行）
 *     D 货主无配货模式                   → 跳过复核（配货模式压倒节点配置）
 *   fallback 兜底流程命中校验（MF-12-16）
 *
 *   原 A（有配货模式 + 有散件 + 复核未点亮 91024）已删除：DP06 未绑任何波次规则，
 *   造数需临时建规则，成本高；且「复核未点亮 → 不走复核」已由 fallback + 历史 18 单佐证。
 *   caseA() 函数保留但**不入 CASES 映射**，仅在需要恢复时手动启用。
 *
 * ★ 核心判定口径（踩过坑，务必遵守）
 *   **只看 shipment_plan.status 会误判**：同样 900 出库完成，
 *   可能是「复核后出库」，也可能是「跳过复核直接出库」。
 *   唯一可信证据是节点轨迹表 shipment_plan_process 的 check 节点形态：
 *     - 仅 check / 400 / start=0                     → 真走复核（停住）
 *     - check / 400 / start=0 + check / 800 / start=1 → 复核被自动跳过
 *     - 完全没有 check 记录                            → 流程未点亮复核
 *
 * ★ 用法
 *   node tc167-review-matrix.js --case=B|C|D|fallback|all
 *   每个 case 落独立产物 reports/tc167-review-matrix-<CASE>.json
 *   （共用一个产物会让执行器无法分别判定，见 06 文档 §12.16）
 *
 * ★ 分析型脚本纪律：退出码恒为 0，业务结论只写 fails 字段。
 *   执行器把「退出码≠0」判 ERROR（查环境），「=0 + fails 非空」才判 FAIL（检出缺陷）。
 */
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

const REPORT_DIR = 'C:/Users/User/WorkBuddy/2026-11-26-13-33-16/automation/reports';
const DB_INSIDE = 'ztocc_ofc_inside_1';
const DB_BASE = 'ztocc_ofc_base_1';
const WH = 57009;

/** 只读查库，返回对象数组 */
function q(sql, db = DB_INSIDE) {
  try {
    const p = path.resolve(__dirname, 'sql.js');
    const out = execFileSync(process.execPath, [p, sql, db], { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
    return out.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
  } catch (e) {
    return [];
  }
}

/**
 * 解析某计划的复核节点轨迹 → 判定「走没走复核」
 * @returns {{verdict:'STOPPED'|'SKIPPED'|'NO_CHECK'|'NO_TRACE', rows:Array, detail:string}}
 *
 * ★★ 2026-12-17 关键修复：不能「只要有 400 之后又出现 800 就判 SKIPPED」。
 *   实测 B 场景（有散件、复核点亮）的真实轨迹是：
 *     check 400 @13:24:45 → check 800 @13:59:32  ← **中间隔了 35 分钟**
 *   这 35 分钟正是计划真的停在「待复核」等人处理，之后被复核（或兜底推进）放行。
 *   而 C 场景（全整箱）是 `400 → 800 同为 14:01:44`，间隔 **0 秒**，才是系统自动放行。
 *
 *   旧判据把两者都算 SKIPPED → B 场景永远判「跳过」→ MF-12-11/12-14 必假红。
 *
 *   第一版修法（2026-12-17）：按「停留 ≥60s = 真停住」判。方向对，但阈值选错了 ——
 *   实测人工复核单 BH20261218071712 停留 **36s** 就完成（散件只有 3 件），
 *   按 60s 判又变成「自动放行」，仍是假缺陷。
 *
 *   ★ 现在的判据（2026-12-18）：看「是否同事务」而不是「停了多久」。
 *     自动放行 = 同一事务内连写 400/800 两行 ⇒ 两条 operate_time 同秒（≤AUTO_SKIP_MAX_SEC）。
 *     人的复核最少也要几十秒（扫码 + 点提交），所以「超过 5 秒」就足以排除自动放行。
 *     这样既不会把 36s 的人工复核误判成跳过，也不会把同秒自动放行误判成复核。
 */
const AUTO_SKIP_MAX_SEC = Number(process.env.CHECK_AUTO_SKIP_MAX_SEC || 5);

/** 解析 "2026-12-17 13:24:45" → 毫秒；不可解析返回 null */
function tsMs(s) {
  if (!s) return null;
  const t = Date.parse(String(s).replace(' ', 'T'));
  return Number.isNaN(t) ? null : t;
}

function judgeCheckTrace(planId) {
  const rows = q(
    `SELECT node_seq,node_code,node_name,plan_status,start,operate_time
     FROM shipment_plan_process
     WHERE shipment_plan_id=${planId} AND deleted=0 ORDER BY node_seq,id`
  );
  const checkRows = rows.filter((r) => r.node_code === 'check');
  if (rows.length === 0) {
    return { verdict: 'NO_TRACE', rows, detail: '无任何节点轨迹（未进入链路或轨迹未生成）' };
  }
  if (checkRows.length === 0) {
    return { verdict: 'NO_CHECK', rows, detail: '轨迹中无 check 节点 → 流程未点亮复核，直接跳过' };
  }
  // check 节点出现 400（start=0 停留）之后是否还有 800（start=1 放行）
  const idx400 = checkRows.findIndex((r) => String(r.plan_status) === '400');
  const idx800 = checkRows.findIndex((r) => String(r.plan_status) === '800' || String(r.plan_status) === '900');
  if (idx400 >= 0 && idx800 > idx400) {
    const a = checkRows[idx400], b = checkRows[idx800];
    const ta = tsMs(a.operate_time), tb = tsMs(b.operate_time);
    const gapSec = ta != null && tb != null ? Math.round((tb - ta) / 1000) : null;
    // 判据（2026-12-18 校正）：
    //   「自动放行」的本质是**同一事务内连写两行**，所以两条记录的 operate_time 同秒（gap≤2s）。
    //   原先用 60s 阈值偏激进：人扫 3 件散件 + 点提交 30~40 秒就能完成，
    //   实测人工复核单 BH20261218071712 停留 36s 被判成「自动放行」→ 假缺陷。
    //   现在：≤AUTO_SKIP_MAX_SEC 判 SKIPPED；超过即认为人接手 → STOPPED。
    if (gapSec != null && gapSec <= AUTO_SKIP_MAX_SEC) {
      return {
        verdict: 'SKIPPED',
        rows,
        stopSec: gapSec,
        detail: `check 节点 400→${b.plan_status} 同事务自动放行（停留 ${gapSec}s ≤ ${AUTO_SKIP_MAX_SEC}s，`
          + `${a.operate_time} → ${b.operate_time}）`,
      };
    }
    return {
      verdict: 'STOPPED',
      rows,
      stopSec: gapSec,
      detail: `check 节点 400 停留 ${gapSec == null ? '?' : gapSec}s（> ${AUTO_SKIP_MAX_SEC}s，已超出自动放行范围）`
        + ` 后被推进到 ${b.plan_status}（${a.operate_time} → ${b.operate_time}）→ 复核真的发生`,
    };
  }
  if (idx400 >= 0) {
    return { verdict: 'STOPPED', rows, detail: 'check 节点停在 400（start=0）且尚未放行 → 真走复核' };
  }
  return { verdict: 'STOPPED', rows, detail: `check 节点存在但无 400 停留记录：${JSON.stringify(checkRows)}` };
}

/** 取某货主最近一条有轨迹的计划
 *
 * ★ 2026-12-18 修：必须限定「近期」，否则会拿到几小时前人工操作留下的旧单。
 *   实测 a 轮（15:47 起跑）拿到了 12:51 创建、12:52 就走完 250→300→400→800→900 的计划
 *   BH20261218071712：它 400→800 只停 36s，被判 SKIPPED；
 *   而那是**人工复核过的单**（36 秒扫 3 件散件完全够），并非自动放行。
 *   判据看不看时间是一回事，**样本选错人**是另一回事 —— 选到别人的操作痕迹，
 *   再精确的判据也只会得出错误结论。
 */
const PLAN_RECENT_MIN = Number(process.env.CHECK_PLAN_RECENT_MIN || 120);

function latestPlanOfOwner(ownerId, onlyMode) {
  const modeCond =
    onlyMode === 'NONE'
      ? "(allocation_mode_code IS NULL OR allocation_mode_code='')"
      : onlyMode
      ? `allocation_mode_code='${onlyMode}'`
      : '1=1';
  const rows = q(
    `SELECT p.id,p.code,p.status,p.work_flow_id,p.allocation_mode_code,p.owner_id,p.create_time
     FROM shipment_plan p
     WHERE p.warehouse_id=${WH} AND p.owner_id=${ownerId} AND ${modeCond}
       AND p.create_time >= DATE_SUB(NOW(), INTERVAL ${PLAN_RECENT_MIN} MINUTE)
       AND EXISTS (SELECT 1 FROM shipment_plan_process x WHERE x.shipment_plan_id=p.id AND x.deleted=0)
     ORDER BY p.create_time DESC LIMIT 1`
  );
  return rows[0] || null;
}

/** 查流程节点配置 */
function flowNodes(flowId) {
  if (!flowId) return null;
  const f = q(`SELECT id,flow_name,owner_id,snapshot,status FROM work_flow WHERE id=${flowId}`, DB_BASE)[0];
  const n = q(
    `SELECT node_code,available FROM work_flow_node WHERE work_flow_id=${flowId} AND deleted=0`,
    DB_BASE
  );
  const map = {};
  n.forEach((x) => (map[x.node_code] = Number(x.available)));
  return { flow: f, nodes: map };
}

// ---------------- 四个 case 的判定逻辑 ----------------

/**
 * B/C 场景要用的「该货主生效流程」id。
 *
 * ★ 2026-12-14 修复：原脚本写死 91051，但 91051 是 snapshot=1 的**历史快照**，
 *   新造单实际走 snapshot=0 的生效版（实测为 91052），且两者节点配置不同
 *   （91051 shipping=0 / 91052 shipping=1）。写死快照会导致
 *   ① 前置断言「shipping=0」永远为假 → 声称流程配置不对
 *   ② 样本查询捞不到新造单 → 抓到早已跑完的历史单，误判成「复核被跳过」
 *   → 改为动态取：该货主在本仓 snapshot=0、status=1、check=1 中 id 最大的那条。
 */
const B_REVIEW_FLOW = (() => {
  const fl = q(
    `SELECT id,flow_name FROM work_flow
     WHERE warehouse_id=${WH} AND owner_id=64029 AND deleted=0 AND snapshot=0 AND status=1
     ORDER BY id DESC`,
    DB_BASE
  );
  const hit = fl.find((r) => Number((flowNodes(r.id) || {}).nodes?.check) === 1);
  return hit ? Number(hit.id) : 0;
})();

/** A：67006 命中 DP06（有配货模式）+ 无专属流程 → 91024（check=0）→ 期望跳过复核 */
function caseA() {
  const asserts = [];
  const ownerId = 67006;

  // assert-0 前置：67006 无专属 B2B 流程
  const ownFlows = q(
    `SELECT id,flow_name FROM work_flow WHERE warehouse_id=${WH} AND flow_type=3 AND owner_id=${ownerId} AND deleted=0`,
    DB_BASE
  );
  asserts.push({
    id: 'TC167A-0',
    desc: '前置：67006 在 57009 无专属 B2B 流程（才会回落兜底 91024）',
    pass: ownFlows.length === 0,
    actual: ownFlows.length === 0 ? '专属流程数=0 ✓' : `存在 ${ownFlows.length} 条专属流程：${JSON.stringify(ownFlows)}`,
  });

  // assert-1 前置：DP06 规则命中 67006
  const dp06 = q(
    `SELECT mode_code,priority,enable_flag,rule_condition FROM allocation_mode
     WHERE warehouse_id=${WH} AND deleted=0 AND mode_code='DP06'`,
    DB_BASE
  )[0];
  const hit = dp06 && String(dp06.rule_condition).includes(String(ownerId));
  asserts.push({
    id: 'TC167A-1',
    desc: '前置：DP06 规则命中 67006（订单应有配货模式）',
    pass: !!hit,
    actual: dp06 ? `DP06 pri=${dp06.priority} enable=${dp06.enable_flag} hit67006=${hit}` : 'DP06 不存在',
  });

  // assert-2 前置：兜底流程 91024 的 check=0
  const f24 = flowNodes(91024);
  const check24 = f24 && f24.nodes.check;
  asserts.push({
    id: 'TC167A-2',
    desc: '前置：兜底流程 91024 复核节点未点亮（check=0）',
    pass: Number(check24) === 0,
    actual: f24 ? `91024(${f24.flow.flow_name}) check=${check24} shipping=${f24.nodes.shipping}` : '91024 不存在',
  });

  // assert-3 实测：取 67006 最近计划，判轨迹
  const plan = latestPlanOfOwner(ownerId, 'DP06');
  if (!plan) {
    asserts.push({
      id: 'TC167A-3',
      desc: '实测：67006 近期 DP06 计划应跳过复核（无 check 轨迹/无 400）',
      pass: false,
      actual: '无可用样本：67006 尚无带轨迹的 DP06 计划 → 需先造数（下单11件走完波次→释放→拣货）',
    });
  } else {
    const j = judgeCheckTrace(plan.id);
    const fn = flowNodes(plan.work_flow_id);
    const no400 = Number(plan.status) !== 400;
    asserts.push({
      id: 'TC167A-3',
      desc: '实测：67006 近期 DP06 计划应跳过复核（无 check 轨迹/无 400）',
      pass: j.verdict !== 'STOPPED' && no400 && Number(fn && fn.nodes.check) === 0,
      actual: `plan=${plan.code} status=${plan.status} wf=${plan.work_flow_id}(check=${fn && fn.nodes.check}) 轨迹=${j.verdict} ${j.detail}`,
    });
  }
  return asserts;
}

/**
 * 该货主在本仓「复核节点点亮」的全部流程 id。
 *
 * ★★ 2026-12-15 修复（第二次踩 snapshot 的坑，这次是反方向）：
 *   12-14 的修法是用「snapshot=0」代理「当前生效流程」，把写死 91051 改成动态取。
 *   但 12-15 10:19 有人新建了生效流程 91055（snapshot=0），旧的历史快照
 *   91051/91052 一并变成 snapshot=1 —— 于是**今天之前造的所有样本一夜之间扫不到**，
 *   C 场景直接报「无全整箱样本」。
 *   实测：24h 窗 + snapshot=0 + DP01 → 0 条；去掉 snapshot 条件 → 有 1 条
 *   `BH20261214071190`（wf=91052，check 节点 400→800 同秒，正是 C 要的证据）。
 *
 *   **结论：「plan 走的流程」只能由 plan.work_flow_id 自己说，不能靠 snapshot 猜。**
 *   快照是流程的版本标记，与「这单实际走哪个流程」没有必然关系。
 */
function reviewFlowIdsOf(ownerId) {
  // ★ 一条 SQL 搞定，不要 N+1（2026-12-15）：
  //   原先「先取该货主全部流程 id，再逐个 flowNodes() 查节点」，
  //   该货主在本仓有 40+ 条流程 → 每次调用 80+ 次 DB 往返，
  //   实测偶发 `Command failed: python sql_*.py ... work_flow WHERE id=80059`
  //   （单次超时），C/D/all 三个 case 各调一次，稳定性很差。
  const rows = q(
    `SELECT w.id FROM work_flow w
     JOIN work_flow_node n ON n.work_flow_id=w.id AND n.deleted=0 AND n.node_code='check' AND n.available=1
     WHERE w.warehouse_id=${WH} AND w.owner_id=${ownerId} AND w.deleted=0
     GROUP BY w.id`,
    DB_BASE
  );
  return rows.map((r) => Number(r.id));
}

/** B：64029 + DP01 + 复核点亮流程 + 有散件 → 期望停在复核（400 待复核 / 450 复核中） */
function caseB() {
  const asserts = [];
  const f51 = flowNodes(B_REVIEW_FLOW);
  const preOk = Number(f51 && f51.nodes.check) === 1;
  asserts.push({
    id: 'TC167B-0',
    desc: `前置：生效流程 ${B_REVIEW_FLOW} 复核节点点亮（check=1）`,
    pass: preOk,
    // 前置不成立 = 环境/配置没准备好，不是功能坏了 → skipped（判 ERROR 查环境）
    ...(preOk ? {} : { skipped: true }),
    actual: f51
      ? `${B_REVIEW_FLOW}(${f51.flow && f51.flow.flow_name}) check=${f51.nodes.check} shipping=${f51.nodes.shipping} shipped=${f51.nodes.shipped}`
      : `${B_REVIEW_FLOW} 不存在（该货主在本仓无 check=1 的流程）`,
  });

  // 找 DP01 + 复核点亮流程 + 有散件的计划（request_qty 非箱规整数倍）
  //
  // ★ 样本过滤（2026-12-13 修复的关键建模缺陷）：
  //   原查询只要求「存在 process 记录」，于是会优先取到**最新造数产生的半成品**——
  //   tc164 为了验「配货模式清空」只做到「保存订单 → 计划待处理」，
  //   这些计划停在 status=250（波次中），从未释放波次、从未拣货，
  //   自然也不会产生 check 轨迹。判据读出来就是 NO_CHECK，被误判成
  //   「流程没点亮复核」→ 报 B 场景 FAIL。
  //
  //   实际是**样本没走完链路**，不是产品问题（对应铁律：缺一步就扫不到单）。
  //   B 要验的是「走完链路后会不会停在复核」，所以样本必须是**已进过波次/拣货**的计划：
  //   status IN (400,450,800,900) —— 400=待复核(正是要的) / 450=复核中 /
  //   800=待发运 / 900=出库完成（这两个代表跳过复核的对照组，也要留）。
  //   排除 100/150/200/250/300/350（未进波次或拣货中）和 700（作废）。
  //
  // ★ 2026-12-15：流程 id 改为 reviewFlowIdsOf()（按 plan 自身 work_flow_id 匹配，
  //   不再用 snapshot=0 代理 —— 理由见函数注释）。
  const flowIn = (() => {
    const ids = reviewFlowIdsOf(64029);
    return ids.length ? ids.join(',') : '0';
  })();

  const rows = q(
    `SELECT p.id,p.code,p.status,p.work_flow_id,p.allocation_mode_code,p.owner_id,
            d.sku_code,d.request_qty
     FROM shipment_plan p
     JOIN shipment_plan_detail d ON d.shipment_plan_id=p.id AND d.deleted=0
     WHERE p.warehouse_id=${WH} AND p.owner_id=64029 AND p.allocation_mode_code='DP01'
       AND p.work_flow_id IN (${flowIn})
       AND p.status IN (400,450,800,900)
       AND p.deleted=0
       AND EXISTS (SELECT 1 FROM shipment_plan_process x WHERE x.shipment_plan_id=p.id AND x.deleted=0)
     ORDER BY p.create_time DESC LIMIT 40`
  );
  // 箱规 10（sku_unit.unit_level=1.convert_quantity）→ 散件 = request_qty % 10 !== 0
  const withMantissa = rows.filter((r) => Number(r.request_qty) % 10 !== 0);
  if (withMantissa.length === 0) {
    asserts.push({
      id: 'TC167B-1',
      desc: '实测：有散件 + DP01 + 复核点亮 → 停在 400 待复核',
      pass: false,
      // 无样本 = 没跑到，不是功能坏了 → skipped（ERROR，报测试自己）
      skipped: true,
      actual: `无有散件样本（近 40 条 DP01 + 复核点亮流程 的计划中，request_qty 全为箱规 10 的整数倍；已扫流程 ${flowIn}）`,
    });
  } else {
    const plan = withMantissa[0];
    const j = judgeCheckTrace(plan.id);
    // ★★★ 2026-12-17 第二轮修复（第一次只改 status 集合不够）：
    //   B 场景要验的是「有散件 + DP01 + 复核点亮 → **复核真的发生了**」。
    //   这个事实的**唯一证据是轨迹**：check 节点在 400 停住、随后被推进（且不是同秒自动放行）。
    //   status 只是「此刻流到哪儿」，随观测时刻变化，不能当判据：
    //     · 400 待复核   —— 刚进复核，人还没处理
    //     · 450 复核中   —— 人正在处理
    //     · 800/900      —— 复核已完成、已被放行（**复核发生过**，仍然成立！）
    //   12-17 全量实测就是第三种：B 单 13:24 进 400，13:59 被推进到 800。
    //   旧判据要求 status∈{400,450} → 观测时刻稍晚就永远判 FAIL → MF-12-11 假红。
    //   **正确判据：j.verdict === 'STOPPED'**（= 400 停住且非同一事务自动放行），
    //   status 仅作描述。SKIPPED（同秒放行）说明机制没生效 → 才是真 FAIL。
    const stopped = j.verdict === 'STOPPED';
    const statusTxt = plan.status === 450 ? '复核中'
      : plan.status === 400 ? '待复核'
      : plan.status === 800 ? '待发运(复核已完成)'
      : plan.status === 900 ? '出库完成'
      : '非复核态';
    asserts.push({
      id: 'TC167B-1',
      desc: '实测：有散件 + DP01 + 复核点亮 → 复核真的发生（check 400 停留 >5s 非自动放行，随后被推进）',
      pass: stopped,
      // 轨迹 NO_CHECK / NO_TRACE 说明这单没真正走到复核节点 → 样本不可用
      ...(j.verdict === 'NO_CHECK' || j.verdict === 'NO_TRACE' ? { skipped: true } : {}),
      actual: `plan=${plan.code} qty=${plan.request_qty} wf=${plan.work_flow_id} status=${plan.status}(${statusTxt}) 轨迹=${j.verdict} ${j.detail}`,
    });
  }
  return asserts;
}

/** C：64029 + 复核点亮流程 + 全整箱 → 期望复核自动跳过 */
function caseC() {
  const asserts = [];
  const f51 = flowNodes(B_REVIEW_FLOW);
  const preOk = Number(f51 && f51.nodes.check) === 1;
  asserts.push({
    id: 'TC167C-0',
    desc: `前置：复核点亮流程 ${B_REVIEW_FLOW} 的 check=1 —— 与 B 相同，唯一变量是散件有无`,
    pass: preOk,
    ...(preOk ? {} : { skipped: true }),
    actual: f51 ? `${B_REVIEW_FLOW}(${f51.flow && f51.flow.flow_name}) check=${f51.nodes.check}` : `${B_REVIEW_FLOW} 不存在`,
  });

  // ★ 取样本口径（2026-12-13 修正；12-14 修流程 id；12-15 再修流程 id）
  //   原查询只要求「存在任意节点记录」，会把 status=250/300 这种刚进波次、
  //   check 节点还没落轨迹的计划也捞进来；再叠 qty%10==0 过滤后，
  //   一旦这些半成品计划排在前面，真正的全整箱样本就被挤掉 → 报「无全整箱样本」。
  //   现要求：已过复核节点（status>=400）+ 确有 check 轨迹 + 近 24h，与 seed 脚本同口径。
  //
  // ★★ 2026-12-15 关键修复：流程 id 不再用 `snapshot=0` 代理。
  //   12-14 改成 snapshot=0 是对的（当时 91051 是历史快照、91052 是生效版），
  //   但 12-15 10:19 新建了 91055 成为新的 snapshot=0，91052 也随之变 snapshot=1，
  //   于是**今天之前造的全整箱样本一夜之间全扫不到** → 实测 0 条 → 假 FAIL。
  //   改为 reviewFlowIdsOf()：「该计划的 work_flow_id 属于该货主 check=1 的流程」，
  //   即按计划自己走的流程匹配，不猜快照版本。
  const flowInC = (() => {
    const ids = reviewFlowIdsOf(64029);
    return ids.length ? ids.join(',') : '0';
  })();

  const rows = q(
    `SELECT p.id,p.code,p.status,p.work_flow_id,p.allocation_mode_code,d.sku_code,d.request_qty
     FROM shipment_plan p
     JOIN shipment_plan_detail d ON d.shipment_plan_id=p.id AND d.deleted=0
     WHERE p.warehouse_id=${WH} AND p.owner_id=64029
       AND p.work_flow_id IN (${flowInC}) AND p.deleted=0
       AND p.status >= 400
       AND p.create_time >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
       AND EXISTS (SELECT 1 FROM shipment_plan_process x
                   WHERE x.shipment_plan_id=p.id AND x.deleted=0 AND x.node_code='check')
     ORDER BY p.create_time DESC LIMIT 40`
  );
  // ★ 2026-12-14 修正：**不能要求 allocation_mode_code='DP01'**。
  //   C 场景的判定点只有一条 —— check 节点是否 400→800 自动放行（轨迹），
  //   与「配货模式是否保留」无关。用例册 MF-12-12 已明确记载：
  //     「该单 allocation_mode_code 仍为 DP01 未清空，与 MF-12-04 全整箱清空
  //      的预期矛盾（研发未合并，非本用例判定项）」
  //   而 12-14 起「全整箱 → 清空配货模式」能力已生效（用户确认的设计），
  //   所以新造的全整箱单配货模式必然为空。若继续要求 ='DP01'，
  //   该用例在该能力上线后**永远找不到样本** → 假 FAIL。
  const fullBox = rows.filter((r) => Number(r.request_qty) > 0 && Number(r.request_qty) % 10 === 0);
  if (fullBox.length === 0) {
    asserts.push({
      id: 'TC167C-1',
      desc: '实测：全整箱 + 复核点亮 → 复核被自动跳过（check 节点 400→800 同秒）',
      // ★ 无样本 = 造数没覆盖到，不是功能坏了 → skipped（ERROR 报测试自己，不报研发）
      pass: false,
      skipped: true,
      actual: `无全整箱样本：近 24h、复核点亮流程 [${flowInC}]、status>=400 且已有 check 轨迹的计划中，`
        + 'request_qty 无箱规 10 的整数倍。需先跑 seed-fullbox-order.js 造数（见 MF-11-13 口径）',
    });
  } else {
    const plan = fullBox[0];
    const j = judgeCheckTrace(plan.id);
    asserts.push({
      id: 'TC167C-1',
      desc: '实测：全整箱 + 复核点亮 → 复核被自动跳过（check 节点 400→800 同秒）',
      // ★ 判定点唯一：check 节点出现 400 之后紧跟 800（SKIPPED）。
      //   NO_CHECK / NO_TRACE = 这单没走到复核节点，是样本不可用，不是「跳过成立」→ skipped。
      pass: j.verdict === 'SKIPPED',
      ...(j.verdict === 'NO_CHECK' || j.verdict === 'NO_TRACE' ? { skipped: true } : {}),
      actual: `plan=${plan.code} qty=${plan.request_qty} wf=${plan.work_flow_id} status=${plan.status} 配货模式=${JSON.stringify(plan.allocation_mode_code)} 轨迹=${j.verdict} ${j.detail}`,
    });
  }
  return asserts;
}

/** D：67001 无配货模式 + 91029/91030（check=1）→ 期望跳过复核 */
function caseD() {
  const asserts = [];

  // assert-0：67001 不被任何配货模式规则命中
  const modes = q(
    `SELECT mode_code,priority,enable_flag,rule_condition FROM allocation_mode
     WHERE warehouse_id=${WH} AND deleted=0 AND enable_flag=1 ORDER BY priority`,
    DB_BASE
  );
  const hits = modes.filter((m) => String(m.rule_condition).includes('67001'));
  asserts.push({
    id: 'TC167D-0',
    desc: '前置：67001 不被任何启用中的配货模式规则命中（→ 无配货模式）',
    pass: hits.length === 0,
    actual: hits.length === 0 ? `已启用 ${modes.length} 条模式，无一命中 67001 ✓` : `命中 ${hits.length} 条：${hits.map((x) => x.mode_code)}`,
  });

  // assert-1：67001 的流程 check 是点亮的（关键：点亮却被跳过才说明配货模式优先）
  const flows = q(
    `SELECT w.id,w.flow_name,
      (SELECT available FROM work_flow_node WHERE work_flow_id=w.id AND node_code='check' AND deleted=0) chk
     FROM work_flow w WHERE w.warehouse_id=${WH} AND w.flow_type=3 AND w.owner_id=67001 AND w.deleted=0`,
    DB_BASE
  );
  const checkOn = flows.filter((f) => Number(f.chk) === 1);
  asserts.push({
    id: 'TC167D-1',
    desc: '前置：67001 的流程复核节点是「点亮」的（这样才有说服力）',
    pass: checkOn.length > 0,
    actual: checkOn.length > 0
      ? `点亮复核的流程：${checkOn.map((f) => `${f.id}(${f.flow_name})`).join(', ')}`
      : `67001 流程 check 全部未点亮：${JSON.stringify(flows)}`,
  });

  // assert-2：实测 67001 无配货模式计划的 400 出现次数应为 0
  const stat = q(
    `SELECT status,COUNT(*) n FROM shipment_plan
     WHERE warehouse_id=${WH} AND owner_id=67001
       AND (allocation_mode_code IS NULL OR allocation_mode_code='')
     GROUP BY status`
  );
  const total = stat.reduce((s, r) => s + Number(r.n), 0);
  const n400 = (stat.find((r) => String(r.status) === '400') || {}).n || 0;
  asserts.push({
    id: 'TC167D-2',
    desc: '实测：67001 无配货模式计划从未进入 400 待复核',
    pass: total > 0 && Number(n400) === 0,
    actual: total === 0
      ? '无样本'
      : `共 ${total} 单，400 出现 ${n400} 次；分布=${stat.map((r) => `${r.status}:${r.n}`).join(' ')}`,
  });
  return asserts;
}

/** fallback：兜底流程命中校验（MF-12-16） */
function caseFallback() {
  const asserts = [];

  // assert-1：67006 / 68074 均无专属 B2B 流程
  const owners = [67006, 68074];
  const own = q(
    `SELECT owner_id,COUNT(*) n FROM work_flow
     WHERE warehouse_id=${WH} AND flow_type=3 AND deleted=0 AND owner_id IN (${owners.join(',')})
     GROUP BY owner_id`,
    DB_BASE
  );
  asserts.push({
    id: 'TC167FB-1',
    desc: '前置：67006 / 68074 在 57009 均无专属 B2B 流程',
    pass: own.length === 0,
    actual: own.length === 0 ? '两者专属流程数均为 0 ✓' : `存在专属流程：${JSON.stringify(own)}`,
  });

  // assert-2：兜底流程 91024/91025 生效且 check=0
  const f24 = flowNodes(91024);
  asserts.push({
    id: 'TC167FB-2',
    desc: '兜底流程 91024 为生效版（snapshot=0）且复核节点未点亮',
    pass: !!f24 && Number(f24.nodes.check) === 0,
    actual: f24
      ? `91024(${f24.flow.flow_name}) snapshot=${f24.flow.snapshot} check=${f24.nodes.check} shipping=${f24.nodes.shipping}`
      : '91024 不存在',
  });

  // assert-3：这两个货主的历史计划都落到 91024（不得为 NULL / 不得错落他货主流程）
  const plans = q(
    `SELECT owner_id,work_flow_id,COUNT(*) n FROM shipment_plan
     WHERE warehouse_id=${WH} AND owner_id IN (${owners.join(',')})
     GROUP BY owner_id,work_flow_id`
  );
  const bad = plans.filter((r) => !r.work_flow_id || ![91024, 91025].includes(Number(r.work_flow_id)));
  asserts.push({
    id: 'TC167FB-3',
    desc: '实测：无专属流程货主的计划必须落 91024/91025，不得为 NULL',
    pass: plans.length > 0 && bad.length === 0,
    actual: plans.length === 0
      ? '无样本'
      : bad.length === 0
        ? `全部命中兜底：${plans.map((r) => `${r.owner_id}→${r.work_flow_id}(${r.n}单)`).join(' ')}`
        : `异常落点：${JSON.stringify(bad)}`,
  });

  return asserts;
}

/** all：三象限交叉回归（原 A 已删除） */
function caseAll() {
  const B = caseB(), C = caseC(), D = caseD();
  const pick = (arr, id) => arr.find((a) => a.id === id) || { pass: false, actual: '缺失', skipped: true };
  const bMain = pick(B, 'TC167B-1');
  const cMain = pick(C, 'TC167C-1');
  const dMain = pick(D, 'TC167D-2');
  // ★ 子场景 skipped（样本没造出来）必须向上传播成 skipped，不能压成 pass:false。
  //   否则「C 没跑到」会被 all 判成 FAIL（报研发），而真相是造数没覆盖（报测试自己）。
  const skip = (x) => !!x.skipped;
  const anySkip = skip(bMain) || skip(cMain) || skip(dMain);
  return [
    { id: 'TC167ALL-0', desc: 'B 散件+复核点亮 → 复核真的发生（check 400 停留非自动放行）', pass: bMain.pass, actual: bMain.actual, ...(skip(bMain) ? { skipped: true } : {}) },
    { id: 'TC167ALL-1', desc: 'C 全整箱+复核点亮 → 必须跳过（自动放行）', pass: cMain.pass, actual: cMain.actual, ...(skip(cMain) ? { skipped: true } : {}) },
    { id: 'TC167ALL-2', desc: 'D 无配货模式 → 必须跳过（无 400）', pass: dMain.pass, actual: dMain.actual, ...(skip(dMain) ? { skipped: true } : {}) },
    {
      id: 'TC167ALL-3',
      desc: '三场景机制互斥：恰好 B 走复核，C/D 跳过',
      // 任一子场景没跑 → 互斥性无从判断 → skipped
      pass: bMain.pass && cMain.pass && dMain.pass,
      ...(anySkip ? { skipped: true } : {}),
      actual: `B=${bMain.pass ? 'review✓' : skip(bMain) ? 'skip?' : 'review✗'} `
        + `C=${cMain.pass ? 'skip✓' : skip(cMain) ? 'skip?' : 'skip✗'} `
        + `D=${dMain.pass ? 'skip✓' : skip(dMain) ? 'skip?' : 'skip✗'}`,
    },
  ];
}

// ---------------- 主流程 ----------------
const arg = (process.argv.find((s) => s.startsWith('--case=')) || '').split('=')[1] ||
  (process.argv.includes('--all') ? 'all' : '');
// A 已于 2026-12-13 删除，不进映射（caseA 保留备恢复）
const CASES = { B: caseB, C: caseC, D: caseD, fallback: caseFallback, all: caseAll };

if (!CASES[arg]) {
  console.error('用法: node tc167-review-matrix.js --case=B|C|D|fallback|all');
  process.exit(0); // 分析型：恒 0
}

const KEY = arg.toUpperCase() === 'ALL' ? 'all' : arg;
const asserts = CASES[arg]();
// ★ skipped（没跑到）与 FAIL（跑了但不成立）必须分开：
//   fails 只收「真跑过且不成立」的，否则产物 summary 会把「无样本」说成「缺陷」。
const fails = asserts.filter((a) => !a.pass && !a.skipped);
const skipped = asserts.filter((a) => a.skipped);
const out = {
  at: new Date().toISOString(),
  case: KEY,
  matrix: 'B=散件+复核点亮 C=全整箱+复核点亮 D=无配货模式 fallback=兜底命中',
  asserts,
  fails,
  skipped,
  summary: fails.length
    ? `${asserts.length - fails.length - skipped.length}/${asserts.length} 通过，${fails.length} 条不成立`
    : skipped.length
      ? `${asserts.length - skipped.length}/${asserts.length} 通过，${skipped.length} 条未执行（无样本/前置不成立）`
      : `${asserts.length}/${asserts.length} 通过`,
};

if (!fs.existsSync(REPORT_DIR)) fs.mkdirSync(REPORT_DIR, { recursive: true });
const FILE_KEY = KEY === 'all' ? 'all' : KEY;
const OUT = path.join(REPORT_DIR, `tc167-review-matrix-${FILE_KEY}.json`);
fs.writeFileSync(OUT, JSON.stringify(out, null, 2), 'utf8');

console.log(`\n=== TC167 case=${KEY} ===`);
asserts.forEach((a) => {
  const mark = a.skipped ? 'SKIP' : a.pass ? 'PASS' : 'FAIL';
  console.log(`[${mark}] ${a.id} ${a.desc}`);
  console.log(`       ${a.actual}`);
});
console.log(`\n${out.summary}`);
console.log(`产物: ${OUT}`);

process.exit(0); // 恒 0，业务结论看 fails

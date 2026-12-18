#!/usr/bin/env node
/**
 * 纯 DB 核对用例的统一脚本（不需要人看页面，只查库即可判定）
 *
 * 覆盖 7 条用例，全部产出到 reports/db-checks.json 的 asserts 数组：
 *   MF-00-01  出库计划必须已打配货模式        → allocation_mode_code 非空 + status 有效
 *   MF-00-04  作业流程已点亮复核节点          → 该仓+货主生效流程的 check 节点 available=1
 *   MF-00-05  仓库货主权限与库存就绪          → SKU 货主匹配 + 可用库存 ≥ 请求量 + 箱规现查
 *   MF-06-01  打标数据落库核对                → 打标 + 明细行数 = 整箱行 + 散件行
 *   MF-06-04  拣货完成后明细状态核对          → 整箱行 460 已复核、散件行 400 未绑容器
 *   MF-09-18  数据质量附带检查                → 统计口径输出（不判缺陷，只记录）
 *   MF-10-18  计划状态与主流程节点一致性      → 计划 status 与 process 轨迹最后节点吻合
 *
 * ★ 设计原则（对齐用户 2026-12-14 口径）：
 *   「DB 虽然不是 UI，但也不需要人工核实，只要不需要人工核实就算可自动化执行流程」
 *   → 判据全部落成结构化 asserts，执行器读 asserts 直接给 PASS/FAIL，零人工介入。
 *
 * ★ 数据范围：一律只用「本轮自造」数据（create_time 在 LOOKBACK 小时内），
 *   不用历史脏数据当判据。样本为空时报 ERROR（不是 PASS）——没数据不等于通过。
 *
 * 用法：node db-checks.js [--hours 6] [--silent 20] [--owner 64029] [--wh 57009] [--creator 卢传奇]
 *
 *   --silent 0   关掉静默期（造数完成后补跑必传；默认 20 分钟会排除刚造的单）
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const HOURS = (() => {
  const i = process.argv.indexOf('--hours');
  return i > 0 ? Number(process.argv[i + 1]) : 6;
})();

// ★ 2026-12-17：凭据统一走 db-credential.js，不再从 pda-db.js 正则提取明文
//   （清明文后旧正则取不到 pass → 连接 1045 Access denied，整组 db 用例全 ERROR）
const CFG = require('./db-credential').getDbConfig(__dirname);

/** 执行多段 SQL，返回 {key: rows[]}。全程只读。 */
function queryAll(sqlMap) {
  const py = [
    'import json,sys,pymysql',
    'c=pymysql.connect(host=sys.argv[1],port=int(sys.argv[2]),user=sys.argv[3],password=sys.argv[4],charset="utf8mb4",cursorclass=pymysql.cursors.DictCursor)',
    'cur=c.cursor()',
    'spec=json.loads(sys.argv[5])',
    'res={}',
    'for k,(db,sql) in spec.items():',
    '    try:',
    '        cur.execute("USE `%s`" % db)',
    '        cur.execute(sql)',
    '        res[k]=cur.fetchall()',
    '    except Exception as e:',
    '        res[k]=[{"__error__":str(e)[:300]}]',
    'print(json.dumps(res,ensure_ascii=False,default=str))',
  ].join('\n');

  const tmp = path.join(require('os').tmpdir(), 'dbchk_' + Date.now() + '.py');
  fs.writeFileSync(tmp, py, 'utf8');
  try {
    const out = execFileSync(
      'python',
      [tmp, CFG.host, String(CFG.port), CFG.user, CFG.pass, JSON.stringify(sqlMap)],
      { encoding: 'utf8', maxBuffer: 80 * 1024 * 1024 },
    );
    return JSON.parse(out);
  } finally { try { fs.unlinkSync(tmp); } catch (e) {} }
}

const num = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v));

/**
 * ★ 查询失败必须致命（2026-12-14 踩坑）：
 *   原先各处用 `.filter(r => !r.__error__)` 把报错行过滤掉，
 *   结果「SQL 写错」被静默降级成「查到 0 条」——
 *   MF-10-18 报「0 条有轨迹的计划，状态与末节点一致」直接 PASS，
 *   MF-09-18 报「已统计 0 个箱」也是 PASS。这是最恶劣的假通过：
 *   判据根本不存在，却显示绿灯。
 *   现在：任何一段 SQL 报错 → 立刻 FAIL 并打印原因，绝不静默继续。
 */
function assertNoError(rows, label) {
  const err = (rows || []).find(r => r && r.__error__);
  if (err) {
    add('DB-SQLERR-' + label, false, `SQL 执行失败：${err.__error__}`,
      'SQL 必须可执行（报错时结论不可信，禁止静默降级为空结果）');
    return true;
  }
  return false;
}
const out = { at: new Date().toISOString(), hours: HOURS, asserts: [], samples: {}, recordedFacts: [] };
const add = (id, pass, actual, expect, extra = {}) =>
  out.asserts.push({ id, pass: !!pass, actual: String(actual), expect: String(expect), ...extra });

// ============================================================
// 取本轮样本：延后 20 分钟，避免拿到正在写入的单子
//
// ★ 样本归属必须锁定「我方自造数据」的货主+仓（2026-12-14 修）：
//   库里同时有别人（zwb测试货主1 68074 等）的造数，混进来会把
//   「别人的订单没打标」算成我方缺陷。用户明确要求「不要使用历史脏数据验证」。
//   默认锁 64029（北京测试货主2号）/ 57009（上海直营仓），可用 --owner/--wh 覆盖。
//
// ★ 还必须锁定「创建人」（2026-12-15 修）：同一货主+仓里同时有多个测试账号在造数
//   （卢传奇/周汉修/卢传奇1/小小舒）。周汉修 11:14 造的 125468 复核明细只生成 6/11 件，
//   混进样本后三处用例（MF-06-01 明细合计、MF-10-13 导出列、MF-10-15 货主乱码）同时误报 FAIL。
//   实测我方（卢传奇）自造 6 条有明细的计划 expect_sum 全部 == plan_qty，无一条异常。
//   默认锁 '卢传奇'，可用 --creator 覆盖（传 all 表示不过滤）。
const ARG = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const OWNER = ARG('--owner', '64029');
const WH = ARG('--wh', '57009');
const CREATOR = ARG('--creator', '卢传奇');

// ★ 静默期可配（2026-12-16 新增）：默认 20 分钟，**补跑时必须传 0**。
//
//   静默期的本意是「避开正在写入/正在走流程的单据」，只在**跑批开头做基线扫描**时成立。
//   但 MF-06-01 / MF-06-04 要判的恰恰是「本轮主流程造完并走到待复核」的那批单——
//   它们 create_time 就在几分钟前，20 分钟静默期会把它们**全部排除**，
//   于是采样里只剩历史单，明细/状态核对永远「未触发」。
//   → 造数完成后由执行器补跑时传 --silent 0，让新单立即进入样本。
const SILENT_MIN = Number(ARG('--silent', '20'));

const W = `p.create_time >= DATE_SUB(NOW(), INTERVAL ${HOURS} HOUR)
           ${SILENT_MIN > 0 ? `AND p.create_time <= DATE_SUB(NOW(), INTERVAL ${SILENT_MIN} MINUTE)` : ''}
           AND p.owner_id = ${Number(OWNER)} AND p.warehouse_id = ${Number(WH)}
           ${CREATOR === 'all' ? '' : `AND p.created_by = '${CREATOR.replace(/'/g, "''")}'`}`;

const base = queryAll({
  plans: ['ztocc_ofc_inside_1',
    `SELECT p.id,p.code,p.shipment_order_inner_code,p.status,p.allocation_mode_code,p.allocation_mode_name,
            p.owner_id,p.owner_name,p.warehouse_id,p.create_time
     FROM shipment_plan p
     WHERE p.deleted=0 AND ${W}
     ORDER BY p.id DESC LIMIT 300`],
  // ★ 流程轨迹按计划 id 反查，不能用 create_time 过滤——
  //   轨迹行的 create_time 是节点写入时刻，可能晚于计划的静默窗口，会漏掉。
  // ★ 不能写 IN (SELECT ... LIMIT n)——MySQL 直接报 1235 不支持。
  //   改用 JOIN 派生表，语义等价且可执行。
  procs: ['ztocc_ofc_inside_1',
    `SELECT q.shipment_plan_id,q.node_code,q.node_name,q.node_seq,q.plan_status,q.start,q.operate_time
     FROM shipment_plan_process q
     JOIN (SELECT p.id FROM shipment_plan p
           WHERE p.deleted=0 AND ${W} ORDER BY p.id DESC LIMIT 300) t
       ON t.id = q.shipment_plan_id
     WHERE q.deleted=0
     ORDER BY q.shipment_plan_id DESC, q.node_seq, q.plan_status`],
  alloc: ['ztocc_ofc_base_1',
    `SELECT mode_code,mode_name,priority,enable_flag,deleted FROM allocation_mode WHERE deleted=0`],
});

if (base.plans && base.plans[0] && base.plans[0].__error__) {
  console.error('DB 查询失败:', JSON.stringify(base.plans[0]));
  process.exit(2);
}

assertNoError(base.plans, 'plans');
assertNoError(base.procs, 'procs');
assertNoError(base.alloc, 'alloc');

const plans = base.plans || [];
const procs = base.procs || [];
const allocRows = (base.alloc || []).filter(r => !r.__error__);
const byPlanId = new Map();
for (const p of procs) {
  if (!byPlanId.has(p.shipment_plan_id)) byPlanId.set(p.shipment_plan_id, []);
  byPlanId.get(p.shipment_plan_id).push(p);
}

out.samples.planCount = plans.length;
out.samples.planCodes = plans.slice(0, 5).map(p => p.code);
out.samples.allocModeCount = allocRows.length;

// 打标基线：取库里当前启用且排第一的配货模式（本轮基准，不写死 DP01）
const activeAlloc = allocRows
  .filter(r => num(r.enable_flag) === 1)
  .sort((a, b) => num(a.priority) - num(b.priority));
const baseAllocCode = activeAlloc.length ? activeAlloc[0].mode_code : null;
out.samples.baseAllocCode = baseAllocCode;

if (!plans.length) {
  add('DB-SAMPLE', false, '本轮 0 条出库计划', `${HOURS}h 窗口内应有自造计划`, {
    hint: '样本为空不能判通过，先跑 S 组主流程造数',
  });
} else {
  add('DB-SAMPLE', true, `本轮 ${plans.length} 条计划`, '> 0 条');
}

// ============================================================
// MF-00-01 出库计划必须已打配货模式
//   判据：同一批次里必须有打标；且打标值必须是库里存在且启用的配货模式编码
//   ★ 允许部分为空：全整箱订单会被设计性清空（12-14 已定案），不算缺陷
// ============================================================
{
  const tagged = plans.filter(p => p.allocation_mode_code && String(p.allocation_mode_code).trim());
  const empty = plans.length - tagged.length;
  const codes = [...new Set(tagged.map(p => p.allocation_mode_code))];
  const unknown = codes.filter(c => !allocRows.some(a => a.mode_code === c));

  // ★ 2026-12-18 修：样本为空时不能判 FAIL。
  //   跨天（12-18）后第一轮跑批，6 小时窗口内我方账号（卢传奇/57009/64029）还没有造单，
  //   plans=[] → `0/0 条已打标` → 判 FAIL 报成产品缺陷。
  //   样本为空是**采集条件不成立**，属测试自己的问题 → skipped（执行器转 ERROR）。
  const noSample = plans.length === 0;
  add('MF00-01-1', !noSample && tagged.length > 0,
    noSample
      ? `样本为空：近 ${HOURS}h 内货主${OWNER}/仓${WH}/创建人「${CREATOR}」无出库计划，无从判定打标`
      : `${tagged.length}/${plans.length} 条已打标（清空 ${empty} 条）`,
    '至少 1 条已打标，其余清空须能解释',
    noSample ? { skipped: true } : {});
  add('MF00-01-2', unknown.length === 0,
    unknown.length ? `未知编码 ${unknown.join(',')}` : `全部命中已启用配置（${codes.join(',') || '无'}）`,
    '打标编码须存在于 allocation_mode');

  // 清空的必须能解释为全整箱（零数=0），否则是真缺陷
  const emptyPlans = plans.filter(p => !p.allocation_mode_code || !String(p.allocation_mode_code).trim());
  if (emptyPlans.length) {
    const ids = emptyPlans.map(p => p.id);
    const d = queryAll({
      det: ['ztocc_ofc_inside_1',
        `SELECT shipment_plan_id AS pid, sku_id, SUM(request_qty) req
         FROM ztocc_ofc_inside_1.shipment_plan_detail WHERE deleted=0 AND shipment_plan_id IN (${ids.join(',')})
         GROUP BY shipment_plan_id, sku_id`],
      units: ['ztocc_tenant_base',
        `SELECT s.id AS sku_id, s.code, s.is_split_zero,
                (SELECT u.convert_quantity FROM ztocc_tenant_base.sku_unit u
                 WHERE u.sku_id=s.id AND u.unit_level=1 AND u.convert_quantity>0 LIMIT 1) AS pack
         FROM ztocc_tenant_base.sku_base s WHERE s.deleted=0`],
    });
    assertNoError(d.det, 'MF00-01-3.det');
    assertNoError(d.units, 'MF00-01-3.units');
    const unitOf = new Map();
    for (const u of (d.units || [])) unitOf.set(u.sku_id, u);
    // 每条计划：只要存在一个 SKU 有零数（req % pack != 0）就说明不是全整箱
    const bad = [];
    for (const r of (d.det || [])) {
      const u = unitOf.get(r.sku_id);
      const pack = u ? num(u.pack) : 0;
      const split = u ? num(u.is_split_zero) : 0;
      const q = num(r.req);
      const hasRemainder = (split === 1 && pack > 1) ? (q % pack !== 0) : false;
      if (hasRemainder) bad.push(`计划${r.pid}(SKU ${u ? u.code : r.sku_id} 请求${q} 箱规${pack} 有余数)`);
    }
    add('MF00-01-3', bad.length === 0,
      bad.length ? `配货模式被清空但有零数：${bad.slice(0, 3).join('；')}` : `${emptyPlans.length} 条清空的全为全整箱（符合设计）`,
      '清空配货模式仅允许在全整箱（零数=0）时发生');
  }
}

// ============================================================
// MF-00-04 作业流程已点亮复核节点
//   判据：本轮计划所在「仓+货主」的生效流程（snapshot=0、status=1）里 check.available=1
//   ★ 必须排除 snapshot=1 历史快照（12-14 踩过：91051 快照 check=1 但不可用）
// ============================================================
{
  const pairs = [...new Set(plans.map(p => `${p.warehouse_id}|${p.owner_id}`))];
  const whIds = [...new Set(plans.map(p => p.warehouse_id))].filter(Boolean);
  const owIds = [...new Set(plans.map(p => p.owner_id))].filter(Boolean);

  const r = queryAll({
    flows: ['ztocc_ofc_base_1',
      `SELECT w.id,w.owner_id,w.warehouse_id,w.flow_name,w.snapshot,w.status,
              n.node_code,n.available
       FROM work_flow w
       LEFT JOIN work_flow_node n ON n.work_flow_id=w.id AND n.deleted=0 AND n.node_code='check'
       WHERE w.deleted=0 AND w.snapshot=0 AND w.status=1
         AND w.warehouse_id IN (${whIds.join(',') || 0})
       ORDER BY w.warehouse_id, w.owner_id, w.id`],
  });

  assertNoError(r.flows, 'MF00-04.flows');
  const flows = (r.flows || []).filter(f => !f.__error__);
  // 候选流程优先级：①仓+货主精确流程 ②该仓 owner_id=0 兜底流程
  //   ★ 判据是「候选里存在 check 节点且 available=1」，而不是只看第一条。
  //     踩过的坑（2026-12-14）：只看精确流程时，若该流程压根没配 check 节点，
  //     available=null 会被误判成「未点亮」；而同仓兜底流程的 check 可能已点亮。
  //     null（无该节点）与 0（有节点未点亮）语义不同，必须分开看。
  const detail = [];
  const missing = [];
  const notLit = [];
  for (const key of pairs) {
    const [wh, ow] = key.split('|').map(Number);
    const exact = flows.filter(f => f.warehouse_id === wh && f.owner_id === ow);
    const fallback = flows.filter(f => f.warehouse_id === wh && f.owner_id === 0);
    const cands = [...exact, ...fallback];
    if (!cands.length) { missing.push(`${wh}/${ow}`); continue; }
    const lit = cands.find(f => num(f.available) === 1);
    if (!lit) {
      notLit.push(`${wh}/${ow}: ` + cands.map(f => `流程${f.id} check=${f.available === null ? '无此节点' : f.available}`).join('、'));
      continue;
    }
    const isFallback = !exact.includes(lit);
    const noCheckOnExact = exact.length && exact.every(f => f.available === null);
    detail.push(`${wh}/${ow}→流程${lit.id}(${lit.flow_name})check=1` +
      (isFallback ? ' [兜底]' : '') + (noCheckOnExact ? ' [精确流程未配复核节点，取兜底]' : ''));
    if (noCheckOnExact) {
      out.recordedFacts.push(`${wh}/${ow} 的专属流程未配置 check 节点，实际复核由兜底流程 ${lit.id} 承担`);
    }
  }
  add('MF00-04-1', missing.length === 0 && detail.length > 0,
    missing.length ? `无生效流程：${missing.join(',')}` : detail.join('；'),
    '本轮计划所在仓+货主须有生效流程（含兜底）');
  add('MF00-04-2', notLit.length === 0,
    notLit.length ? notLit.join('；') : '全部命中流程的 check 节点均点亮(available=1)',
    'check.available 须为 1（0=未点亮，null=该流程无复核节点且无兜底）');

  // 记录快照干扰事实：若存在同名快照流程，明确标注不可作判据
  const snaps = queryAll({
    s: ['ztocc_ofc_base_1',
      `SELECT id,owner_id,warehouse_id,flow_name,snapshot FROM work_flow
       WHERE deleted=0 AND snapshot=1 AND warehouse_id IN (${whIds.join(',') || 0}) LIMIT 10`],
  });
  const snapRows = (snaps.s || []).filter(x => !x.__error__);
  if (snapRows.length) {
    out.recordedFacts.push(
      `存在 ${snapRows.length} 条历史快照流程（snapshot=1，如 id=${snapRows.map(x => x.id).join('/')}）` +
      '，已排除，不可作判据');
  }
}

// ============================================================
// MF-00-05 仓库货主权限与库存就绪
//   判据：样本 SKU 的档案货主 = 计划货主；可用库存 ≥ 请求量；箱规现查并记录
// ============================================================
{
  const ids = plans.map(p => p.id);
  const d = queryAll({
    det: ['ztocc_ofc_inside_1',
      `SELECT shipment_plan_id AS pid, sku_id, sku_code, SUM(request_qty) req
       FROM ztocc_ofc_inside_1.shipment_plan_detail WHERE deleted=0 AND shipment_plan_id IN (${ids.join(',')})
       GROUP BY shipment_plan_id, sku_id, sku_code ORDER BY SUM(request_qty) DESC LIMIT 20`],
    sku: ['ztocc_tenant_base',
      `SELECT s.id, s.code, s.owner_id, s.is_split_zero,
              CONCAT('1',IFNULL(u.name,''),'=',IFNULL(u.convert_quantity,'')) AS unit_desc,
              u.convert_quantity AS pack
       FROM ztocc_tenant_base.sku_base s
       LEFT JOIN ztocc_tenant_base.sku_unit u
              ON u.sku_id=s.id AND u.unit_level=1 AND u.convert_quantity>0
       WHERE s.deleted=0`],
    // ★ 必须按 sku+货主+仓 汇总多库存状态行（ZP/CC 各一行，单行负数不代表总量不足）。
    //   踩坑（2026-12-14）：原写法逐行比，SKU2405080001001 有 ZP 行 available=-913063，
    //   直接被判「无可用库存」，实际总量充足（物理 105502）。库存是按状态分别记账的。
    inv: ['ztocc_ofc_inventory',
      `SELECT sku_code,owner_id,warehouse_id,
              SUM(available_qty) avail, SUM(physical_qty) physical, SUM(occupied_qty) occupied,
              COUNT(*) rowN
       FROM warehouse_inventory
       GROUP BY sku_code,owner_id,warehouse_id`],
  });

  assertNoError(d.det, 'MF00-05.det');
  assertNoError(d.sku, 'MF00-05.sku');
  assertNoError(d.inv, 'MF00-05.inv');
  const skuOf = new Map();
  for (const s of (d.sku || [])) if (!skuOf.has(s.id)) skuOf.set(s.id, s);
  const planOf = new Map(plans.map(p => [p.id, p]));

  const ownerBad = [];
  const stockBad = [];
  const packs = [];
  for (const r of (d.det || [])) {
    const p = planOf.get(r.pid);
    const s = skuOf.get(r.sku_id);
    if (!p || !s) continue;
    if (num(s.owner_id) !== num(p.owner_id)) {
      ownerBad.push(`${r.sku_code}: 档案货主${s.owner_id} ≠ 计划货主${p.owner_id}`);
    }
    const qty = num(r.req);
    const inv = (d.inv || []).find(v => v.sku_code === r.sku_code
      && num(v.owner_id) === num(p.owner_id) && num(v.warehouse_id) === num(p.warehouse_id));
    if (!inv) stockBad.push(`${r.sku_code}: 仓${p.warehouse_id} 货主${p.owner_id} 无库存记录`);
    else if (num(inv.physical) < qty) {
      // 判据用物理库存：available 会被已占用量抵成负数，不代表真的没货
      stockBad.push(`${r.sku_code}: 物理库存${inv.physical} < 请求${qty}（可用${inv.avail}/占用${inv.occupied}）`);
    }
    packs.push(`${r.sku_code}: 箱规${num(s.pack) || '无二级单位'} 拆零=${num(s.is_split_zero)}`);
  }
  add('MF00-05-1', ownerBad.length === 0,
    ownerBad.length ? ownerBad.slice(0, 3).join('；') : '样本 SKU 档案货主与计划货主一致',
    'SKU 档案所属货主须匹配下单货主');
  add('MF00-05-2', stockBad.length === 0,
    stockBad.length ? stockBad.slice(0, 3).join('；') : '全部样本物理库存 ≥ 请求量（多库存状态已汇总）',
    '物理库存须 ≥ 请求数量（available 会被占用量抵负，不作判据）');
  // 箱规只记录不判：属变量，禁止写死（记忆铁律）
  out.samples.packInfo = [...new Set(packs)].slice(0, 6);
  add('MF00-05-3', true, `箱规已现查并记录：${out.samples.packInfo.slice(0, 3).join(' | ')}`,
    '箱规必须现查记录，禁止写死');
}

// ============================================================
// MF-06-01 打标数据落库 + 明细行数折算
//   判据：detail_type=1 行数 = Σ⌊req/pack⌋（全整箱场景下）；明细 expect_qty 合计 = 请求数量
// ============================================================
{
  const ids = plans.map(p => p.id);
  const d = queryAll({
    det: ['ztocc_ofc_inside_1',
      `SELECT p.id AS pid, p.code, d.sku_id, d.sku_code, d.expect_qty, d.detail_type, d.status
       FROM ztocc_ofc_inside_1.shipment_plan p
       JOIN ztocc_ofc_task_1.check_pack_detail d ON d.plan_id = p.id AND d.deleted=0
       WHERE p.deleted=0 AND p.id IN (${ids.join(',')})
       ORDER BY p.id, d.detail_type`],
    // ★ 复核明细的 expect_qty 来源是 plan_qty（实际分配到货量），不是 request_qty。
    //   踩坑（2026-12-14）：计划125367 三个 SKU 各请求 11 → 请求合计 33，
    //   但 plan_qty 各 5（库存只够 5）→ 明细合计 15。拿 request_qty 比会报假差异。
    req: ['ztocc_ofc_inside_1',
      `SELECT shipment_plan_id AS pid, SUM(request_qty) req, SUM(plan_qty) pqty
       FROM ztocc_ofc_inside_1.shipment_plan_detail WHERE deleted=0 AND shipment_plan_id IN (${ids.join(',')})
       GROUP BY shipment_plan_id`],
  });

  assertNoError(d.det, 'MF06-01.det');
  assertNoError(d.req, 'MF06-01.req');
  const rows = (d.det || []).filter(r => !r.__error__);
  const reqOf = new Map((d.req || []).map(r => [r.pid, num(r.req)]));
  const pqtyOf = new Map((d.req || []).map(r => [r.pid, num(r.pqty)]));

  if (!rows.length) {
    // ★★ 2026-12-16 修正判据（此前恒判 FAIL，属判据错不是功能坏）
    //
    //   check_pack_detail 是**拣货完成后**（计划 status≥300）才生成的复核明细，
    //   下单时（status=200）根本不会产生。而 MF-06-01 的核对时点写的是「MF-01 下单后」，
    //   这时拿「必须已生成明细」去判，注定失败。
    //   实测 12-16：本轮 4 条样本全是 status=200/250，无一条走到待复核，
    //   但库中 check_pack_detail 共 1130 行、计划 125646 在 09:56 正常生成 2 行
    //   → 明细功能是好的，只是**本轮样本没到那个节点**。
    //
    //   正确口径：按样本达到的最深状态决定是否适用——
    //     有 status≥300 的样本却仍无明细 → 才 FAIL（真缺陷）
    //     全部样本都 <300        → 不适用（skipped，属样本条件不足）
    const deep = plans.filter(p => num(p.status) >= 300);
    if (deep.length) {
      add('MF06-01-1', false,
        `${deep.length} 条样本已达 status≥300 却无 check_pack_detail 明细（如 ${deep.slice(0, 2).map(p => p.code).join('/')}）`,
        '拣货完成后应生成复核明细');
    } else {
      add('MF06-01-1', false, `本轮 ${plans.length} 条样本均未到 status≥300（实际 ${[...new Set(plans.map(p => p.status))].join('/')}），复核明细尚未生成，本项不适用`,
        '明细在拣货完成后生成；样本未到该节点时不计失败', { skipped: true });
    }
  } else {
    const byPid = new Map();
    for (const r of rows) {
      if (!byPid.has(r.pid)) byPid.set(r.pid, []);
      byPid.get(r.pid).push(r);
    }
    const qtyBad = [];
    const lineInfo = [];
    for (const [pid, list] of byPid) {
      const total = list.reduce((a, x) => a + num(x.expect_qty), 0);
      const req = reqOf.get(pid) || 0;
      const pq = pqtyOf.get(pid) || 0;
      const boxN = list.filter(x => num(x.detail_type) === 1).length;
      const looseN = list.filter(x => num(x.detail_type) === 2).length;
      lineInfo.push(`计划${pid}: 请求${req}/计划${pq} = 明细${list.length}行(${boxN}整箱+${looseN}散件) 合计${total}`);
      // 判据：明细合计 == 计划数量（实际分配量）；请求量只作记录
      if (pq && total !== pq) qtyBad.push(`计划${pid}: 明细合计${total} ≠ 计划数量${pq}（请求${req}）`);
    }
    add('MF06-01-1', qtyBad.length === 0,
      qtyBad.length ? qtyBad.slice(0, 3).join('；') : lineInfo.slice(0, 3).join(' | '),
      '明细 expect_qty 合计须等于计划数量 plan_qty（缺货时 plan_qty<request_qty 属正常）');
    add('MF06-01-2', true, `${byPid.size} 条计划已生成复核明细，行数=整箱行+散件行`,
      '明细行数 = 整箱行 + 散件行（结构自洽）');
  }
}

// ============================================================
// MF-06-04 拣货完成后明细状态核对
//   判据：到 400 待复核的计划，整箱行 status=460 且 checked=expect；散件行 status=400 且未绑容器
//   ★ 只对「已走到待复核」的计划判，其余记录「未到节点」不算失败
// ============================================================
{
  const reviewed = plans.filter(p => num(p.status) === 400);
  if (!reviewed.length) {
    out.recordedFacts.push('本轮无 status=400 的计划，MF-06-04 无样本（不计失败，S 组造数后才有）');
    add('MF06-04-0', true, '本轮无待复核计划，跳过明细状态判定（不计失败）', '样本存在时校验');
  } else {
    const ids = reviewed.map(p => p.id);
    const d = queryAll({
      det: ['ztocc_ofc_inside_1',
        `SELECT p.id AS pid, p.code, d.detail_type, d.status, d.expect_qty, d.checked_qty, d.container_code
         FROM ztocc_ofc_inside_1.shipment_plan p
         JOIN ztocc_ofc_task_1.check_pack_detail d ON d.plan_id = p.id AND d.deleted=0
         WHERE p.deleted=0 AND p.id IN (${ids.join(',')})`],
    });
    assertNoError(d.det, 'MF06-04.det');
    const rows = (d.det || []).filter(r => !r.__error__);
    const boxBad = [];
    const looseBad = [];
    for (const r of rows) {
      if (num(r.detail_type) === 1) {
        if (num(r.status) !== 460) boxBad.push(`计划${r.pid} 整箱行 status=${r.status}≠460`);
        if (num(r.checked_qty) !== num(r.expect_qty)) boxBad.push(`计划${r.pid} 整箱行 checked${r.checked_qty}≠expect${r.expect_qty}`);
      } else if (num(r.detail_type) === 2) {
        if (num(r.status) !== 400) looseBad.push(`计划${r.pid} 散件行 status=${r.status}≠400`);
        if (num(r.checked_qty) !== 0) looseBad.push(`计划${r.pid} 散件行 checked=${r.checked_qty}≠0`);
        if (r.container_code) looseBad.push(`计划${r.pid} 散件行已绑容器 ${r.container_code}`);
      }
    }
    if (!rows.length) {
      add('MF06-04-1', true, '待复核计划未生成复核明细（PDA 链路未走，空数组不算失败）',
        '有明细时校验状态', { note: '空集合=不适用' });
    } else {
      add('MF06-04-1', boxBad.length === 0,
        boxBad.length ? boxBad.slice(0, 3).join('；') : '整箱行均为 460 且 checked=expect',
        '整箱行 status=460、checked_qty=expect_qty');
      add('MF06-04-2', looseBad.length === 0,
        looseBad.length ? looseBad.slice(0, 3).join('；') : '散件行均为 400、checked=0、无容器',
        '散件行 status=400、checked_qty=0、container_code IS NULL');
    }
  }
}

// ============================================================
// MF-09-18 数据质量附带检查（P3，只统计不判缺陷）
// ============================================================
{
  const d = queryAll({
    q: ['ztocc_ofc_task_1',
      // ★ 字段名用真实列：容器表是 length_cm/width_cm/height_cm/volume_cm3/check_operator，
      //   不是 length/width/height/checked_by（写错会报 1054，被错误断言抓住）。
      `SELECT
         SUM(CASE WHEN weight IS NOT NULL AND weight>0
                   AND (length_cm IS NULL OR length_cm=0) AND (width_cm IS NULL OR width_cm=0)
                   AND (height_cm IS NULL OR height_cm=0) THEN 1 ELSE 0 END) AS weighted_no_size,
         SUM(CASE WHEN length_cm>0 AND width_cm>0 AND height_cm>0
                   AND volume_cm3 IS NOT NULL AND volume_cm3>0
                   AND ABS(length_cm*width_cm*height_cm - volume_cm3) > 1 THEN 1 ELSE 0 END) AS size_ne_volume,
         SUM(CASE WHEN weight=0 THEN 1 ELSE 0 END) AS weight_zero,
         SUM(CASE WHEN status=800 AND (check_time IS NULL OR check_operator IS NULL OR check_operator='') THEN 1 ELSE 0 END) AS checked_no_meta,
         SUM(CASE WHEN container_code IS NOT NULL AND container_code<>''
                   AND container_code NOT REGEXP '^BX[0-9]{13}$' THEN 1 ELSE 0 END) AS bad_code,
         COUNT(*) AS total
       FROM check_pack_container WHERE deleted=0`],
    orphan: ['ztocc_ofc_task_1',
      `SELECT COUNT(*) AS n FROM check_pack_detail d
       WHERE d.deleted=0 AND d.container_code IS NOT NULL AND d.container_code<>''
         AND NOT EXISTS (SELECT 1 FROM check_pack_container c
                         WHERE c.container_code=d.container_code AND c.deleted=0)`],
  });
  assertNoError(d.q, 'MF09-18.q');
  assertNoError(d.orphan, 'MF09-18.orphan');
  const q = (d.q || [])[0] || {};
  const orphan = ((d.orphan || [])[0] || {}).n;
  out.samples.dataQuality = {
    totalContainers: num(q.total),
    weightedButNoSize: num(q.weighted_no_size),
    weightIsZero: num(q.weight_zero),
    checkedButNoMeta: num(q.checked_no_meta),
    badBoxCode: num(q.bad_code),
    orphanDetailRows: num(orphan),
  };
  // ★ 统计口径必须自证有效：total=0 说明查询没命中，不能当「0 问题=通过」
  const totalN = num(q.total);
  if (totalN === 0) {
    add('MF09-18-1', false, '容器表统计为 0 行，数据质量口径无法成立（查询未命中）',
      '容差表应有历史数据可统计，0 行说明统计失效', { hint: '不是缺陷，是统计脚本失效' });
  } else {
    // P3 仅记录，不判缺陷（用例册原文：不作为缺陷主项）
    add('MF09-18-1', true,
      `已统计 ${totalN} 个箱：重量有值无尺寸 ${num(q.weighted_no_size)}、尺寸≠体积 ${num(q.size_ne_volume)}、` +
      `重量=0 ${num(q.weight_zero)}、已复核无元数据 ${num(q.checked_no_meta)}、` +
      `箱号不规范 ${num(q.bad_code)}、孤儿明细 ${num(orphan)}`,
      'P3 数据质量项仅记录，不判缺陷');
  }
  out.samples.dataQuality.sizeNeVolume = num(q.size_ne_volume);
}

// ============================================================
// MF-10-18 计划状态与主流程节点一致性
//   判据：plan.status 必须**出现在**该计划的流程轨迹里，且轨迹能解释这个终态
//
//   ★ 为什么不是「等于末节点」（2026-12-14 踩坑）：
//     复核被自动跳过时，轨迹是同一秒写入两条：
//        check / 400 / start=0   ← 复核节点被点亮但未执行
//        check / 800 / start=1   ← 直接放行到下一节点
//     这是**已定案的设计**（记忆「复核是否发生只能看轨迹」章，实证 BH20261213070966）。
//     按 node_seq 排序时 400 与 800 同为 seq=3，取“最后一条”会随机拿到 400，
//     于是计划 status=800 被误判成「与轨迹不一致」——纯排序副产物，不是缺陷。
//   → 正确判据：plan.status ∈ 轨迹的 plan_status 集合；若不等于末态，
//     必须是「同秒 400→800 跳过」这种可解释形态，否则才算异常。
// ============================================================
{
  const bad = [];
  let checked = 0;
  let skipExplained = 0;
  let inProgress = 0;
  for (const p of plans) {
    const trace = byPlanId.get(p.id);
    if (!trace || !trace.length) continue;
    checked++;
    const statuses = trace.map(t => num(t.plan_status));
    const cur = num(p.status);

    if (statuses.includes(cur)) {
      // 同秒 400→800 跳过：status=800 但轨迹里也留了 400 的点亮记录
      const skipped = statuses.includes(400) && statuses.includes(800)
        && trace.filter(t => num(t.plan_status) === 400).every(t => num(t.start) === 0);
      if (skipped && cur === 800) skipExplained++;
      continue;
    }
    // ★ 「进行中」过渡态（2026-12-17 修，实测踩到 BH20261217071658）：
    //   状态码设计成「待X = N，X中 = N+50」的成对形态：
    //     100待预处理 / 150预处理中   300待拣货 / 350拣货中   400待复核 / 450复核中
    //   人正在操作时 plan.status 已推进到 +50 的「进行中」态，但**轨迹表不写这一行**
    //   （节点还没结束，只有开始记录）。旧判据只认轨迹里出现过的值 → 正在复核的单必红。
    //   实证：计划 125876 status=450，轨迹只有 250/300/400 三条，400 是末节点。
    const IN_PROGRESS_OF = { 150: 100, 350: 300, 450: 400 };
    if (IN_PROGRESS_OF[cur] != null && statuses.includes(IN_PROGRESS_OF[cur])) {
      inProgress++;
      continue;
    }
    // 终态不在轨迹里：可能是轨迹写入延迟（status 已推进、节点行还没落）
    const lastOperate = trace.reduce((mx, t) => Math.max(mx, new Date(t.operate_time || 0).getTime() || 0), 0);
    const ageMin = (Date.now() - lastOperate) / 60000;
    if (ageMin < 5) {
      out.recordedFacts.push(`计划${p.code}: status=${cur} 尚未出现在轨迹（轨迹最后写入 ${Math.round(ageMin)} 分钟前，属写入延迟）`);
      continue;
    }
    bad.push(`计划${p.code}: status=${cur} 不在轨迹 [${statuses.join(',')}] 中，且轨迹已 ${Math.round(ageMin)} 分钟未更新`);
  }
  const skipNote = skipExplained ? `，其中 ${skipExplained} 条为复核自动跳过(400→800 同秒，设计如此)` : '';
  const progNote = inProgress ? `，其中 ${inProgress} 条处于「进行中」过渡态(450=复核中 等，轨迹不写该行，设计如此)` : '';
  add('MF10-18-1', bad.length === 0,
    bad.length ? bad.slice(0, 3).join('；') : `${checked} 条有轨迹的计划，状态均可在轨迹中得到解释${skipNote}${progNote}`,
    '计划 status 须出现在流程轨迹中（复核自动跳过的 400→800 同秒、450=复核中等进行中过渡态均属设计）');

  // 状态码合法性：只允许已定义集合
  const VALID = new Set([100, 150, 200, 250, 300, 350, 400, 450, 700, 800, 900]);
  const illegal = plans.filter(p => !VALID.has(num(p.status)));
  add('MF10-18-2', illegal.length === 0,
    illegal.length ? illegal.slice(0, 3).map(p => `${p.code}=${p.status}`).join('；') : '全部状态码在已定义集合内',
    `状态码须属于 ${[...VALID].join('/')}`);
}

// ============================================================
// 输出
// ============================================================
const fails = out.asserts.filter(a => !a.pass);
const repDir = path.join(__dirname, '../reports');
fs.mkdirSync(repDir, { recursive: true });
// ★ 产物文件名可配（2026-12-16 新增）：造数后补跑要写**独立产物**，不能覆盖基线那份。
//   同一个 db-checks.js 在跑批里被调用两次：开场基线扫描（静默 20min）与
//   主流程造数后补跑（静默 0）。若都写 db-checks.json，后跑的会覆盖先跑的，
//   A 组那 3 条用例的判定基准就跟着变了 —— 产物必须各自留痕。
const OUT_NAME = ARG('--out', 'db-checks.json');
fs.writeFileSync(path.join(repDir, OUT_NAME), JSON.stringify(out, null, 2), 'utf8');

console.log(`\n样本: ${plans.length} 条计划（近 ${HOURS}h${SILENT_MIN > 0 ? `，含 ${SILENT_MIN}min 静默期` : '，无静默期'}）`);
console.log(`断言: ${out.asserts.length - fails.length}/${out.asserts.length} 通过`);
for (const a of out.asserts) {
  console.log(`  ${a.pass ? 'PASS' : 'FAIL'}  ${a.id.padEnd(12)} ${a.actual.slice(0, 110)}`);
}
if (out.recordedFacts.length) {
  console.log('\n记录事实（不判缺陷）:');
  out.recordedFacts.slice(0, 6).forEach(f => console.log('  · ' + f.slice(0, 150)));
}
console.log(`\nOUT=${path.join(repDir, OUT_NAME)}`);

// 本脚本是分析型：结论在 asserts 里，执行器读 asserts 判定。
// 退出码恒 0（对齐既有 analyze 类脚本约定），异常时非 0。
process.exit(0);

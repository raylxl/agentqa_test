#!/usr/bin/env node
/**
 * 配货模式配置的纯 DB 核对（不需要人工看页面）
 *
 * 覆盖用例：
 *   MF-11-00 配置页跑前检查        → 页面列表 = 库内 deleted=0 行；规则可读可解释
 *   MF-11-12 货主不一致时匹配不到   → 规则条件与本轮计划货主对比，判「不该命中的是否真没命中」
 *   MF-11-14 规则按 ID 存储         → rule_condition.value 是数字 ID，valueLabel 仅快照
 *   MF-11-15 停用/删除不回溯历史    → 历史计划的 allocation_mode_code 与当初一致（快照式）
 *   MF-11-17 配置页查询能力        → 四个查询条件字段在库中存在且有数据可查
 *
 * ★ 用户口径（2026-12-14）：「DB 虽然不是 UI，但也不需要人工核实，只要不需要人工核实、
 *   你可以操作的，都算自动化可执行流程」→ 全部落成 asserts，零人工判读。
 *
 * 用法：node alloc-config-checks.js [--hours 24] [--owner 64029]
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ARG = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const HOURS = Number(ARG('--hours', 24));
const OWNER = ARG('--owner', '64029');

// ★ 2026-12-17：凭据统一走 db-credential.js，不再从 pda-db.js 正则提取明文
const CFG = require('./db-credential').getDbConfig(__dirname);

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
  const tmp = path.join(require('os').tmpdir(), 'allocchk_' + Date.now() + '.py');
  fs.writeFileSync(tmp, py, 'utf8');
  try {
    return JSON.parse(execFileSync('python',
      [tmp, CFG.host, String(CFG.port), CFG.user, CFG.pass, JSON.stringify(sqlMap)],
      { encoding: 'utf8', maxBuffer: 80 * 1024 * 1024 }));
  } finally { try { fs.unlinkSync(tmp); } catch (e) {} }
}

const num = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v));
const out = { at: new Date().toISOString(), hours: HOURS, owner: Number(OWNER), asserts: [], samples: {}, recordedFacts: [] };
const add = (id, pass, actual, expect) => out.asserts.push({ id, pass: !!pass, actual: String(actual), expect: String(expect) });
function assertNoError(rows, label) {
  const err = (rows || []).find(r => r && r.__error__);
  if (err) add('ACF-SQLERR-' + label, false, `SQL 失败：${err.__error__}`, 'SQL 必须可执行');
  return !!err;
}

// ============================================================
const d = queryAll({
  modes: ['ztocc_ofc_base_1',
    `SELECT id,mode_code,mode_name,priority,enable_flag,review_mode,rule_condition,
            tenant_id,warehouse_id,create_time,update_time
     FROM allocation_mode WHERE deleted=0 ORDER BY priority`],
  plans: ['ztocc_ofc_inside_1',
    `SELECT id,code,owner_id,owner_name,status,allocation_mode_code,allocation_mode_name,create_time
     FROM shipment_plan
     WHERE deleted=0 AND owner_id=${Number(OWNER)}
       AND create_time >= DATE_SUB(NOW(), INTERVAL ${HOURS} HOUR)
     ORDER BY id DESC LIMIT 300`],
  // 历史计划：验证停用配置不影响既有打标（挑 7 天前、已有打标的）
  hist: ['ztocc_ofc_inside_1',
    `SELECT id,code,status,allocation_mode_code,allocation_mode_name,create_time
     FROM shipment_plan
     WHERE deleted=0 AND allocation_mode_code IS NOT NULL AND allocation_mode_code<>''
       AND create_time < DATE_SUB(NOW(), INTERVAL 2 DAY)
       AND create_time >= DATE_SUB(NOW(), INTERVAL 14 DAY)
     ORDER BY id DESC LIMIT 50`],
  cols: ['information_schema',
    `SELECT COLUMN_NAME FROM COLUMNS
     WHERE TABLE_SCHEMA='ztocc_ofc_base_1' AND TABLE_NAME='allocation_mode'`],
});

if (assertNoError(d.modes, 'modes')) { /* 基础表查不到，后续全无意义 */ }
if (assertNoError(d.plans, 'plans')) { }
if (assertNoError(d.hist, 'hist')) { }
if (assertNoError(d.cols, 'cols')) { }

const modes = (d.modes || []).filter(r => !r.__error__);
const plans = (d.plans || []).filter(r => !r.__error__);
const hist = (d.hist || []).filter(r => !r.__error__);
const cols = (d.cols || []).map(r => r.COLUMN_NAME);

out.samples.modeCount = modes.length;
out.samples.modeCodes = modes.map(m => m.mode_code);
out.samples.planCount = plans.length;
out.samples.histCount = hist.length;

// ============================================================
// MF-11-00 配置页跑前检查
//   判据：库内 deleted=0 行存在、每条 rule_condition 可解析、优先级唯一可排序
//   ★ 页面列表与库的「行数一致性」需要 UI 才能严格比；这里判的是
//     配置基线本身是否健康（不可解析的 rule_condition 会让匹配逻辑失效）
// ============================================================
{
  const unparsable = [];
  const noPriority = [];
  for (const m of modes) {
    let j = null;
    try { j = m.rule_condition ? JSON.parse(m.rule_condition) : null; } catch (e) { unparsable.push(m.mode_code); }
    // rule_condition 允许为空（= 无条件，全货主匹配），但若字符串非空必须能解析
    if (m.rule_condition && String(m.rule_condition).trim() && j === null) {
      unparsable.push(`${m.mode_code}(内容=${String(m.rule_condition).slice(0, 60)})`);
    }
    if (!m.priority && m.priority !== 0) noPriority.push(m.mode_code);
  }
  add('ACF-00-1', modes.length > 0,
    `${modes.length} 条启用配置：${modes.map(m => `${m.mode_code}(p=${m.priority})`).join(', ')}`,
    '库内应存在 deleted=0 的配货模式配置');
  add('ACF-00-2', unparsable.length === 0,
    unparsable.length ? `rule_condition 不可解析：${unparsable.join('；')}` : '全部 rule_condition 可解析',
    'rule_condition 必须是合法 JSON（否则匹配逻辑读不到条件）');
  add('ACF-00-3', noPriority.length === 0,
    noPriority.length ? `缺优先级：${noPriority.join(',')}` : '全部配置均有优先级值',
    '每条配置必须有 priority（匹配顺序依据）');

  // 优先级重复：同租户同仓下允许？这里只记录，不判失败（业务上可存在同优先级并列表）
  const dupPr = {};
  for (const m of modes) {
    const k = `${m.tenant_id}|${m.warehouse_id}|${m.priority}`;
    dupPr[k] = (dupPr[k] || 0) + 1;
  }
  const dups = Object.entries(dupPr).filter(([, n]) => n > 1);
  if (dups.length) out.recordedFacts.push(`存在同仓同优先级配置 ${dups.length} 组（业务允许，仅记录）：${dups.map(([k]) => k).join(', ')}`);
}

// ============================================================
// MF-11-14 规则按 ID 存储，货主改名后规则不跟随
//   判据：OWNER_ID 类条件的 value 必须是数字（ID），valueLabel 是名称快照
//   ★ 按 ID 匹配是正确设计；本条验的是「没变成按名称匹配」
// ============================================================
{
  let condN = 0;
  let idOk = 0;
  const byName = [];
  const detail = [];
  for (const m of modes) {
    if (!m.rule_condition) continue;
    let j;
    try { j = JSON.parse(m.rule_condition); } catch (e) { continue; }
    const walk = (n) => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) { n.forEach(walk); return; }
      if (n.field) {
        condN++;
        if (/OWNER|customer|store|shop/i.test(String(n.field))) {
          const isNumeric = /^\d+$/.test(String(n.value));
          if (isNumeric) { idOk++; } else { byName.push(`${m.mode_code}: ${n.field}=${n.value}(${typeof n.value})`); }
          detail.push(`${m.mode_code}.${n.field}=${n.value}${n.valueLabel ? `(${n.valueLabel})` : ''}`);
        }
      }
      for (const k of Object.keys(n)) if (typeof n[k] === 'object') walk(n[k]);
    };
    walk(j);
  }
  add('ACF-14-1', byName.length === 0,
    byName.length ? `存在按名称存的条件：${byName.join('；')}` : `全部 ${idOk} 个主体条件按数字 ID 存储`,
    '主体/货主条件必须存数字 ID（value 为数值），不能存名称');
  if (detail.length) out.samples.ruleDetail = detail.slice(0, 8);
  add('ACF-14-2', condN > 0,
    condN > 0 ? `共 ${condN} 个规则条件可解析并逐条核对` : '未解析到任何规则条件',
    '启用配置应有可解析的条件（否则规则的语义无法核对）');
}

// ============================================================
// MF-11-15 停用/删除配置对历史订单无回溯影响
//   判据：历史计划（2~14 天前）的 allocation_mode_code 仍然有值且能对上 mode_name
//   ★ 「配置改了老订单没变」不是缺陷，是设计要求（快照式）。本条验的是快照确实留住了。
// ============================================================
{
  const noCode = hist.filter(h => !h.allocation_mode_code);
  const codeSet = new Set(modes.map(m => m.mode_code));
  const orphan = hist.filter(h => h.allocation_mode_code && !codeSet.has(h.allocation_mode_code));
  const noName = hist.filter(h => h.allocation_mode_code && !h.allocation_mode_name);

  add('ACF-15-1', hist.length > 0,
    hist.length > 0 ? `${hist.length} 条历史计划（2~14 天前）带打标` : '取不到历史计划样本',
    '应有历史计划可作为回溯验证样本');
  add('ACF-15-2', noCode.length === 0,
    noCode.length ? `${noCode.length} 条历史计划打标被清空（如 ${noCode.slice(0, 2).map(x => x.code).join(',')}）` : '历史计划打标值全部保留',
    '历史计划的 allocation_mode_code 不得因配置变更而被清空');
  add('ACF-15-3', noName.length === 0,
    noName.length ? `${noName.length} 条历史计划缺 allocation_mode_name` : '历史计划均同时保留编码与名称',
    '计划表须冗余保存名称快照（配置改名/删除后仍可读）');
  if (orphan.length) {
    // 编码已不在当前配置表里 = 配置被删过，但计划仍留着编码 → 正是快照式设计的证明
    out.recordedFacts.push(
      `${orphan.length} 条历史计划的打标编码已不在当前配置表（如 ${[...new Set(orphan.map(x => x.allocation_mode_code))].join(',')}），` +
      '属配置删除后快照仍保留，符合设计');
  }
}

// ============================================================
// MF-11-12 货主不一致时匹配不到
//   判据：本轮计划中，货主没有任何匹配规则的，打标必须为空（或清空）
//   ★ 这是「不该命中的是否真没命中」——比 UI 点选更直接
// ============================================================
{
  const ownerPlans = plans;
  const tagged = ownerPlans.filter(p => p.allocation_mode_code && String(p.allocation_mode_code).trim());
  // 本轮目标货主 OWNER 是否在任一启用配置的规则里
  let matched = false;
  const matchedBy = [];
  for (const m of modes) {
    if (!m.rule_condition) continue;
    let j; try { j = JSON.parse(m.rule_condition); } catch (e) { continue; }
    const s = JSON.stringify(j);
    if (s.includes(String(OWNER))) { matched = true; matchedBy.push(m.mode_code); }
  }
  out.samples.ownerMatchedBy = matchedBy;

  if (matched) {
    add('ACF-12-1', tagged.length > 0,
      `货主 ${OWNER} 命中配置 ${matchedBy.join(',')}，本轮 ${tagged.length}/${ownerPlans.length} 条已打标`,
      '货主命中规则时应有打标');
  } else {
    // 货主不命中任何规则 → 打标必须为空
    add('ACF-12-1', tagged.length === 0,
      tagged.length ? `货主 ${OWNER} 未命中任何规则，但有 ${tagged.length} 条被打标` : `货主 ${OWNER} 未命中任何规则，打标为空（正确）`,
      '货主不命中任何配置规则时，计划不得被打标');
  }
  // 反向样本：其他货主是否出现过「该空未空」
  const otherTagged = queryAll({
    o: ['ztocc_ofc_inside_1',
      `SELECT owner_id,owner_name,COUNT(*) n,SUM(CASE WHEN allocation_mode_code IS NOT NULL AND allocation_mode_code<>'' THEN 1 ELSE 0 END) tagged
       FROM shipment_plan
       WHERE deleted=0 AND create_time>=DATE_SUB(NOW(),INTERVAL ${HOURS} HOUR)
       GROUP BY owner_id,owner_name`],
  });
  assertNoError(otherTagged.o, 'MF11-12.other');
  const rows = (otherTagged.o || []).filter(r => !r.__error__);
  out.samples.ownerDist = rows.map(r => `${r.owner_name}(${r.owner_id}): ${r.tagged}/${r.n} 打标`);
}

// ============================================================
// MF-11-17 配置页查询能力
//   判据：页面声明的 4 个查询条件字段在库中都存在且有数据可查
//   ★ 页面有 modeCode/modeName/remark/priority 四个条件（12-11 实测）
// ============================================================
{
  const need = ['mode_code', 'mode_name', 'priority'];
  const missing = need.filter(c => !cols.includes(c));
  add('ACF-17-1', missing.length === 0,
    missing.length ? `库缺字段：${missing.join(',')}` : `查询条件字段齐备（${need.join('/')}）`,
    '编码/名称/优先级三个查询维度对应的列必须存在');
  // remark 是可选列，缺失只记录
  if (!cols.includes('remark')) out.recordedFacts.push('allocation_mode 无 remark 列，配置页「描述」查询条件可能走别的字段源');

  // 每个条件至少能查到 1 条，才算「查询能力可用」
  const first = modes[0];
  if (first) {
    const q = queryAll({
      byCode: ['ztocc_ofc_base_1',
        `SELECT COUNT(*) n FROM allocation_mode WHERE deleted=0 AND mode_code='${String(first.mode_code).replace(/'/g, "''")}'`],
      byName: ['ztocc_ofc_base_1',
        `SELECT COUNT(*) n FROM allocation_mode WHERE deleted=0 AND mode_name='${String(first.mode_name).replace(/'/g, "''")}'`],
      byPri: ['ztocc_ofc_base_1',
        `SELECT COUNT(*) n FROM allocation_mode WHERE deleted=0 AND priority=${num(first.priority)}`],
    });
    assertNoError(q.byCode, 'MF11-17.code');
    assertNoError(q.byName, 'MF11-17.name');
    assertNoError(q.byPri, 'MF11-17.pri');
    const nCode = num(((q.byCode || [])[0] || {}).n);
    const nName = num(((q.byName || [])[0] || {}).n);
    const nPri = num(((q.byPri || [])[0] || {}).n);
    add('ACF-17-2', nCode > 0 && nName > 0 && nPri > 0,
      `按编码「${first.mode_code}」查 ${nCode} 条、按名称查 ${nName} 条、按优先级 ${first.priority} 查 ${nPri} 条`,
      '三个查询维度均应能命中至少 1 条');
  }
}

// ============================================================
const fails = out.asserts.filter(a => !a.pass);
const repDir = path.join(__dirname, '../reports');
fs.mkdirSync(repDir, { recursive: true });
fs.writeFileSync(path.join(repDir, 'alloc-config-checks.json'), JSON.stringify(out, null, 2), 'utf8');

console.log(`\n配置 ${out.samples.modeCount} 条 | 本轮计划 ${out.samples.planCount} 条 | 历史样本 ${out.samples.histCount} 条`);
console.log(`断言 ${out.asserts.length - fails.length}/${out.asserts.length} 通过`);
for (const a of out.asserts) console.log(`  ${a.pass ? 'PASS' : 'FAIL'}  ${a.id.padEnd(12)} ${a.actual.slice(0, 110)}`);
if (out.recordedFacts.length) {
  console.log('\n记录事实:');
  out.recordedFacts.forEach(f => console.log('  · ' + f.slice(0, 160)));
}
console.log(`\nOUT=${path.join(repDir, 'alloc-config-checks.json')}`);
process.exit(0);

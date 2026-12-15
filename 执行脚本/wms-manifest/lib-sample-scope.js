/**
 * 样本范围过滤（2026-12-15）
 *
 * 背景：接口快照 api-plan-full.json / api-plan-all.json 是「不带创建人条件」的全量，
 *   而库里同一货主+仓同时有多个测试账号在造数：
 *     卢传奇（我方，agentqa） / 周汉修 / 卢传奇1 / 小小舒
 *   混在一起比对会产生三类**纯属他人造数的假缺陷**：
 *     1. MF-06-01  复核明细 expect_qty 合计 ≠ 计划数量（周汉修 125468 只生成 6/11 件）
 *     2. MF-10-13  导出列/行值差异
 *     3. MF-10-15  货主/门店名乱码（周汉修 5 条 owner_name HEX=3F3F3F3F3F3F323F，纯 ASCII '?'）
 *
 * 口径依据：用例册 MF-10-15「货主/门店名一律只核当日自造数据；发现乱码先查来源是研发造数
 *   还是系统写入」（2026-12-14 用户定案）。实测我方 36 条 0 乱码，周汉修 23 条中 5 条乱码。
 *
 * 用法：
 *   const { filterOwnPlans, ownCreatorOf } = require('./lib-sample-scope');
 *   const { rows, dropped } = await filterOwnPlans(apiRows);
 */
const path = require('path');
const { execFileSync } = require('child_process');

const DEFAULT_CREATORS = ['卢传奇'];
const E2E = __dirname;

/**
 * 反查一批计划单号对应的创建人
 * @param {string[]} codes 计划单号（shipment_plan.code）
 * @returns {Map<string,string>} code -> created_by
 */
function createdByOf(codes) {
  const map = new Map();
  if (!codes.length) return map;
  const list = codes.map(c => `'${String(c).replace(/'/g, "''")}'`).join(',');
  const sql = `SELECT code, created_by FROM shipment_plan WHERE deleted=0 AND code IN (${list})`;
  const raw = execFileSync('node', [path.join(E2E, 'sql.js'), sql, 'ztocc_ofc_inside_1'], {
    encoding: 'utf8', maxBuffer: 30 * 1024 * 1024,
  });
  const jsonLines = raw.split('\n').filter(l => l.trim().startsWith('{'));
  for (const line of jsonLines) {
    try {
      const o = JSON.parse(line);
      if (o.code) map.set(String(o.code), String(o.created_by || ''));
    } catch (e) { /* 忽略非 JSON 行 */ }
  }
  return map;
}

/**
 * 只保留我方账号创建的计划
 * @param {Array<object>} rows 接口快照行（需有 code 字段）
 * @param {object} opts
 * @param {string[]} [opts.creators] 允许的创建人白名单；传 ['all'] 或含 'all' 表示不过滤
 * @param {boolean} [opts.verbose]
 * @returns {{rows: Array, dropped: Array<{code:string,createdBy:string}>}}
 */
function filterOwnPlans(rows, opts = {}) {
  const creators = opts.creators || DEFAULT_CREATORS;
  if (creators.includes('all')) return { rows, dropped: [] };

  const codes = [...new Set(rows.map(r => String(r.code)))].filter(Boolean);
  const byCreator = createdByOf(codes);

  const keep = [];
  const dropped = [];
  for (const r of rows) {
    const c = byCreator.get(String(r.code));
    // 查不到的计划（可能是导出里有但接口/库已删）保留，交由原逻辑判缺失
    if (c === undefined || creators.includes(c)) keep.push(r);
    else dropped.push({ code: String(r.code), createdBy: c });
  }

  if (opts.verbose !== false && dropped.length) {
    const stat = {};
    for (const d of dropped) stat[d.createdBy] = (stat[d.createdBy] || 0) + 1;
    console.log(`[样本范围] 保留 ${keep.length} 条（创建人 ∈ ${creators.join('/')}）` +
      `，剔除 ${dropped.length} 条他人造数：` +
      Object.entries(stat).map(([k, v]) => `${k}=${v}`).join(', '));
  }
  return { rows: keep, dropped };
}

module.exports = { filterOwnPlans, createdByOf, DEFAULT_CREATORS };

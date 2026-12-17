/**
 * 出库计划 折算精确校验：按明细行 + SKU 档案箱规逐行算整数/零数，汇总后与接口比对
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const REPORT = 'C:/Users/User/WorkBuddy/2026-11-26-13-33-16/automation/reports';
const api = JSON.parse(fs.readFileSync(path.join(REPORT, 'api-plan-full.json'), 'utf8'));
const rows = api.rows;

// ★ 2026-12-17：密码取值三级回退（环境变量 → 本机凭据文件），
//   否则由 run-manifest 子进程调用时取不到密码 → 整个用例变 ERROR。
function dbPassword() {
  if (process.env.WMS_DB_PASSWORD) return process.env.WMS_DB_PASSWORD;
  try {
    const p = path.join(require('os').homedir(), '.workbuddy', 'wms-pc-ops', 'db-credential.json');
    return JSON.parse(fs.readFileSync(p, 'utf8')).dbPassword || '';
  } catch (e) { return ''; }
}

const PY = `
import pymysql, json, sys, os
conn = pymysql.connect(host='10.7.76.141', port=3306, user='ztoccwms_rw',
    password=os.environ['WMS_DB_PASSWORD'], charset='utf8mb4', connect_timeout=15,
    cursorclass=pymysql.cursors.DictCursor)
codes = json.loads(sys.argv[1])
# 1) 计划明细
cur = conn.cursor(); cur.execute('USE ztocc_ofc_inside_1')
ph = ','.join(['%s']*len(codes))
cur.execute(f"""
 SELECT p.code plan_code, p.shipment_order_code, p.id pid,
        d.sku_code, d.request_qty, d.plan_qty
 FROM shipment_plan p JOIN shipment_plan_detail d ON d.shipment_plan_id=p.id AND d.deleted=0
 WHERE p.code IN ({ph}) AND p.deleted=0
""", codes)
details = cur.fetchall()

# 2) SKU 箱规（sku_unit 最外层单位 convert_quantity）
skus = sorted(set(d['sku_code'] for d in details))
cur.execute('USE ztocc_tenant_base')
ph2 = ','.join(['%s']*len(skus))
cur.execute(f"""
 SELECT s.code, s.specification_desc, u.name unit_name, u.unit_level, u.convert_quantity
 FROM sku_base s LEFT JOIN sku_unit u ON u.sku_id=s.id
 WHERE s.code IN ({ph2}) AND s.deleted=0 ORDER BY s.code, u.unit_level
""", skus)
units = cur.fetchall()
print(json.dumps({'details': details, 'units': units}, ensure_ascii=False, default=str))
`;

const raw = execFileSync('python', ['-c', PY, JSON.stringify(rows.map(r => r.code))], {
  encoding: 'utf8',
  maxBuffer: 50 * 1024 * 1024,
  // 显式注入密码，避免子进程取不到环境变量
  env: { ...process.env, WMS_DB_PASSWORD: dbPassword() },
});
const { details, units } = JSON.parse(raw);

// 箱规映射
// ★★ 2026-12-17 修复（本条曾造成 MF-10-10 假缺陷）：
//   旧写法「取 unit_level 最大的 convert_quantity」是**错的**。
//   SKU 可能有三级单位，例如 SKU2405280000002：
//     unit_level=0 PIECE  convert=1    （件，基础单位）
//     unit_level=1 BOXES  convert=10   ← **真箱规**
//     unit_level=2 C/S    convert=100  （大箱/整托，非箱规）
//   旧逻辑取到 100 → 10 件算成「0 整箱 10 零数」，而接口给「1 整箱 0 零数」，
//   整单 5+1=6 箱 vs 脚本 5 箱 10 零数 → 报「折算差异 3 处」，全是假缺陷。
//
//   正确口径（记忆铁律）：**真箱规 = sku_unit.unit_level=1 的 convert_quantity**。
//   没有 level=1 时（不拆零 SKU）才退回：取最大 convert_quantity，若无单位则视同 1。
const boxBySku = {};
const level1BySku = {};
const maxBySku = {};
units.forEach((u) => {
  const q = Number(u.convert_quantity) || 1;
  if (Number(u.unit_level) === 1) {
    // level=1 优先；同 SKU 若有多条 level=1，取较小的（更贴近「箱」语义）
    if (level1BySku[u.code] == null || q < level1BySku[u.code]) level1BySku[u.code] = q;
  }
  if (maxBySku[u.code] == null || q > maxBySku[u.code]) maxBySku[u.code] = q;
});
Object.keys(maxBySku).forEach((code) => {
  // level=1 存在 → 用它；否则退回最大值（不拆零 SKU 只有 level=0/1=1 的情况）
  boxBySku[code] = level1BySku[code] != null ? level1BySku[code] : maxBySku[code];
});
const specBySku = {};
units.forEach(u => { if (u.specification_desc) specBySku[u.code] = u.specification_desc; });

// 按计划汇总
const byPlan = {};
details.forEach(d => {
  const k = d.plan_code;
  byPlan[k] = byPlan[k] || { req: 0, plan: 0, int: 0, man: 0, intOnPlan: 0, manOnPlan: 0, lines: [] };
  const req = Number(d.request_qty);
  const plan = Number(d.plan_qty);
  const box = boxBySku[d.sku_code] || 1;
  const int = Math.floor(req / box);
  const man = req - int * box;
  // 按计划数量折算（接口 requestQty 实际等于 plan 合计）
  const intP = Math.floor(plan / box);
  const manP = plan - intP * box;
  byPlan[k].req += req;
  byPlan[k].plan += plan;
  byPlan[k].int += int;
  byPlan[k].man += man;
  byPlan[k].intOnPlan += intP;
  byPlan[k].manOnPlan += manP;
  byPlan[k].lines.push({ sku: d.sku_code, req, plan, box, int, man, intP, manP });
});

const norm = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const calcDiffs = [];
const planDiffs = [];
const reqQtyDiffs = [];
rows.forEach(r => {
  const c = byPlan[r.code];
  if (!c) { calcDiffs.push({ code: r.code, err: '无明细' }); return; }
  const ai = norm(r.integerPart), am = norm(r.mantissaPart), aq = norm(r.requestQty), ap = norm(r.planQty);

  // A. 整数/零数 是否 = 按 plan_qty 逐 SKU 折算
  if (ai !== c.intOnPlan || am !== c.manOnPlan) {
    calcDiffs.push({
      code: r.code, orderCode: r.shipmentOrderCode,
      api: { req: aq, int: ai, man: am },
      calcOnPlan: { int: c.intOnPlan, man: c.manOnPlan },
      lines: c.lines,
    });
  }
  // B. 请求数量 是否 = 计划数量（发现口径问题）
  if (aq !== ap) reqQtyDiffs.push({ code: r.code, orderCode: r.shipmentOrderCode, reqQty: aq, planQty: ap });
  // C. 计划数量 是否 = DB plan_qty 合计
  if (ap !== c.plan) planDiffs.push({ code: r.code, api: ap, db: c.plan });
});

console.log('校验计划数 =', rows.length, '| 有明细 =', Object.keys(byPlan).length);
console.log('\n【A. 整数/零数】按 plan_qty + 箱规重算不一致：', calcDiffs.length);
calcDiffs.slice(0, 8).forEach(d => {
  console.log('  ' + d.code + ' (' + d.orderCode + ')');
  console.log('     接口: 请求=' + d.api.req + ' 整数=' + d.api.int + ' 零数=' + d.api.man);
  console.log('     重算: 整数=' + d.calcOnPlan.int + ' 零数=' + d.calcOnPlan.man);
  d.lines.forEach(l => console.log('       ' + l.sku + ' 请求=' + l.req + ' 计划=' + l.plan + ' 箱规=' + l.box + ' → 整数=' + l.intP + ' 零数=' + l.manP));
});

console.log('\n【B. 请求数量 vs 计划数量】两者不等：', reqQtyDiffs.length);
reqQtyDiffs.slice(0, 8).forEach(d => console.log('  ', JSON.stringify(d)));

console.log('\n【C. 计划数量】接口 vs DB 明细合计不一致：', planDiffs.length);
planDiffs.slice(0, 8).forEach(d => console.log('  ', JSON.stringify(d)));

// 箱规分布
const boxDist = {};
details.forEach(d => { const k = d.sku_code + '=' + (boxBySku[d.sku_code] || 1); boxDist[k] = (boxDist[k] || 0) + 1; });
console.log('\n涉及 SKU 箱规:', JSON.stringify(boxDist));
console.log('规格描述:', JSON.stringify(specBySku));

fs.writeFileSync(path.join(REPORT, 'plan-calc-check.json'),
  JSON.stringify({ calcDiffs, planDiffs, boxBySku, specBySku, detailCount: details.length }, null, 2), 'utf8');

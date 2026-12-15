/**
 * 出库计划 DB 三方核对：页面 vs 接口 vs 数据库（ztocc_ofc_inside_1）
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const REPORT = 'C:/Users/User/WorkBuddy/2026-11-26-13-33-16/automation/reports';
const api = JSON.parse(fs.readFileSync(path.join(REPORT, 'api-plan-full.json'), 'utf8'));
const apiRows = api.rows;

const pyScript = `
import pymysql, json, sys, os
conn = pymysql.connect(host='10.7.76.141', port=3306, user='ztoccwms_rw',
    password=os.environ['WMS_DB_PASSWORD'], charset='utf8mb4',
    connect_timeout=15, cursorclass=pymysql.cursors.DictCursor)
cur = conn.cursor(); cur.execute('USE ztocc_ofc_inside_1')
codes = json.loads(sys.argv[1])
ph = ','.join(['%s'] * len(codes))
cur.execute(f"""
  SELECT p.id, p.code, p.shipment_order_code, p.status, p.inventory_allocate_status,
         p.order_type, p.route, p.push_order_time, p.require_time, p.remark, p.seller_remark,
         p.store_name, p.platform_order_code, p.erp_order_code, p.create_time, p.update_time
  FROM shipment_plan p WHERE p.code IN ({ph}) AND p.deleted=0
""", codes)
plans = cur.fetchall()
cur.execute(f"""
  SELECT d.shipment_plan_id, COUNT(*) rows_cnt,
         SUM(d.request_qty) req_sum, SUM(d.plan_qty) plan_sum, SUM(d.shipment_qty) ship_sum
  FROM shipment_plan_detail d
  WHERE d.shipment_plan_id IN ({','.join(['%s']*len(plans))}) AND d.deleted=0
  GROUP BY d.shipment_plan_id
""", [p['id'] for p in plans])
agg = {r['shipment_plan_id']: r for r in cur.fetchall()}

# ★★ 整数/零数的真实算法（产品 2026-12-12 确认，bug-06 结案口径）
#
#   箱规不是 sku_base.goods_pack_factor，而是「是否拆零 + 二级单位换算数」：
#     - is_split_zero = 否（0）→ 不拆零，请求数量全部算整箱（整数=请求数，零数=0）
#     - is_split_zero = 是（1）→ 看是否有二级单位（sku_unit.unit_level=1）：
#         · 有 → 箱规 = 该二级单位的 convert_quantity（如 2件=1箱）
#         · 无 → 无二级单位，视同不拆零，全部算整箱
#
#   实例（用户给的原话）：二级单位名称=箱、二级换算一级数=2，
#     请求 11 件 → 11÷2 = 5箱整数 + 1件零数。
#
#   ★ 明细表存的是 sku_id（不是 sku_code），必须按 sku_id 关联 sku_unit，
#     否则同一 code 的重复档案会混在一起（实测同 code 有 3 条，只有 1 条配了二级单位）。
#   ★ 不要 JOIN sku_base：同 code 多档案会放大明细行数（实测放大 3 倍）。
cur.execute(f"""
  SELECT d.shipment_plan_id, d.sku_id, d.request_qty
  FROM shipment_plan_detail d
  WHERE d.shipment_plan_id IN ({','.join(['%s']*len(plans))}) AND d.deleted=0
""", [p['id'] for p in plans])
details = cur.fetchall()
sku_ids = sorted({r['sku_id'] for r in details if r['sku_id']})

cur.execute('USE ztocc_tenant_base')
sku_meta = {}
if sku_ids:
    ph2 = ','.join(['%s'] * len(sku_ids))
    # 拆零标记
    cur.execute(f"SELECT id, code, is_split_zero FROM sku_base WHERE id IN ({ph2}) AND deleted=0", sku_ids)
    for r in cur.fetchall():
        sku_meta[r['id']] = {
            'code': r['code'],
            'split': int(r['is_split_zero'] or 0),
            'pack': None,      # 箱规；None = 不拆零/无二级单位
            'unit_name': '',
        }
    # 二级单位（unit_level=1）的换算数 = 箱规
    cur.execute(
        f"SELECT sku_id, name, convert_quantity FROM sku_unit "
        f"WHERE sku_id IN ({ph2}) AND unit_level = 1 AND convert_quantity > 0", sku_ids)
    for r in cur.fetchall():
        m = sku_meta.get(r['sku_id'])
        if m:
            m['pack'] = float(r['convert_quantity'])
            m['unit_name'] = r['name'] or ''
cur.execute('USE ztocc_ofc_inside_1')

calc = {}
no_unit = set()
for r in details:
    pid = r['shipment_plan_id']
    c = calc.setdefault(pid, {'int_sum': 0.0, 'man_sum': 0.0})
    q = float(r['request_qty'] or 0)
    m = sku_meta.get(r['sku_id']) or {}
    pack = m.get('pack')
    # 不拆零 / 无二级单位 → 全部算整箱
    if not m.get('split') or not pack or pack <= 0:
        c['int_sum'] += q
        c['man_sum'] += 0
        if m.get('split') and not pack:
            no_unit.add(m.get('code', ''))
    else:
        whole = int(q // pack)
        c['int_sum'] += whole
        c['man_sum'] += q - whole * pack
for pid, c in calc.items():
    if pid in agg:
        agg[pid]['int_sum'] = c['int_sum']
        agg[pid]['man_sum'] = c['man_sum']

print(json.dumps({
    'plans': plans,
    'agg': agg,
    'skuMeta': {str(k): v for k, v in sku_meta.items()},
    'splitNoUnit': sorted(no_unit),
}, ensure_ascii=False, default=str))
`;

const round = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 1000) / 1000 : v;
};
const norm = (v) => {
  if (v === null || v === undefined) return '';
  let s = String(v).trim();
  if (s === '-' || s === 'null') return '';
  if (/^\d{4}-\d{2}-\d{2}T\d/.test(s)) s = s.replace('T', ' ');
  if (s.endsWith('.000')) s = s.slice(0, -4);
  return s;
};

const t0 = Date.now();
const raw = execFileSync('python', ['-c', pyScript, JSON.stringify(apiRows.map(r => r.code))], { encoding: 'utf8', maxBuffer: 30 * 1024 * 1024 });
const db = JSON.parse(raw);
const dbPlans = new Map(db.plans.map(p => [String(p.code), p]));
const dbAgg = new Map(Object.entries(db.agg).map(([k, v]) => [String(k), v]));

console.log('DB 命中计划数 =', db.plans.length, '/ 接口', apiRows.length);

const diffs = [];
const push = (col, key, apiVal, dbVal) => {
  const a = norm(apiVal), d = norm(dbVal);
  if (a !== d) diffs.push({ col, key, api: a, db: d });
};

let noPlanDetail = 0;
apiRows.forEach(r => {
  const p = dbPlans.get(String(r.code));
  if (!p) { diffs.push({ col: '__缺记录', key: r.code, api: '有', db: '无' }); return; }
  push('货主', r.code, r.ownerName, p.owner_name);
  push('出库单号', r.code, r.shipmentOrderCode, p.shipment_order_code);
  push('状态', r.code, r.status, p.status);
  push('库存分配状态', r.code, r.inventoryAllocateStatus, p.inventory_allocate_status);
  push('计划单号', r.code, r.code, p.code);
  push('ERP单号', r.code, r.erpOrderCode, p.erp_order_code);
  push('单据类型', r.code, r.orderType, p.order_type);
  push('线路', r.code, r.route, p.route);
  push('门店', r.code, r.shopName, p.store_name);
  push('推单时间', r.code, r.pushOrderTime, p.push_order_time);
  push('要求到货时间', r.code, r.requireTime, p.require_time);
  push('备注', r.code, r.remark, p.remark);
  push('卖家备注', r.code, r.sellerRemark, p.seller_remark);

  // 数量列 vs 明细聚合
  const ag = dbAgg.get(String(p.id));
  if (!ag) { noPlanDetail++; diffs.push({ col: '__无明细', key: r.code, api: 'requestQty=' + r.requestQty, db: '0 行' }); return; }
  push('请求数量', r.code, r.requestQty, ag.req_sum);
  push('计划数量', r.code, r.planQty, ag.plan_sum);
  push('发货数量', r.code, r.shipmentQty, ag.ship_sum);
  // 整数/零数：接口值 vs 按档案箱规现算值
  //
  // ★ 这两个不是 DB 字段，只能按 SKU 箱规折算。但实测发现档案箱规与接口不一路：
  //   SKU2405080001001 请求 12 件 → 接口 integerPart=1 / mantissaPart=2，
  //   反推箱规=10；而 sku_base.goods_pack_factor / goods_retrieval_factor /
  //   review_factor 三个字段全是 1（specification_desc 却写「1件=10袋」）。
  //   这属于「档案箱规与接口折算不一致」，需产品/研发确认哪个是准的，
  //   脚本不擅自判定，只把两边的箱规都报出来。
  push('整数', r.code, r.integerPart, ag.int_sum);
  push('零数', r.code, r.mantissaPart, ag.man_sum);

  const req = Number(ag.req_sum), intSum = Number(ag.int_sum), manSum = Number(ag.man_sum);
  const apiInt = Number(r.integerPart), apiMan = Number(r.mantissaPart);
  // 接口反推箱规：req = int*box + man
  if (apiInt > 0 && Number.isFinite(apiInt)) {
    const apiBox = round((Number(r.requestQty) - apiMan) / apiInt);
    const dbBox = intSum > 0 ? round((req - manSum) / intSum) : null;
    if (dbBox !== null && apiBox !== dbBox) {
      diffs.push({
        col: '__箱规不一致',
        key: r.code,
        api: '接口反推箱规=' + apiBox,
        db: '档案折算箱规=' + dbBox,
      });
    }
  }
});

const byCol = {};
diffs.forEach(d => { byCol[d.col] = byCol[d.col] || []; byCol[d.col].push(d); });
console.log('\nDB vs 接口 差异列（共 ' + diffs.length + ' 处）:');
if (!diffs.length) console.log('  完全一致');
Object.entries(byCol).forEach(([c, l]) => {
  console.log('  [' + c + '] ' + l.length + ' 处');
  l.slice(0, 5).forEach(x => console.log('      ' + x.key + '  接口=' + JSON.stringify(x.api) + '  DB=' + JSON.stringify(x.db)));
});

fs.writeFileSync(path.join(REPORT, 'plan-db-compare.json'), JSON.stringify({ diffs, dbPlanCount: db.plans.length }, null, 2), 'utf8');
console.log('\n耗时', ((Date.now() - t0) / 1000).toFixed(1) + 's');

/**
 * 出库计划 导出 vs 接口 全量比对
 * 导出 59 列（主表 + 明细展平），接口 55 字段 + 明细表
 */
const fs = require('fs');
const path = require('path');
const glob = require('fs').readdirSync;

const R = 'C:/Users/User/WorkBuddy/2026-11-26-13-33-16/automation/reports';
const api = JSON.parse(fs.readFileSync(path.join(R, 'api-plan-full.json'), 'utf8'));
// ★ 2026-12-15：只核我方自造计划。库里同货主+仓有 4 个测试账号并发造数，
//   混进来会把「周汉修 5 条 owner_name 乱码（HEX=3F3F3F3F3F3F323F）」算成系统缺陷。
//   口径依据用例册 MF-10-15「货主/门店名一律只核当日自造数据」（2026-12-14 定案）。
const { filterOwnPlans } = require('./lib-sample-scope');
const _scope = filterOwnPlans(api.rows);
const apiRows = _scope.rows;

// 解析 xlsx
const { execFileSync } = require('child_process');
const PY = `
import zipfile, glob, json, os, time, xml.etree.ElementTree as ET
NS='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
files=[f for f in glob.glob('${R.replace(/\\/g, '/')}/downloads/*.xlsx') if '出库计划' in f]
# ★ 2026-12-13 修复：原写法 sorted(files)[-1] 是按**文件名字典序**取最后一个，
#   而文件名末尾是随机 hex（出库计划导出_f08f24...），与导出时间毫无关系。
#   实测它取到了 12-11 16:41 的旧文件（116 行），而最新导出是 12-13 20:27（242 行），
#   于是「导出漏行 35 处」「行值差异 70 处」全都是拿过期文件比出来的假差异。
#   改为按 mtime 取最新；并把选中文件与时间写进产物，便于事后追溯。
p=max(files, key=os.path.getmtime) if files else None
if not p: raise SystemExit(json.dumps({'error':'downloads/ 下没有出库计划导出文件'}))
pick_mtime=time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(os.path.getmtime(p)))
z=zipfile.ZipFile(p); ss=[]
if 'xl/sharedStrings.xml' in z.namelist():
    r=ET.fromstring(z.read('xl/sharedStrings.xml'))
    for si in r.findall(NS+'si'): ss.append(''.join(t.text or '' for t in si.iter(NS+'t')))
sh=ET.fromstring(z.read('xl/worksheets/sheet1.xml'))
def cv(c):
    t=c.get('t')
    if t=='inlineStr':
        i=c.find(NS+'is'); return '' if i is None else ''.join(x.text or '' for x in i.iter(NS+'t'))
    v=c.find(NS+'v'); return '' if v is None else (ss[int(v.text)] if t=='s' else (v.text or ''))
rows=[[cv(c) for c in r.findall(NS+'c')] for r in sh.findall(NS+'sheetData/'+NS+'row')]
print(json.dumps({'file':p,'mtime':pick_mtime,'rows':rows}, ensure_ascii=False))
`;
const raw = execFileSync('python', ['-c', PY], { encoding: 'utf8', maxBuffer: 60 * 1024 * 1024 });
const { file, rows: sheet, mtime: pickMtime } = JSON.parse(raw);
const HDR = sheet[0];
const DATA = sheet.slice(1).filter(r => r.some(c => String(c).trim() !== ''));

console.log('导出文件 =', path.basename(file));
console.log('导出行数 =', DATA.length, '| 列数 =', HDR.length);
console.log('接口计划数 =', apiRows.length);

const idx = n => HDR.indexOf(n);

const norm = v => {
  if (v === null || v === undefined) return '';
  let s = String(v).trim();
  if (s === '' || s === '-' || s === 'null') return '';
  // ★ 时间格式归一（2026-12-13）：接口返回 ISO `2026-12-13T19:19:12`，
  //   导出/页面显示 `2026-12-13 19:19:12`，只差 T/空格 → 不归一会给 227 个计划
  //   全报「推单时间不一致」的假差异，把真问题彻底淹掉。
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) s = s.replace('T', ' ').slice(0, 19);
  // ★ 同义文案归一（2026-12-13）：「暂未回传」/「暂无回传」是同一语义的两种写法，
  //   导出与接口各用一个 → 227 个计划全报假差异。语义等价的一律归一后再比。
  const SYNONYM = { '暂未回传': '暂无回传', '未回传': '暂无回传' };
  if (SYNONYM[s]) s = SYNONYM[s];
  if (/^-?\d+(\.0+)?$/.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n)) return String(Number(n.toFixed(6)));
  }
  return s;
};
// Excel 日期序列 → 字符串
const excelDate = v => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 20000) return String(v || '');
  const ms = Math.round((n - 25569) * 86400 * 1000);
  const d = new Date(ms);
  const pad = x => String(x).padStart(2, '0');
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) +
    ' ' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds());
};

// 按 出库计划单号 + 货品编码 分组
const apiByPlan = new Map(apiRows.map(r => [String(r.code), r]));

// 导出分组
const expGroups = new Map();
DATA.forEach(r => {
  const plan = String(r[idx('出库计划单号')] || '').trim();
  if (!plan) return;
  if (!expGroups.has(plan)) expGroups.set(plan, []);
  expGroups.get(plan).push(r);
});
console.log('导出覆盖计划数 =', expGroups.size);

const missing = [];
apiByPlan.forEach((v, k) => { if (!expGroups.has(k)) missing.push(k); });
console.log('导出缺失计划数 =', missing.length, missing.slice(0, 6));

// 列级比对：只比 首行/汇总型字段（每计划所有明细行应一致）
const HEAD_COLS = {
  '货主': r => r.ownerName,
  '出库单号': r => r.shipmentOrderCode,
  '状态': r => ({ 100: '待预处理', 150: '预处理中', 200: '待处理', 250: '波次中', 300: '待拣货', 350: '拣货中', 400: '待复核', 450: '复核中', 800: '待发运', 900: '出库完成', 700: '作废' }[r.status] ?? String(r.status)),
  '出库计划单号': r => r.code,
  '回传ERP结果': r => r.returnResultName,
  'ERP单号': r => r.erpOrderCode,
  '线路': r => r.route,
  '单据类型': r => r.orderTypeName,
  '波次号': r => r.waveCode,
  '承运公司': r => r.carrierName,
  '承运单号': r => r.waybillCode,
  '取号失败原因': r => r.failReturnMessage,
  '推单时间': r => r.pushOrderTime,
  '要求到货时间': r => r.requireTime,
  '备注': r => r.remark,
  '卖家备注': r => r.sellerRemark,
  '买家备注': r => r.buyerRemark,
  '门店': r => r.shopName,
  '请求数量': r => r.requestQty,
  '整数': r => r.integerPart,
  '零数': r => r.mantissaPart,
  '理论体积': r => r.theoryVolume,
  '三方重量': r => r.thirdPartyWeight,
  '收件人': r => r.consignee,
  '收件人手机号': r => r.phoneNumber,
};

const diffs = [];
// ★ 时点漂移字段（2026-12-15）：导出是「某一时刻的快照」，接口是「现在」。
//   计划在导出之后仍在异步推进（复核→发运→回填承运单号），这些字段必然对不上，
//   实测 BH20261215071297：导出时「待复核/承运单号空」→ 现在「待发运/800400078254」。
//   这是正常的业务推进，不是导出错误。只记录事实、不计入 diffs。
//   与 box-recon-final.py 的 DRIFT_FIELDS（运单号/交接时间）同一口径。
const DRIFT_COLS = new Set(['状态', '承运单号', '波次号', '取号失败原因', '回传ERP结果', 'ERP单号']);
const driftFacts = [];
let comparedCols = 0;
// ★ 字段分两类（2026-12-13 修复，两次踩坑后定稿）：
//   ① SUM  —— 每行是**该货品**的值，整计划要各货品求和（理论体积 11+1539=1550 ✔）
//   ② DEDUP —— 每行都重复填了**整单**的值，求和会翻倍（请求数量 14+14=28 ✘，应为 14）
//   ③ FIRST —— 其余计划级字段，取首行即可（货主、单号、时间、状态…）
const SUM_COLS = new Set(['理论体积', '理论重量', '计划数量', '三方重量', '计划金额', '未分配数量']);
const DEDUP_COLS = new Set(['请求数量', '整数', '零数', '商品总数']);
apiByPlan.forEach((ar, plan) => {
  const lines = expGroups.get(plan);
  if (!lines) return;
  const first = lines[0];
  Object.entries(HEAD_COLS).forEach(([col, fn]) => {
    const ci = idx(col);
    if (ci < 0) return;
    comparedCols++;
    let raw;
    if (SUM_COLS.has(col)) {
      raw = lines.reduce((s, r) => {
        const v = String(r[ci] ?? '').replace(/,/g, '').trim();
        const n = Number(v);
        return s + (Number.isFinite(n) ? n : 0);
      }, 0);
    } else if (DEDUP_COLS.has(col)) {
      // 整单重复值：取最大值（各行相同，取任一即可；用 max 兼容偶发空行）
      const vals = lines.map(r => {
        const v = String(r[ci] ?? '').replace(/,/g, '').trim();
        const n = Number(v);
        return Number.isFinite(n) ? n : 0;
      });
      raw = Math.max(...vals, 0);
    } else {
      raw = first[ci];
    }
    if (/时间/.test(col) && /^\d+(\.\d+)?$/.test(String(raw))) raw = excelDate(raw);
    const ev = norm(fn(ar));
    const xv = norm(raw);
    if (ev !== xv) {
      if (DRIFT_COLS.has(col)) driftFacts.push({ col, plan, exp: xv, api: ev });
      else diffs.push({ col, plan, exp: xv, api: ev });
    }
  });
});

// 明细级：计划数量合计
const qtyDiffs = [];
apiByPlan.forEach((ar, plan) => {
  const lines = expGroups.get(plan);
  if (!lines) return;
  const ci = idx('计划数量');
  if (ci < 0) return;
  const sum = lines.reduce((s, l) => s + (Number(l[ci]) || 0), 0);
  if (Math.abs(sum - Number(ar.planQty)) > 0.001) {
    qtyDiffs.push({ plan, expSum: sum, apiPlanQty: ar.planQty, lines: lines.length });
  }
});

// 行数一致性：导出明细行数 vs DB 明细行数
const rowCntDiff = [];
apiByPlan.forEach((ar, plan) => {
  const lines = expGroups.get(plan);
  if (!lines) return;
  // 接口无明细行数，先只记录
});

const byCol = {};
diffs.forEach(d => { byCol[d.col] = byCol[d.col] || []; byCol[d.col].push(d); });

console.log('\n=== 列差异 ===');
if (!diffs.length) console.log('全部一致 ✔');
Object.entries(byCol).forEach(([c, l]) => {
  console.log('  [' + c + '] ' + l.length + ' 计划');
  l.slice(0, 4).forEach(x => console.log('      ' + x.plan + '  导出=' + JSON.stringify(x.exp) + '  接口=' + JSON.stringify(x.api)));
});

console.log('\n=== 导出覆盖度 ===');
// ★ 2026-12-13 加时点差过滤：导出文件有生成时点，接口是「现在」。
//   导出之后才新建的计划，导出里当然没有 —— 这是时点差，不是「漏导出」。
//   实测 20:27 的导出 vs 20:5x 的接口，13 个「缺失」计划全部是 20:31 之后新建的，
//   若不分时点直接报「漏导出 13 个」，就是纯假缺陷。
//
// ★ 缓冲 60s（2026-12-16 补）：不能用 `t > pickMtime` 硬比。
//   mtime 是**文件写完**的时刻，而数据是更早开始查询的；
//   落在「查询开始 ~ 文件写完」这个窗口里推的单，同样不在导出里，但不是漏导。
//   实测 BH20261216071439：推单 09:58:13、导出 mtime 09:58:19，只差 6 秒，
//   按硬比会被判成「真漏导」，实际是导出正在生成时又进来一单。
const _pushOf = r => String(r.pushOrderTime || '').replace('T', ' ').slice(0, 19);
const _mtMs = Date.parse(String(pickMtime).replace(' ', 'T') + '+08:00');
const EXPORT_BUFFER_MS = 60 * 1000;
const missingAfterExport = missing.filter(k => {
  const r = apiByPlan.get(k);
  const t = r ? _pushOf(r) : '';
  if (!t) return false;
  const tMs = Date.parse(t.replace(' ', 'T') + '+08:00');
  if (Number.isNaN(tMs) || Number.isNaN(_mtMs)) return t > pickMtime;   // 解析失败退回字符串比较
  return tMs >= _mtMs - EXPORT_BUFFER_MS;      // 导出写完前 60s 内推的单 → 时点差，放过
});
const missingReal = missing.filter(k => !missingAfterExport.includes(k));
console.log('缺失合计 =', missing.length, '| 其中导出后新建（时点差，不报）=', missingAfterExport.length,
            '| 导出前就在但导出里没有（真缺失）=', missingReal.length);
if (missingReal.length) console.log('  真缺失样本:', missingReal.slice(0, 6));
console.log('\n=== 计划数量合计校验 ===');
console.log('不一致:', qtyDiffs.length);
qtyDiffs.slice(0, 6).forEach(d => console.log('  ', JSON.stringify(d)));

console.log('\n=== 导出列覆盖 ===');
const apiCols = Object.keys(apiRows[0]);
const expNotApi = HDR.filter(h => !apiCols.includes(h) && !['状态','出库计划单号','子单号','货品编码','货品条码','货品名称','已分配数量','拣货数量','送货数量','库存状态','单位','批次','批号','生产日期','失效日期','销售单价','金额','配送业务类型','回单要求','送货方式','付款方式','客户','收件人省','收件人市','收件人区','收件人镇','收件人详细地址','收件人国家','收件人邮编','要求送货时间'].includes(h));
console.log('导出有、接口顶层无（需明细/其他接口）:', JSON.stringify(expNotApi));

fs.writeFileSync(path.join(R, 'plan-export-compare.json'), JSON.stringify({
  file: path.basename(file), fileMtime: pickMtime,
  exportRows: DATA.length, exportCols: HDR.length,
  planCount: apiRows.length, covered: expGroups.size,
  missing, missingReal, missingAfterExport,
  // ★ 执行器只做顶层取值（不支持 a.b 点号路径），因此把各用例判据铺平到顶层：
  //   MF-10-12 → missingReal（时点差已剔除）
  //   MF-10-13 → valueDiffs（数值/时间列差异）
  //   MF-10-14 → textDiffs （货主/门店等文本列差异）
  //   原先 13/14 共用 diffs，一条红全红、一条绿全绿，结论会串味。
  valueDiffs: diffs.filter(d => !['货主', '门店', '收件人'].includes(d.col)),
  textDiffs: diffs.filter(d => ['货主', '门店', '收件人'].includes(d.col)),
  driftFacts,
  colDiff: byCol ? Object.fromEntries(Object.entries(byCol).map(([k, v]) => [k, v.length])) : {},
  diffs, qtyDiffs,
}, null, 2), 'utf8');

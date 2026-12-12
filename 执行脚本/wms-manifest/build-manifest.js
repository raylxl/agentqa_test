#!/usr/bin/env node
/**
 * 从用例册 Markdown 生成 manifest（机器可读）  V2
 *
 * ⚠️ V2 关键修正（2026-12-11 踩坑）：
 *   V1 错误假设「一条用例 = 一次脚本执行」，导致 16 条 S 组用例各跑一遍
 *   `flow-state-trace.js`（每遍 5 分钟），跑出 15 次无效重复 + 15 次超时失败。
 *
 *   实际情况：**一个脚本可以覆盖多条用例**。
 *   `flow-state-trace.js` 一次跑完整主流程，输出 16 个节点的状态，
 *   这 16 条用例应该「共享一次执行结果」，而不是各跑一遍。
 *
 * V2 模型：
 *   - `sharedRun` 字段：同一脚本组的用例共享一次执行
 *   - 执行器按 sharedRun 去重，只跑一次，把结果分发给组内所有用例
 *   - 耗时统计口径：共享执行的耗时**只算一次**（否则会虚高 16 倍）
 *
 * 用法：
 *   node build-manifest.js                       # 默认读用例册
 *   node build-manifest.js --src xxx.md          # 指定源文件
 */
const fs = require('fs');
const path = require('path');

const E2E = __dirname;
const DEFAULT_SRC = 'C:/Users/User/WorkBuddy/2026-11-26-13-33-16/PDA按波次复核-主流程测试用例-20261210.md';

/** 模块 → 并行组 */
const GROUP = {
  'MF-00': 'A', 'MF-01': 'S', 'MF-02': 'S', 'MF-03': 'S',
  'MF-04': 'S', 'MF-05': 'S', 'MF-06': 'S', 'MF-07': 'S',
  'MF-08': 'B', 'MF-09': 'C', 'MF-10': 'D', 'MF-11': 'E',
};

/**
 * 共享执行组（sharedRun）
 *
 * 同一 sharedRun 的用例**共享一次脚本执行**，脚本输出包含所有节点的状态，
 * 执行器跑一次后把结果分发给组内每条用例。
 *
 * 为什么需要：flow-state-trace.js 是「跑完整主流程 + 输出全节点时间线」，
 * 它天然覆盖 MF-01-01~MF-07-03 的全部断言。若每条件跑一遍，
 * 不仅浪费 15×5 分钟，还会因为「前一条用例已经把单子推进到终态」
 * 导致后续全部超时失败（实测：16 条只过 5 条）。
 */
const SHARED_RUNS = {
  // 波次幂等：单独验证重复运行（优先级高于 flow-main，因为要专门测幂等）
  'wave-idem': {
    script: 'wave-run-verify.js',
    covers: ['MF-03-01', 'MF-03-02'],
    desc: '波次运行幂等性（建波即已运行 + 重复运行无副作用）',
  },
  // 主流程：一次跑完，产出全节点时间线
  'flow-main': {
    script: 'flow-state-trace.js',
    covers: [
      'MF-01-01', 'MF-01-02', 'MF-02-01', 'MF-02-02',
      'MF-03-01', 'MF-03-02', 'MF-04-01', 'MF-04-02',
      'MF-05-01', 'MF-05-02', 'MF-06-02', 'MF-06-03',
      'MF-06-05', 'MF-07-01', 'MF-07-02', 'MF-07-03',
    ],
    desc: '一次跑完整主流程，输出 16 个节点的状态时间线',
  },
  // PDA 复核：脚本一次跑完「扫单→扫商品封箱→提交→结果核对」全链路，
  // 三条用例是同一动作的三个断言点，分开跑会把单子重复复核（第 2、3 次必失败）。
  // needsOrder：订单号从 flow-state 产物里取（readyForReview=true 的那单）。
  'pda-review': {
    script: 'pda-review-inpage.js',
    covers: ['MF-08-01', 'MF-08-02', 'MF-08-03'],
    needsOrder: true,
    desc: 'PDA 复核全链路（需 S 组先产出待复核单）',
  },
};

/** 分析型脚本 → 依赖的上游产物 */
const ANALYZE_DEPS = {
  'box-recon-root.py': ['api-box-now.json'],
  'box-recon-final.py': ['api-box-now.json', 'page-box-now.json', 'downloads/*.xlsx'],
  'box-recon-extra.py': ['api-box-now.json', 'downloads/*.xlsx'],
  'plan-db-compare.js': ['api-plan-full.json'],
  'plan-calc-check.js': ['api-plan-full.json'],
  'plan-export-compare.js': ['api-plan-full.json', 'downloads/*.xlsx'],
  'order-status.js': [],
  'base-config-snapshot.js': [],
};

/** 纯 DB 核对的用例（无脚本，靠 q.py 取数） */
const DB_CASES = new Set([
  'MF-00-01', 'MF-00-04', 'MF-00-05',
  'MF-06-01', 'MF-06-04',
  'MF-09-18', 'MF-10-18',
]);

/**
 * 纯诊断型脚本：只 print 结论、不产 JSON 文件。
 * 判「跑通即通过」，不找产物（否则永远 ERROR）。
 */
const DIAGNOSTIC_SCRIPTS = new Set([
  'box-recon-root.py',   // 定位导出漏箱根因，结论打印在控制台
  'box-recon-extra.py',  // 承运公司翻译不一致排查，同上
]);

/**
 * 分析型用例的判定字段（同一脚本覆盖多条用例、但断言点不同时必须指定）
 *
 * 为什么需要：`plan-export-compare.js` 一次产出 4 个数组
 * （missing=漏导行 / diffs=列或行值差异 / qtyDiffs=数量差异），
 * MF-10-12/13/14 分别只关心其中一个。不指定就都读 `diffs`，判定会串味。
 */
const VERDICT_FIELD = {
  'MF-10-12': 'missing',     // 导出覆盖度：只看漏了哪些行
  'MF-10-13': 'diffs',       // 导出列 vs 页面列：看列差异
  'MF-10-14': 'diffs',       // 导出行值 vs 接口值：看行值差异
  'MF-10-10': 'calcDiffs',   // 三列折算：看折算差异
  'MF-10-15': 'diffs',       // 货主/门店乱码：看字段差异
  'MF-09-11': 'missingCodes', // 导出覆盖度（出库箱）
  'MF-09-12': 'diffs',
  'MF-09-13': 'diffs',
  'MF-09-14': 'diffs',
  'MF-09-16': 'diffs',
};

/** 反查：用例 ID → 共享执行组名 */
function sharedRunOf(caseId) {
  for (const [name, cfg] of Object.entries(SHARED_RUNS)) {
    if (cfg.covers.includes(caseId)) return name;
  }
  return null;
}

function parseArgs(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const k = argv[i].slice(2);
      const v = argv[i + 1];
      if (v && !v.startsWith('--')) { a[k] = v; i++; }
      else a[k] = true;
    }
  }
  return a;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const src = args.src || DEFAULT_SRC;

  if (!fs.existsSync(src)) {
    console.error(`源文件不存在: ${src}`);
    process.exit(1);
  }

  const txt = fs.readFileSync(src, 'utf8');
  const parts = txt.split(/\n### (MF-\d\d-\d\d)\s+([^\n]*)/);

  const cases = [];
  for (let i = 1; i < parts.length; i += 3) {
    const id = parts[i];
    const rawTitle = (parts[i + 1] || '').trim();
    const body = parts[i + 2] || '';

    let pri = '';
    const pm = rawTitle.match(/（(P\d)[^）]*）/) || rawTitle.match(/\((P\d)/);
    if (pm) pri = pm[1];
    else {
      const bm = body.match(/\|\s*(P\d)\s*\|/);
      if (bm) pri = bm[1];
    }

    const am = body.match(/\|\s*自动化\s*\|\s*([^|\n]+)/);
    const autoStr = am ? am[1].trim() : '';
    const scripts = [...autoStr.matchAll(/`([^`]+\.(?:js|py))`/g)]
      .map(m => m[1])
      .filter(s => fs.existsSync(path.join(E2E, s)));

    const module = id.slice(0, 5);
    const group = GROUP[module] || 'Z';

    // 共享执行组：若该用例被 sharedRun 覆盖，则不单独跑脚本
    const sr = sharedRunOf(id);

    let type, stage, needs = [];
    if (DB_CASES.has(id)) {
      type = 'db'; stage = 0;
    } else if (!scripts.length && !sr) {
      type = 'manual'; stage = 0;
    } else {
      const deps = new Set();
      for (const s of scripts) {
        for (const d of (ANALYZE_DEPS[s] || [])) deps.add(d);
      }
      needs = [...deps];
      type = needs.length ? 'analyze' : 'ui';
      stage = needs.length ? 1 : 0;
    }

    cases.push({
      id, module,
      priority: pri,
      title: rawTitle.replace(/（P\d[^）]*）/g, '').replace(/\(P\d\)/g, '').trim(),
      group, type, stage,
      scripts,
      // 共享执行：同组用例只跑一次脚本
      sharedRun: sr,
      // 执行时实际要跑的脚本（sharedRun 优先）
      runScript: sr ? SHARED_RUNS[sr].script : (scripts[0] || null),
      runnable: !!(sr || scripts.length),
      needsArtifacts: needs,
      // 需要业务参数（如 pda-review-inpage.js 的 --order）时标记，
      // 订单号由执行器从 flow-state 产物动态取，不写死（每次运行都变）
      needsOrder: !!(sr && SHARED_RUNS[sr].needsOrder),
      // 分析型用例读产物的哪个数组来判定（同脚本多用例时必填）
      verdictField: VERDICT_FIELD[id] || null,
      // 纯诊断脚本：只 print 不落盘，跑通即通过
      diagnostic: DIAGNOSTIC_SCRIPTS.has(sr ? SHARED_RUNS[sr].script : (scripts[0] || '')) || false,
    });
  }

  if (!cases.length) {
    console.error('未解析到任何用例，检查 Markdown 标题格式');
    process.exit(1);
  }

  const out = path.join(E2E, 'mf-manifest.json');
  fs.writeFileSync(out, JSON.stringify(cases, null, 2), 'utf8');

  // 统计
  const byGroup = {}, byType = {};
  for (const c of cases) {
    byGroup[c.group] = (byGroup[c.group] || 0) + 1;
    byType[c.type] = (byType[c.type] || 0) + 1;
  }

  // 实际执行脚本数：共享组算 1 次，独立用例各算 1 次
  // 注意：不能按脚本名去重。多条用例复用同一脚本（如 box-recon-final.py 被 4 条用）
  // 时仍需各跑一遍，按名去重会虚报省下的时间。
  const sharedNames = new Set(cases.filter(c => c.runnable && c.sharedRun).map(c => c.sharedRun));
  const independN = cases.filter(c => c.runnable && !c.sharedRun).length;
  const toRunN = independN + sharedNames.size;

  console.log(`\n生成 manifest: ${out}`);
  console.log(`用例总数: ${cases.length}`);
  console.log(`可执行: ${cases.filter(c => c.runnable).length} / 需人工或DB: ${cases.filter(c => !c.runnable).length}`);
  console.log(`\n按组: ${Object.entries(byGroup).sort().map(([k, v]) => `${k}=${v}`).join(' ')}`);
  console.log(`按类型: ${Object.entries(byType).sort().map(([k, v]) => `${k}=${v}`).join(' ')}`);
  console.log(`\n⭐ 实际执行脚本数: ${toRunN}（独立 ${independN} + 共享组 ${sharedNames.size}；若不共享需 ${cases.filter(c => c.runnable).length} 次）`);

  const shared = cases.filter(c => c.sharedRun);
  if (shared.length) {
    console.log(`\n共享执行组:`);
    for (const [name, cfg] of Object.entries(SHARED_RUNS)) {
      const n = cases.filter(c => c.sharedRun === name).length;
      console.log(`  ${name.padEnd(12)} → ${cfg.script.padEnd(24)} 覆盖 ${n} 条用例`);
    }
  }
}

main();

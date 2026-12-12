#!/usr/bin/env node
/**
 * WMS 用例并行执行器（manifest 驱动）
 *
 * 解决的痛点：
 *   39 个 UI 脚本各自 launchPersistentContext，profile 是 272MB 的**独占锁**，
 *   多进程启动直接 exitCode=21。所以历史上一律串行，83 条跑完要 40+ 分钟。
 *
 * 方案：
 *   主控进程起**一个** chrome（--remote-debugging-port），
 *   各 worker 子进程通过 CDP 连上它、各开一个 tab（page）。
 *   cookies/localStorage 天然共享，登录态无需重复注入。
 *   已实测：3 脚本并行 31.3s，串行 61.8s，提速 1.97x。
 *
 * 用法：
 *   node run-manifest.js                      # 并行跑全部可执行用例
 *   node run-manifest.js --serial              # 串行（基线对照，算耗时提升比）
 *   node run-manifest.js --group C,D           # 只跑指定组
 *   node run-manifest.js --concurrency 4       # 并发度（默认 3）
 *   node run-manifest.js --id MF-09-01         # 只跑单条
 *
 * 分组说明（group 字段）：
 *   A = 配置检查（只读，快）        S = 主流程串行链（有强依赖，组内串行）
 *   B = PDA 复核（依赖 S）          C = 出库箱查询（独立页）
 *   D = 出库计划（独立页）          E = 配货模式（独立页 + 造数）
 *
 * 注意：S 组内必须串行（下单→建波→释放→拣货有依赖），但 S 组与其他组可并行。
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const E2E = __dirname;
const MANIFEST = path.join(E2E, 'mf-manifest.json');
const PORT = Number(process.env.WMS_CDP_PORT || 9340);
const PROFILE = process.env.WMS_PROFILE
  || 'C:/Users/User/.workbuddy/wms-pc-ops/browser-profile';
const CHROME = process.env.WMS_CHROME
  || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT_DIR = path.join(E2E, '../../reports/e2e');

/** 组内是否允许并发：S 组有强依赖，必须串行 */
const SERIAL_GROUPS = new Set(['S']);

/**
 * 分析型脚本 → 结论判定规则
 *
 * ★ 为什么需要这张表：
 *   所有 `analyze` 类脚本（plan-db-compare.js / plan-calc-check.js / box-recon-*.py ...）
 *   **都没有 process.exit / sys.exit**，跑完一律返回 0。
 *   于是执行器把它们全判成 PASS —— 哪怕脚本里算出了 250 处差异。
 *   这是「假通过」，比失败更危险：报告显示全绿，实际缺陷被埋了。
 *
 * 判定口径：脚本把结论写到 reports/<file>，执行器读该字段，
 *   字段为空/0 → PASS；非空 → FAIL（并记录差异条数）。
 *   只认结构化字段，不 grep 控制台输出（输出格式随时会变）。
 */
const ANALYZE_VERDICT = {
  // 文件 → 判定字段（数组为空即通过）
  'plan-db-compare.json': { field: 'diffs', desc: 'DB vs 接口差异' },
  'plan-calc-check.json': { field: 'calcDiffs', desc: '数量折算差异' },
  'plan-export-compare.json': { field: 'missing', desc: '导出漏行' },
  'box-recon-final.json': { field: 'missingCodes', desc: '导出漏箱' },
};

/**
 * 读分析产物，给出 PASS/FAIL。
 * 找不到产物文件 → ERROR（不是 PASS！产物缺失说明脚本没真跑成功）。
 *
 * 判定字段来源（优先级从高到低）：
 *   1. manifest 里该用例显式写的 `verdictField`（同一脚本覆盖多条用例时必用）
 *   2. ANALYZE_VERDICT 里按产物文件名登记的字段
 *   3. 通用候选字段自动探测
 *
 * 例外：`diagnostic: true` 的用例是纯诊断脚本（只 print 不落盘），
 *   跑通即算通过，不找产物。这类脚本的结论要人看控制台输出。
 */
function analyzeVerdict(script, verdictField) {
  const base = path.basename(script).replace(/\.(js|py)$/, '');
  // 产物在 automation/reports（e2e 的上一级），不是项目根的 reports
  const repDir = path.join(E2E, '../reports');
  if (!fs.existsSync(repDir)) {
    return { status: 'ERROR', note: 'reports 目录不存在', diffs: -1, file: null };
  }

  const norm = (s) => s.replace(/[-_]/g, '').toLowerCase();
  const files = fs.readdirSync(repDir).filter(f => f.endsWith('.json'));
  const hit = files.find(f => f === `${base}.json`)
    || files.find(f => norm(f) === norm(`${base}.json`))
    || files.find(f => norm(f).startsWith(norm(base)));

  if (!hit) {
    return { status: 'ERROR', note: `未找到分析产物 ${base}.json`, diffs: -1, file: null };
  }

  const p = path.join(repDir, hit);
  let j;
  try {
    j = JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    return { status: 'ERROR', note: `产物解析失败: ${hit}`, diffs: -1, file: hit };
  }

  const rule = ANALYZE_VERDICT[hit] || {};
  const field = verdictField
    || rule.field
    || ['diffs', 'missing', 'calcDiffs', 'missingCodes', 'fails', 'errors']
      .find(f => Array.isArray(j[f]));

  if (!field) {
    const age = Math.round((Date.now() - fs.statSync(p).mtimeMs) / 1000);
    return { status: 'OK', note: `${hit} 无可判定字段（产物 ${age}s 前更新）`, diffs: 0, file: hit };
  }

  const v = j[field];
  const n = Array.isArray(v) ? v.length : (typeof v === 'number' ? v : (v ? 1 : 0));
  // 文案按字段名取，不按文件取——同一产物里 missing 和 diffs 含义完全不同
  const FIELD_DESC = {
    missing: '导出漏行',
    missingCodes: '导出漏箱',
    diffs: '字段/行值差异',
    qtyDiffs: '数量差异',
    calcDiffs: '折算差异',
    planDiffs: '计划数量差异',
  };
  const desc = FIELD_DESC[field] || rule.desc || field;
  return {
    // FAIL = 脚本跑通了、断言不成立（检出真实缺陷）。与 ERROR（跑不起来）必须分开统计，
    // 否则「环境问题」和「产品缺陷」会混在一个失败数里，看不出该找研发还是找运维。
    status: n === 0 ? 'OK' : 'FAIL',
    note: n === 0 ? `${desc} 0 处` : `${desc} ${n} 处`,
    diffs: n,
    file: hit,
    field,
  };
}

/**
 * 组间执行顺序（不是字母序！）
 *
 * A 配置检查、C 出库箱、D 出库计划、E 配货模式 都是只读/独立造数，跑在前面。
 * S 主流程必须早于 B PDA 复核：S 把单子推到「待复核」是 B 的前置条件。
 * 若按字母序 A→B→C→D→E→S，B 会在 S 之前跑，永远扫不到单（必然 FAIL，
 * 且会被误判成「PDA 复核功能坏了」）。
 */
const GROUP_ORDER = ['A', 'C', 'D', 'E', 'S', 'B'];

function parseArgs(argv) {
  const a = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k.startsWith('--')) {
      const key = k.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) { a[key] = next; i++; }
      else a[key] = true;
    } else a._.push(k);
  }
  return a;
}

async function startChrome() {
  const args = [
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${PROFILE}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    'about:blank',
  ];
  const proc = spawn(CHROME, args, { detached: false, stdio: 'ignore' });
  // 等 CDP 端口就绪
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (r.ok) {
        const v = await r.json();
        return { proc, browser: v.Browser, ws: v.webSocketDebuggerUrl };
      }
    } catch (e) { /* 继续等 */ }
    await new Promise(r => setTimeout(r, 500));
  }
  proc.kill('SIGTERM');
  throw new Error(`CDP 端口 ${PORT} 未在 40s 内就绪。可能 profile 被占用（先关掉其它 chrome 窗口）`);
}

/**
 * 跑一个脚本子进程。
 *
 * ⚠️ 踩过的坑（2026-12-11，跨夜 20 小时）：
 *   `wave-run-verify.js` 末尾只调 `closeBrowser()`，没有 `process.exit()`。
 *   CDP 模式下 `closeBrowser` 只关 tab，**CDP WebSocket 连接仍占用事件循环**，
 *   Node 进程永不退出 → 执行器一直等 close 事件 → 卡死 20 小时。
 *
 *   根因：只 kill 父进程不足以杀掉 chrome 子进程树，且 SIGTERM 常被忽略。
 *
 * 修复三层保险：
 *   1. `detached: true` + 杀**进程组**（-pid），连带 chrome 子进程一起杀
 *   2. 超时后先 SIGTERM，3s 后 SIGKILL 兜底
 *   3. 用 `Promise.race` 强制返回，不依赖子进程真的退出
 */
/**
 * 按扩展名选解释器。
 *
 * 历史坑：执行器早期一律用 `node` 启动，6 个 Python 分析脚本（box-recon-*.py）
 * 直接被 node 当 JS 解析，报 `SyntaxError: Unexpected string` + 一段
 * `at Function.executeUserEntryPoint [as runMain]` 堆栈——看着像脚本坏了，
 * 实际是解释器选错。判断脚本语言只看扩展名，不要猜。
 */
function resolveInterp(script) {
  const ext = path.extname(script).toLowerCase();
  if (ext === '.py') return process.env.WMS_PYTHON || 'python';
  if (ext === '.ps1') return 'powershell';
  if (ext === '.sh') return 'bash';
  return 'node';
}

/**
 * 为脚本自动推导运行参数。
 *
 * 背景：`pda-review-inpage.js` 必须传 `--order <订单号>`，否则直接 exit(1) 只打印用法。
 * 早期 manifest 里 B 组 3 条用例均无参数，导致必然失败——但失败原因是「没给参数」，
 * 与 PDA 复核功能好坏无关，属建模缺口。
 *
 * 取数规则（按优先级）：
 *   1. manifest 里显式写的 `args` 数组，原样使用
 *   2. 脚本声明了 `needsOrder: true` → 从最近的 flow-state-*.json 里取
 *      最后一条 `readyForReview === true` 的订单号（就是 S 组刚推到「待复核」的那单）
 *
 * 为什么从产物取而不是写死订单号：订单号每次运行都变，写死必然过期。
 */
function resolveScriptArgs(c) {
  if (Array.isArray(c.args) && c.args.length) return c.args;
  if (!c.needsOrder) return [];

  const repDir = path.join(E2E, '../reports');
  if (!fs.existsSync(repDir)) return [];
  const files = fs.readdirSync(repDir)
    .filter(f => /^flow-state-.*\.json$/.test(f))
    .map(f => ({ f, m: fs.statSync(path.join(repDir, f)).mtimeMs }))
    .sort((a, b) => b.m - a.m);

  for (const { f } of files) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(repDir, f), 'utf8'));
      if (j.readyForReview && j.orderNo) return ['--order', j.orderNo];
    } catch (e) { /* 跳过坏产物 */ }
  }
  return [];
}

function runScript(script, timeoutMs = 600000, extraArgs = []) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const interp = resolveInterp(script);
    const p = spawn(interp, [path.join(E2E, script), ...extraArgs], {
      cwd: E2E,
      env: { ...process.env, WMS_CDP_PORT: String(PORT) },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,   // 关键：独立进程组，便于整组杀
    });
    let out = '', err = '';
    let settled = false;
    /** 是否已触发超时（用于把结果标为 TIMEOUT，而不是把被杀的退出码当正常结束） */
    let timedOut = false;

    const finish = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(termTimer);
      clearTimeout(killTimer);
      resolve({
        script,
        // 超时后进程被 SIGTERM/SIGKILL 杀掉，退出码是 1/-1/143 等，
        // 不能当"脚本自己失败"处理，统一标 TIMEOUT 便于区分。
        code: timedOut ? 'TIMEOUT' : code,
        dur: Date.now() - t0,
        tail: (out + err).split('\n').filter(Boolean).slice(-4).join(' | ').slice(0, 400),
      });
    };

    // 超时处理：先温和再强杀，最后强制返回
    let termTimer = setTimeout(() => {
      timedOut = true;
      killGroup(p.pid, 'SIGTERM');
      killTimer = setTimeout(() => {
        killGroup(p.pid, 'SIGKILL');
        // 即使还没退出也强制收尾，避免无限等待（跨夜 20 小时的教训）
        setTimeout(() => finish('TIMEOUT'), 2000);
      }, 3000);
    }, timeoutMs);
    let killTimer = null;

    p.stdout.on('data', d => { out += d.toString(); });
    p.stderr.on('data', d => { err += d.toString(); });
    p.on('close', code => finish(code));
    p.on('error', e => { err += e.message; finish('SPAWN_ERROR'); });
  });
}

/** 杀整个进程组（含 chrome 子进程），POSIX 与 Windows 都要能用 */
function killGroup(pid, signal) {
  if (!pid) return;
  try {
    // POSIX：负 pid = 整个进程组
    if (process.platform !== 'win32') {
      process.kill(-pid, signal);
      return;
    }
  } catch (e) { /* 忽略，走下面的 taskkill */ }
  try {
    // Windows：/T 杀子进程树，/F 强制
    const args = ['/PID', String(pid), '/T'];
    if (signal === 'SIGKILL') args.push('/F');
    spawn('taskkill', args, { stdio: 'ignore' });
  } catch (e) { /* 尽力而为 */ }
}

/**
 * 跑一条用例。
 *
 * 两种模式：
 * - **共享执行**（sharedRun 非空）：该用例所属的组只跑一次脚本，结果分发给组内所有用例。
 *   为什么：flow-state-trace.js 一次跑完整主流程，输出 16 个节点的状态，
 *   天然覆盖 MF-01-01~MF-07-03 的全部断言。若每条件各跑一遍，
 *   不仅浪费 15×5 分钟，还会因「前一条已推进到终态」导致后续全部超时失败。
 * - **独立执行**：正常跑自己的脚本。
 */
async function runCase(c, timeoutMs, cache, coverCount) {
  // 共享执行：查缓存，没有则跑一次
  if (c.sharedRun) {
    const key = `shared:${c.sharedRun}`;
    // ★ 必须缓存 Promise，不能缓存结果。
    //   组内并发时 3 条用例几乎同时进到这里，若先 await 再 set，
    //   三者都会看到 cache.has()===false，各跑一遍 → 共享执行失效。
    //   实测：B 组 3 条并发时跑了 3 次（8.9/9.0/9.1s），本该只跑 1 次。
    if (!cache.has(key)) {
      const t0 = Date.now();
      const p = runScript(c.runScript, timeoutMs, resolveScriptArgs(c)).then(r => {
        const rec = {
          id: `[shared]${c.sharedRun}`,
          module: c.module,
          priority: c.priority,
          title: `${c.runScript}（共享执行，覆盖多条用例）`,
          group: c.group,
          dur: Date.now() - t0,
          status: r.code === 0 ? 'OK' : 'ERROR',
          scripts: [r],
          error: r.code === 0 ? '' : r.tail,
          shared: true,
        };
        const mark = rec.status === 'OK' ? '✓' : '✗';
        console.log(`  [共享] ${mark} ${c.sharedRun.padEnd(12)} ${fmtDur(rec.dur).padStart(7)}  ${c.runScript}（覆盖 ${coverCount} 条用例）`);
        return rec;
      });
      cache.set(key, p);
    }
    const shared = await cache.get(key);
    // 分发结果：每条用例的耗时记为 0（不重复计），但保留状态
    return {
      id: c.id,
      module: c.module,
      priority: c.priority,
      title: c.title,
      group: c.group,
      dur: 0,
      status: shared.status,
      scripts: shared.scripts,
      error: shared.error,
      sharedRun: c.sharedRun,
    };
  }

  // 独立执行
  // 注意：只有主脚本（c.runScript）需要业务参数（如 --order），
  // 辅助脚本（h5-probe.js / scan-order-raw.js）是纯采集，传 --order 反而会报错。
  const t0 = Date.now();
  const results = [];
  for (const s of c.scripts) {
    const r = await runScript(s, timeoutMs, s === c.runScript ? resolveScriptArgs(c) : []);
    results.push(r);
    if (r.code !== 0) break;
  }
  const failed = results.filter(r => r.code !== 0);

  // 分析型用例：退出码恒为 0，必须读产物才能判定（否则全是假通过）
  if (c.type === 'analyze' && !failed.length) {
    // 纯诊断脚本（只 print 不落盘）：跑通即通过，结论需人看控制台
    if (c.diagnostic) {
      return {
        id: c.id,
        module: c.module,
        priority: c.priority,
        title: c.title,
        group: c.group,
        dur: Date.now() - t0,
        status: 'OK',
        scripts: results,
        error: '',
        verdict: '诊断脚本已执行（结论见控制台输出）',
      };
    }
    const v = analyzeVerdict(c.runScript, c.verdictField);
    return {
      id: c.id,
      module: c.module,
      priority: c.priority,
      title: c.title,
      group: c.group,
      dur: Date.now() - t0,
      status: v.status,
      scripts: results,
      error: v.status === 'OK' ? '' : v.note,
      verdict: v.note,
    };
  }

  return {
    id: c.id,
    module: c.module,
    priority: c.priority,
    title: c.title,
    group: c.group,
    dur: Date.now() - t0,
    status: failed.length ? 'ERROR' : 'OK',
    scripts: results,
    error: failed.length ? failed[0].tail : '',
  };
}

/** 并发池：限制同时运行的任务数 */
async function pool(items, limit, fn, onDone) {
  const results = new Array(items.length);
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const i = idx++;
      if (i >= items.length) return;
      results[i] = await fn(items[i], i);
      if (onDone) onDone(results[i], i, items.length);
    }
  });
  await Promise.all(workers);
  return results;
}

function fmtDur(ms) {
  if (ms < 1000) return ms + 'ms';
  if (ms < 60000) return (ms / 1000).toFixed(1) + 's';
  return Math.floor(ms / 60000) + 'm' + Math.round((ms % 60000) / 1000) + 's';
}

(async () => {
  const a = parseArgs(process.argv.slice(2));
  const serial = !!a.serial;
  const concurrency = Number(a.concurrency || 3);
  // 默认 10 分钟。为什么不是 5 分钟：flow-state-trace.js 单跑需 4~5 分钟，
  // 卡在 300s 边界会随机超时（实测 14 条共享用例全 FAIL）。
  // 数据库/导出类脚本更慢，统一放宽到 600s，避免误判。
  const timeoutMs = Number(a.timeout || 600000);

  if (!fs.existsSync(MANIFEST)) {
    throw new Error(`manifest 不存在: ${MANIFEST}（先跑 build-manifest 生成）`);
  }
  let all = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));

  // 过滤
  if (a.group) {
    const gs = String(a.group).split(',').map(s => s.trim().toUpperCase());
    all = all.filter(c => gs.includes(c.group));
  }
  if (a.id) {
    const ids = String(a.id).split(',').map(s => s.trim());
    all = all.filter(c => ids.includes(c.id));
  }
  if (a.runonly !== 'false') {
    all = all.filter(c => c.runnable);
  }

  if (!all.length) {
    console.log('没有匹配的用例（检查 --group / --id，或用 --runonly false 包含人工用例）');
    return;
  }

  console.log(`\n${'='.repeat(70)}`);
  console.log(`  WMS 用例执行器  |  ${serial ? '串行基线' : `并行 ${concurrency} 并发`}`);
  console.log(`  用例 ${all.length} 条 | 分组 ${[...new Set(all.map(c => c.group))].sort().join(',')}`);

  // 统计实际执行次数。
  // ★ 只对「共享执行」去重，独立用例一律按条数算——哪怕它们用同一个脚本。
  //   反例（曾经算错）：`box-recon-final.py` 被 4 条用例引用，按脚本名去重会算成 1 次，
  //   但这 4 条必须各跑一遍（每次断言点不同）。少算会虚报省下的时间。
  const sharedGroups = new Set();
  let independentN = 0;
  for (const c of all) {
    if (!c.runnable) continue;
    if (c.sharedRun) sharedGroups.add(c.sharedRun);
    else independentN++;
  }
  const execN = independentN + sharedGroups.size;
  console.log(`  实际执行 ${execN} 次（独立 ${independentN} 次 + 共享组 ${sharedGroups.size} 个）`);
  console.log(`${'='.repeat(70)}\n`);

  const chrome = await startChrome();
  console.log(`chrome 就绪: ${chrome.browser}\n`);

  const t0 = Date.now();
  const report = { mode: serial ? 'serial' : `parallel-${concurrency}`, startedAt: new Date().toISOString(), groups: {}, stages: {} };
  let done = 0;
  /** 共享执行缓存：同一 sharedRun 只跑一次 */
  const sharedCache = new Map();

  const onDone = (r) => {
    done++;
    if (r.sharedRun) return; // 共享执行的打印在 runCase 里，这里跳过
    const mark = r.status === 'OK' ? '✓' : '✗';
    console.log(`  [${String(done).padStart(2)}/${all.length}] ${mark} ${r.id.padEnd(12)} ${fmtDur(r.dur).padStart(7)}  ${r.title.slice(0, 32)}`);
  };

  // 两阶段执行：
  //   stage 0 = 采集型（UI 脚本，产出 json/xlsx 产物）→ 可全并行
  //   stage 1 = 分析型（读产物做比对，自身不起浏览器）→ 必须等 stage 0 全部完成
  // 若跳过 stage 划分，分析脚本会因「产物不存在」在 500ms 内全部失败（历史踩坑）。
  const stages = [0, 1].filter(s => all.some(c => (c.stage || 0) === s));

  for (const stage of stages) {
    const stageCases = all.filter(c => (c.stage || 0) === stage);
    if (!stageCases.length) continue;

    const stageName = stage === 0 ? '采集（UI）' : '分析（读产物）';
    console.log(`\n${'#'.repeat(70)}`);
    console.log(`# 阶段 ${stage}: ${stageName} — ${stageCases.length} 条`);
    console.log(`${'#'.repeat(70)}`);

    const byGroup = {};
    for (const c of stageCases) (byGroup[c.group] = byGroup[c.group] || []).push(c);

    // 逐组执行；组间串行（避免造数互相干扰），组内按 SERIAL_GROUPS 决定并发
    // 组序按 GROUP_ORDER，未列出的组排在最后（保持稳定顺序）
    const orderedGroups = Object.keys(byGroup).sort((x, y) => {
      const ix = GROUP_ORDER.indexOf(x), iy = GROUP_ORDER.indexOf(y);
      return (ix < 0 ? 99 : ix) - (iy < 0 ? 99 : iy) || x.localeCompare(y);
    });
    for (const g of orderedGroups) {
      const cases = byGroup[g];
      const limit = (serial || SERIAL_GROUPS.has(g)) ? 1 : concurrency;
      console.log(`\n--- 组 ${g}（${cases.length} 条，并发 ${limit}）---`);
      const gt = Date.now();
      const res = await pool(cases, limit, c => runCase(c, timeoutMs, sharedCache, cases.filter(x => x.sharedRun === c.sharedRun).length), onDone);
      const gDur = Date.now() - gt;
      const okN = res.filter(r => r.status === 'OK').length;
      // 组耗时口径：共享执行只算一次（用实际 wall clock，不累加各用例 dur）
      console.log(`组 ${g} 完成: ${okN}/${res.length} 通过，耗时 ${fmtDur(gDur)}`);
      report.groups[`${stage}-${g}`] = { stage, group: g, duration: gDur, total: res.length, ok: okN, cases: res };
      report.stages[stage] = (report.stages[stage] || 0) + gDur;
    }
  }

  const total = Date.now() - t0;
  const allCases = Object.values(report.groups).flatMap(g => g.cases);
  const okCount = allCases.filter(c => c.status === 'OK').length;
  // 三态：OK 通过 / FAIL 检出缺陷 / ERROR 跑不起来无法判定
  const failCount = allCases.filter(c => c.status === 'FAIL').length;
  const errCount = allCases.filter(c => c.status === 'ERROR').length;

  report.totalDuration = total;
  report.total = allCases.length;
  report.ok = okCount;
  report.failed = failCount;
  report.error = errCount;

  console.log(`\n${'='.repeat(70)}`);
  console.log(`  总耗时: ${fmtDur(total)}`);
  console.log(`  通过 ${okCount}/${allCases.length}` +
    (failCount ? `  |  检出缺陷 ${failCount}` : '') +
    (errCount ? `  |  执行异常 ${errCount}` : ''));
  console.log(`${'='.repeat(70)}\n`);

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const outFile = path.join(OUT_DIR, `run-${report.mode}-${stamp}.json`);
  fs.writeFileSync(outFile, JSON.stringify(report, null, 2), 'utf8');
  console.log(`报告: ${outFile}`);

  // 失败清单：把「检出缺陷」和「执行异常」分开列，处置方向完全不同
  const fails = allCases.filter(c => c.status === 'FAIL');
  const errs = allCases.filter(c => c.status === 'ERROR');

  if (fails.length) {
    console.log('\n检出缺陷（脚本跑通、断言不成立 → 找研发）:');
    fails.forEach(f => console.log(`  ${f.id} ${f.title.slice(0, 40)}\n    ${(f.verdict || f.error).slice(0, 200)}`));
  }
  if (errs.length) {
    console.log('\n执行异常（脚本未跑通 → 先查环境/产物/参数）:');
    errs.forEach(f => console.log(`  ${f.id} ${f.title.slice(0, 40)}\n    ${f.error.slice(0, 200)}`));
  }

  // 收尾：关掉主控 chrome
  try { chrome.proc.kill('SIGTERM'); } catch (e) {}
  await new Promise(r => setTimeout(r, 1500));
  process.exit((fails.length + errs.length) ? 1 : 0);
})().catch(e => {
  console.error('\n[执行器失败]', e.message);
  process.exit(2);
});

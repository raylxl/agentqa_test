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
 *   node run-manifest.js --global-limit 5      # 全局并发额度（组间并行共用，默认=并发度）
 *   node run-manifest.js --id MF-09-01         # 只跑单条
 *
 * 分组说明（group 字段）：
 *   A = 配置检查（只读，快）        S = 主流程串行链（有强依赖，组内串行）
 *   B = PDA 复核（依赖 S）          C = 出库箱查询（独立页）
 *   D = 出库计划（独立页）          E = 配货模式（独立页 + 造数）
 *
 * 注意：S 组内必须串行（下单→建波→释放→拣货有依赖），但 S 组与其他组可并行。
 */
const { spawn, spawnSync } = require('child_process');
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

/**
 * 支持的命令行参数白名单。
 * ★ 用途：传了不认识的参数时直接报错退出，而不是静默跑全量。
 *   2026-12-15 实际踩到：`--only=MF-11-07` 被忽略 → 跑全量 → 白等 18 分钟。
 * 新增参数时务必同步这里，否则自己也会被拦。
 */
const KNOWN_ARGS = new Set([
  'id', 'group', 'serial', 'concurrency', 'timeout', 'runonly',
  'src', 'verbose', 'dry',
  // 组间并行后的全局并发额度（2026-12-16）。默认等于 --concurrency，不放大。
  // 只有确认内存充足（>16GB）才建议手动抬到 5~6。
  'globalLimit', 'global-limit',
]);

/** 本轮起始时间戳，用于判断分析脚本读的产物是不是本轮采的 */
const RUN_START = Date.now();

/** 组内是否允许并发：S 组有强依赖，必须串行 */
const SERIAL_GROUPS = new Set(['S', 'T']);

/**
 * 为什么 T 组必须整组串行（2026-12-15 全量基线实测后定）：
 *
 *   MF-13-01~07 七条用例**共用同一个脚本** `toc-full-chain.js`（一条全链路覆盖 7 条断言组）。
 *   组内并发 3 → 同一脚本被同时放出 3 份，各自去下不同的交易出库单、抢同一批库存与
 *   同一个浏览器上下文，结果**三条全部 604s 超时**，日志停在 `TOC-18`（链路其实已跑完，
 *   只是被别的高频请求饿死）。
 *
 *   单独跑 `--id MF-13-01` **8m10s 通过** —— 证明脚本本身没问题，是并发调度问题。
 *   与 12-13 那次「E 组 3h43m 跑不动」同源：**同脚本多用例被同时放出**。
 *
 *   单条就要 8 分钟，7 条并发毫无收益（都超时），串行反而稳。
 */

/**
 * 互斥组：同一互斥组的用例必须**串行**，不能并发。
 *
 * ★ 为什么需要（2026-12-12 用户要求）：
 *   「尽量拆分用例没有关联性；如有关联功能但场景不一样，数据单独造，不要使用同一个数据」。
 *
 *   两类用例需要互斥：
 *   1. **会写数据的用例**（新增/删除/禁用配置、提交导出任务、下单）
 *      —— 并发时互相踩数据。例如 E 组 3 个脚本都会「新增配货模式配置」，
 *      并发跑会撞同名/同编码唯一校验，把彼此搞成失败。
 *   2. **读同一份可变数据的用例**
 *      —— 前一条改了数据，后一条的断言基准就变了。
 *
 *   两类用例如果**不共享数据**（各造各的），可以放不同互斥组，各自串行但组间并行。
 *   如果确实共用同一份数据，必须放在同一个互斥组里串行。
 */
const MUTEX_GROUPS = [
  // 配货模式匹配池：MF-11-05 会写库（建 DUPBASE 基线配置）、MF-11-11 会读匹配池并下单，
  // MF-11-18 会**临时停用 DP01** 验证「停用后匹配不到」（场景C），
  // 三者动的是同一张配置表的匹配池，必须串行。
  //
  // ★ MF-11-18 必须在本组（2026-12-13 补入）：
  //   它中途把 DP01 置为停用，而 MF-11-11 的整个断言前提就是「DP01 启用且优先级最高」。
  //   两者并发 → DP01 被停用的瞬间，MF-11-11 连下 3 单会全部匹配不到，
  //   必然假失败，且报错只会说「未命中 DP01」，**完全不会指向真凶**。
  //   2026-12-13 那轮侥幸通过，只是因为 MF-11-11 恰好在互斥桶里先跑完——
  //   靠运气不是靠设计。
  //
  // ★ MF-11-01 已移出本组（2026-12-12）：它只打开新增弹窗读优先级回读值，
  //   末尾按 Esc 退出、**从不点保存**，对库零写入，也不需要匹配池，
  //   放进来纯属浪费并行度（实测它单独跑 60 分钟，拖累整组）。
  ['MF-11-05', 'MF-11-11', 'MF-11-18'],
  // 导出任务：提交后要等异步闭环，并发会抢同一个导出队列
  ['MF-09-10'],
];

/** 用例 id → 互斥组序号（无则 null） */
function mutexOf(id) {
  for (let i = 0; i < MUTEX_GROUPS.length; i++) {
    if (MUTEX_GROUPS[i].includes(id)) return i;
  }
  return null;
}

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
  'box-recon-final.json': { field: 'only_page', desc: '页面有导出无' },
};

/**
 * 分析型脚本的输入产物 → 哪个采集脚本负责产出它。
 *
 * ★ 为什么需要这张表：
 *   有些采集脚本（如 box-snapshot-now.js）没有映射到任何用例——它只负责抓快照，
 *   本身不承载断言。但 C 组 4 个分析用例全都读它产出的 api-box-now.json。
 *   结果整轮跑完，stage 0 没人调它，stage 1 读到 53 小时前的旧快照，
 *   4 条用例全报"产物过期"（实测 2026-12-12：3196 分钟）。
 *
 *   这不是脚本坏，是**依赖没建模**。产物过期时自动补一次采集，
 *   比报 ERROR 让人手工处理更接近"一键跑"的目标。
 */
const ARTIFACT_PRODUCER = {
  'api-box-now.json': 'box-snapshot-now.js',
  'page-box-now.json': 'box-snapshot-now.js',
  'api-plan-full.json': 'plan-fetch-full.js',
  // ★★ 2026-12-16 补：出库箱**导出文件**的生产者。
  //
  //   为什么必须补：MF-09-11/12/13/16 依赖 `downloads/*.xlsx`，
  //   而 box-recon-final.py 有「导出必须与本轮接口快照同一时点」的前置校验，
  //   导出比快照旧 2h 就 dump_and_exit，只写 MF09-PRE / MF09-FRESH 两条断言。
  //
  //   旧映射里只登记了快照的生产者 → 补采集只刷新 api-box-now.json，
  //   **导出文件永远不动**，落后时间反而越补越大（12-15 10.3h → 12-16 18.3h），
  //   4 条用例因此恒 ERROR「产物中找不到断言 MF09-11-1」。
  //
  //   box-export-fresh.js 干的就是「清筛选 → 全量导出 → 等完成 → 下载」，
  //   产出即与快照同时点的 xlsx，正好补上这一环。
  //
  //   ⚠️ 顺序要求：必须先刷新快照、再导出（导出的新鲜度是相对快照比对的）。
  //   故在 producersFor 里保证 box-snapshot-now 排在 box-export-fresh 之前。
  'downloads/*.xlsx': 'box-export-fresh.js',
};

/**
 * 产物新鲜度校验
 *
 * ★ 为什么必须有：
 *   分析型脚本读的是「上一次采集」的产物。如果产物太旧，比对的其实是
 *   「新 DB vs 旧快照」，会报出一堆假差异，且看着非常像产品缺陷。
 *   实测（2026-12-12）：`api-plan-full.json` 16:41 生成，18:16 才跑比对，
 *   期间主流程又下了单，结果报「请求数量差 10 处、整数差 2 处」——
 *   全是快照过期导致的假差异，差点当缺陷报给研发。
 *
 * ★ 阈值怎么定：不能用「本轮启动时间」，否则单跑比对时刚采的产物也会被判过期
 *   （实测：采集完 2 分钟就单跑比对，报「早 2 分钟」）。
 *   改为「产物 age 上限」：默认 60 分钟，可用 WMS_ARTIFACT_TTL_MIN 覆盖。
 *   整轮跑（stage0 采完立刻 stage1）天然满足；手工单跑比对时给足窗口。
 */
const ARTIFACT_TTL_MIN = Number(process.env.WMS_ARTIFACT_TTL_MIN || 60);

function checkArtifactFreshness(script) {
  const base = path.basename(script).replace(/\.(js|py)$/, '');
  const repDir = path.join(E2E, '../reports');
  if (!fs.existsSync(repDir)) return null;

  // 分析脚本读的上游快照
  const INPUTS = {
    'plan-db-compare': ['api-plan-full.json'],
    'plan-calc-check': ['api-plan-full.json'],
    'plan-export-compare': ['api-plan-full.json'],
    // ★ 2026-12-16：box-recon-final 还要读**导出文件**。
    //   只查两个 json 快照是不够的：快照刷新后导出仍是旧的，
    //   脚本的 MF09-FRESH 会拦下来（导出早于快照 >2h）→ 4 条用例恒 ERROR。
    'box-recon-final': ['api-box-now.json', 'page-box-now.json', 'downloads/*.xlsx'],
    'box-recon-extra': ['api-box-now.json'],
    'box-recon-root': ['api-box-now.json'],
  };
  const inputs = INPUTS[base] || [];
  const stale = [];
  for (const f of inputs) {
    const p = path.join(repDir, f);
    let target = p;
    if (f.includes('*')) {
      // 通配符（如 downloads/*.xlsx）：取该目录下最新的匹配文件
      const dir = path.dirname(p);
      const pat = path.basename(p);
      if (!fs.existsSync(dir)) { stale.push(`${f}（目录不存在）`); continue; }
      const re = new RegExp('^' + pat.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
      const cands = fs.readdirSync(dir).filter(n => re.test(n))
        .map(n => ({ n, m: fs.statSync(path.join(dir, n)).mtimeMs }))
        .sort((a, b) => b.m - a.m);
      if (!cands.length) { stale.push(`${f}（无匹配文件）`); continue; }
      target = path.join(dir, cands[0].n);
    }
    if (!fs.existsSync(target)) continue;
    const ageMin = (Date.now() - fs.statSync(target).mtimeMs) / 60000;
    if (ageMin > ARTIFACT_TTL_MIN) {
      stale.push(`${f}（已 ${Math.round(ageMin)} 分钟，超 ${ARTIFACT_TTL_MIN} 分钟）`);
    }
  }
  return stale.length ? stale : null;
}

/** 过期产物 → 需要补跑的采集脚本（去重、按依赖顺序排序） */
function producersFor(staleList) {
  const out = [];
  for (const s of staleList || []) {
    const f = s.split('（')[0];
    const prod = ARTIFACT_PRODUCER[f];
    if (prod && !out.includes(prod)) out.push(prod);
  }
  const SNAP = 'box-snapshot-now.js';
  const EXPORT = 'box-export-fresh.js';
  // ★★ 2026-12-16：顺序有硬要求 —— 快照必须先于导出。
  //   box-recon-final 的新鲜度判据是「导出 mtime ≥ 快照 mtime − 2h」，
  //   若先导出、后刷快照，新快照又会把刚导出的文件判成"过期"（白导一次）。
  //   故只要这轮要重导，就把快照排到最前、导出排到最后。
  if (!out.includes(EXPORT)) return out;
  const others = out.filter(x => x !== SNAP && x !== EXPORT);
  return [SNAP, ...others, EXPORT];
}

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
 *
 * ★ `type: 'db'` 用例（2026-12-14 新增）：
 *   由 db-checks.js 一次查库产出统一产物，用例靠 `verdictIds` 认领自己的断言。
 *   判定直接看 asserts 里这些 id 的 pass 字段——这是唯一不需要解释的判据形式，
 *   不存在「字段找不到就静默通过」的余地。
 */
function dbVerdict(verdictFile, verdictIds) {
  const repDir = path.join(E2E, '../reports');
  const file = verdictFile || 'db-checks.json';
  const p = path.join(repDir, file);
  if (!fs.existsSync(p)) {
    return { status: 'ERROR', note: `未找到 DB 核对产物 ${file}`, diffs: -1, file };
  }
  let j;
  try { j = JSON.parse(fs.readFileSync(p, 'utf8')); }
  catch (e) { return { status: 'ERROR', note: `产物解析失败: ${file}`, diffs: -1, file }; }

  // 产物必须是本轮新生成的，否则是「读旧结论」的假通过
  const ageMin = (Date.now() - fs.statSync(p).mtimeMs) / 60000;
  if (ageMin > ARTIFACT_TTL_MIN) {
    return {
      status: 'ERROR', diffs: -1, file,
      note: `DB 产物已 ${Math.round(ageMin)} 分钟未更新（超 ${ARTIFACT_TTL_MIN} 分钟），结论不可信`,
    };
  }

  const asserts = Array.isArray(j.asserts) ? j.asserts : null;
  if (!asserts) {
    return { status: 'ERROR', note: `产物 ${file} 缺 asserts 数组`, diffs: -1, file };
  }
  if (Array.isArray(verdictIds) && verdictIds.length) {
    // ★★ 2026-12-16 新增「条件断言」：id 前加 `?` 表示**该断言只在特定样本下产出**。
    //
    //   背景：db-checks.js 里有些断言是**条件分支产物**，例如
    //     · MF00-01-3  只在「存在配货模式被清空的计划」时才 add（全打标就没有）
    //     · MF06-01-2  只在「本轮生成了 check_pack_detail 明细」时才 add
    //     · MF06-04-1/2 只在「有 status=400 待复核计划」时才 add
    //   这些不是脚本没跑通，而是**本轮样本不具备触发条件**。
    //   旧逻辑把它们当必需断言 → 找不到就判 ERROR，
    //   每次都是「执行异常」，反复当环境问题排查（已耗多轮）。
    //
    //   语义：
    //     `?MF00-01-3` 未产出 → 视为「条件不成立、不适用」→ 不计失败
    //     `?MF00-01-3` 有产出 → **照常严格判定**（pass=false 仍判 FAIL）
    //   必需断言（无 `?`）保持原样：找不到就是 ERROR（脚本真出问题）。
    const REQUIRED = verdictIds.map(String).filter(id => !id.startsWith('?'));
    const OPTIONAL = verdictIds.map(String).filter(id => id.startsWith('?')).map(id => id.slice(1));
    const absentReq = REQUIRED.filter(id => !asserts.some(x => x.id === id));
    if (absentReq.length) {
      return {
        status: 'ERROR', diffs: -1, file,
        note: `产物中找不到断言 ${absentReq.join('/')}（实际有 ${asserts.map(x => x.id).join('/')}）`,
      };
    }
    const mine = asserts.filter(x => REQUIRED.includes(x.id) || OPTIONAL.includes(x.id));
    const absentOpt = OPTIONAL.filter(id => !asserts.some(x => x.id === id));
    const bad = mine.filter(x => !x.pass);
    const notRun = mine.filter(x => x.skipped);
    const optNote = absentOpt.length ? `；条件未触发不适用：${absentOpt.join('/')}` : '';
    if (notRun.length) {
      return {
        status: 'ERROR', diffs: -1, file,
        note: `${notRun.length} 条断言未执行：` + notRun.map(x => `${x.id}: ${x.actual}`).join('；').slice(0, 300) + optNote,
      };
    }
    return {
      status: bad.length ? 'FAIL' : 'OK',
      diffs: bad.length,
      file,
      note: (bad.length
        ? bad.map(x => `${x.id}: ${x.actual}`).join('；').slice(0, 400)
        : `${mine.length} 条断言全部成立（${mine.map(x => x.id).join('/')}）`) + optNote,
    };
  }

  const bad = asserts.filter(x => !x.pass);
  return {
    status: bad.length ? 'FAIL' : 'OK',
    diffs: bad.length,
    file,
    note: bad.length ? bad.map(x => `${x.id}: ${x.actual}`).join('；').slice(0, 400)
      : `${asserts.length} 条断言全部成立`,
  };
}
function analyzeVerdict(script, verdictField, verdictFile, verdictIds) {
  const base = path.basename(script).replace(/\.(js|py)$/, '');
  // 产物在 automation/reports（e2e 的上一级），不是项目根的 reports
  const repDir = path.join(E2E, '../reports');
  if (!fs.existsSync(repDir)) {
    return { status: 'ERROR', note: 'reports 目录不存在', diffs: -1, file: null };
  }

  // ★ 产物定位：优先用 manifest 显式声明的 verdictFile。
  //   踩过的坑（2026-12-13）：只按脚本名做前缀匹配，
  //   `tc167-review-matrix.js` 有 5 个产物（-B/-C/-D/-all/-fallback），
  //   `startsWith` 会把它们全命中同一个文件 → 6 条用例共享一份结论，
  //   只要那份是 PASS，6 条全 PASS——典型的假通过。
  //   同理 `tc163-wave-rule-match.js` 有 -163 / -165 两份产物。
  let hit = null;
  if (verdictFile) {
    hit = fs.existsSync(path.join(repDir, verdictFile)) ? verdictFile : null;
    if (!hit) {
      return { status: 'ERROR', note: `未找到声明的产物 ${verdictFile}`, diffs: -1, file: verdictFile };
    }
  } else {
    const norm = (s) => s.replace(/[-_]/g, '').toLowerCase();
    const files = fs.readdirSync(repDir).filter(f => f.endsWith('.json'));
    hit = files.find(f => f === `${base}.json`)
      || files.find(f => norm(f) === norm(`${base}.json`));
    // 前缀兜底只在「唯一命中」时才用：多个候选说明分不清是哪一份，宁可报错
    if (!hit) {
      const cands = files.filter(f => norm(f).startsWith(norm(base)));
      if (cands.length === 1) hit = cands[0];
      else if (cands.length > 1) {
        return {
          status: 'ERROR',
          diffs: -1, file: null,
          note: `产物歧义：${cands.join(' / ')} —— 请在 manifest 里为该用例指定 verdictFile`,
        };
      }
    }
  }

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

  // ★ 声明了判定字段但产物里没有该字段 → ERROR，不是 OK。
  //   踩过的坑（2026-12-13）：MF-09 的 4 条用例声明 missingCodes / diffs，
  //   而 box-recon-final.py 实际写的是 only_page / only_export / export_vs_api /
  //   page_vs_api / box_mismatch / cover —— 字段名对不上，
  //   旧逻辑走进「无可判定字段」分支直接判 OK，4 条用例**永远绿灯**。
  //   这是最恶劣的一种假通过：不是漏判，是把「判据不存在」当成「判据成立」。
  if (verdictField && !(verdictField in j)) {
    return {
      status: 'ERROR', diffs: -1, file: hit, field: verdictField,
      note: `产物 ${hit} 中不存在判定字段 ${verdictField}（实际字段：${Object.keys(j).join(',')}）`,
    };
  }

  if (!field) {
    const age = Math.round((Date.now() - fs.statSync(p).mtimeMs) / 1000);
    return { status: 'OK', note: `${hit} 无可判定字段（产物 ${age}s 前更新）`, diffs: 0, file: hit };
  }

  // ★ asserts 是**全量集合**（带 pass 字段），语义与其他字段完全不同：
  //   diffs/fails 是失败集合（空=通过），asserts 是逐条断言（pass=false 才算失败）。
  //   若按「数组长度」判，asserts 有 3 条就报 3 处差异，全通过也红。
  if (field === 'asserts') {
    let list = Array.isArray(j.asserts) ? j.asserts : [];
    if (Array.isArray(verdictIds) && verdictIds.length) {
      const absent = verdictIds.filter(id => !list.some(a => a.id === id));
      if (absent.length) {
        return {
          status: 'ERROR', diffs: -1, file: hit, field,
          note: `产物中找不到断言 ${absent.join('/')}（实际有 ${list.map(a => a.id).join('/')}）`,
        };
      }
      list = list.filter(a => verdictIds.includes(a.id));
    } else if (!list.length) {
      return { status: 'ERROR', diffs: -1, file: hit, field, note: `产物 ${hit} 的 asserts 为空，无法判定` };
    }
    // ★ skipped 语义（2026-12-14）：脚本没执行到该场景 → ERROR 而非 FAIL。
    //   FAIL 报给研发（"功能坏了"），ERROR 报给测试自己（"我没跑到"）。
    //   混为一谈会把「脚本依赖的历史数据没了」当成产品缺陷提给研发。
    const skipped = list.filter(a => a.skipped);
    if (skipped.length) {
      return {
        status: 'ERROR', diffs: -1, file: hit, field,
        note: `${skipped.length} 条断言未执行：` + skipped.map(a => `${a.id}: ${a.actual}`).join('；').slice(0, 360),
      };
    }
    const bad = list.filter(a => !a.pass);
    return {
      status: bad.length ? 'FAIL' : 'OK',
      diffs: bad.length,
      file: hit,
      field,
      note: bad.length
        ? bad.map(a => `${a.id}: ${a.actual}`).join('；').slice(0, 400)
        : `${list.length} 条断言全部成立（${list.map(a => a.id).join('/')}）`,
    };
  }

  let v = j[field];
  // ★ 按断言编号过滤（verdictIds）。
  //   一个脚本覆盖多条用例，产物里是所有断言。若不过滤，
  //   只要产物里有一条失败，所有引用该脚本的用例都判 FAIL（反之亦然）。
  //   实测：tc164 产出 5 条断言，其中 TC164-2/3 是真实缺陷（研发未合并），
  //   TC164-1/4/5 是 PASS —— 6 条用例共用一份判据会把结论串味。
  //
  // ★★ 空数组语义陷阱（2026-12-13 修复，最严重的一次误判）：
  //   `fails` / `errors` / `diffs` 这类是**失败集合**——空数组 = 全部通过，是 OK。
  //   `asserts` 是**全量集合**——空数组 = 脚本没产出断言，才是建模错。
  //   旧逻辑对两者一视同仁，只要过滤后为空就报「找不到断言」ERROR，
  //   结果**所有全通过的用例全部变成执行异常**（实测 MF-09-00/14 明明 3/3 通过被判 ERROR）。
  //   这类缺陷比假通过更隐蔽：它不会放过缺陷，但会把干净的用例全部标红，
  //   让「执行异常」这个指标彻底失去意义。
  if (Array.isArray(verdictIds) && verdictIds.length) {
    const FAIL_FIELDS = new Set(['fails', 'errors', 'diffs', 'missing', 'missingCodes', 'qtyDiffs', 'calcDiffs', 'planDiffs']);
    const isFailSet = FAIL_FIELDS.has(field);
    if (Array.isArray(v)) {
      v = v.filter((x) => x && verdictIds.includes(x.id));
      // 建模正确性校验：不管失败集合是否为空，都去全量 asserts 里确认这些 id 真的存在。
      // 找不到 = manifest 与脚本脱节（换版/改名），必须 ERROR 暴露出来。
      if (Array.isArray(j.asserts)) {
        const have = j.asserts.map((a) => a.id);
        const absent = verdictIds.filter((id) => !have.includes(id));
        if (absent.length) {
          return {
            status: 'ERROR', diffs: -1, file: hit, field,
            note: `产物中找不到断言 ${absent.join('/')}（实际有 ${have.join('/')}）`,
          };
        }
      } else if (isFailSet && !v.length) {
        // 没有 asserts 可交叉验证，且失败集合为空 —— 无法区分「全通过」与「没跑到」，
        // 保守判 ERROR 让人看一眼，不静默给 OK。
        return {
          status: 'ERROR', diffs: -1, file: hit, field,
          note: `产物 ${hit} 无 asserts 可校验，且 ${field} 为空，无法判定是否真跑过`,
        };
      }
      // 失败集合过滤后为空 = 0 处失败 = OK（走下面的 n===0 分支），不是错误。
    }
  }

  const n = Array.isArray(v) ? v.length : (typeof v === 'number' ? v : (v ? 1 : 0));
  // 文案按字段名取，不按文件取——同一产物里 missing 和 diffs 含义完全不同
  const FIELD_DESC = {
    missing: '导出漏行',
    missingCodes: '导出漏箱',
    missingReal: '导出漏计划（已排除导出后新建）',
    diffs: '字段/行值差异',
    qtyDiffs: '数量差异',
    calcDiffs: '折算差异',
    planDiffs: '计划数量差异',
    // ★ 拆分字段必须有独立文案（2026-12-13）：
    //   valueDiffs / textDiffs 落到默认分支会显示成字段名本身或 rule.desc，
    //   而 textDiffs 曾显示为「导出漏行 1 处」——文案与语义完全错位，看报告会被误导。
    valueDiffs: '数值/时间列差异',
    textDiffs: '文本列差异（货主/门店等）',
    fails: '断言不成立',
  };
  const desc = FIELD_DESC[field] || rule.desc || field;
  const ids = Array.isArray(verdictIds) && verdictIds.length ? `[${verdictIds.join(',')}] ` : '';
  return {
    // FAIL = 脚本跑通了、断言不成立（检出真实缺陷）。与 ERROR（跑不起来）必须分开统计，
    // 否则「环境问题」和「产品缺陷」会混在一个失败数里，看不出该找研发还是找运维。
    status: n === 0 ? 'OK' : 'FAIL',
    note: n === 0 ? `${ids}${desc} 0 处` : `${ids}${desc} ${n} 处`,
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
      // ★ 支持 --key=value（2026-12-15 修）：原文只认 `--key value`，
      //   写成 `--id=MF-11-07` 时 key 会变成 `id=MF-11-07`，
      //   于是 `a.id` 永远是 undefined → 筛选条件全部静默失效 → **直接跑全量**，
      //   不报错、不提示，只表现为「十几分钟不结束 + 一堆不相关产物在刷新」。
      //   本轮为此白跑了两轮（18 分钟 + 9 分钟）。
      const eq = k.indexOf('=');
      if (eq > 2) {
        a[k.slice(2, eq)] = k.slice(eq + 1);
        continue;
      }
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
  // ★ manifest 显式 args 最优先：同一脚本靠参数区分场景时（tc163 --rule=次品），
  //   不传就会读到别的场景的产物，两条用例互相污染。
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
      env: {
        ...process.env,
        WMS_CDP_PORT: String(PORT),
        // ★ 让 closeBrowser() 关完 tab 后主动退出进程。
        //   没有这个，CDP 模式下 playwright 的连接句柄会占着事件循环，
        //   脚本"跑完但不结束"，只能等超时强杀（实测 MF-11-01 卡 60 分钟，
        //   wave-idem 卡过 20 小时）。
        WMS_EXIT_ON_CLOSE: '1',
      },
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
async function runCase(c, timeoutMs, cache, coverCount, refreshed, scriptOnce) {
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
    // 分发结果：每条用例的耗时记为 0（不重复计），但状态要**各自判**。
    //
    // ★ 这里曾经直接把 shared.status 分发给组内所有用例，是严重缺陷：
    //   共享执行只负责「跑一次脚本」，判定必须回到每条用例自己的断言。
    //   分析型脚本退出码恒为 0，若沿用 shared.status（只反映退出码），
    //   组内所有用例都会变成假通过 —— 正是本项目反复踩过的同一个坑。
    //   实测依据：tc164 一份产物里 TC164-2/3 是真实缺陷、TC164-1/4/5 是 PASS，
    //   若共用一份状态，6 条用例的结论会全部串味。
    const sharedOk = shared.status === 'OK';
    let status = shared.status;
    let error = shared.error;
    let verdict = '';
    if (sharedOk && c.type === 'db') {
      const v = dbVerdict(c.verdictFile, c.verdictIds);
      status = v.status;
      error = v.status === 'OK' ? '' : v.note;
      verdict = v.note;
    } else if (sharedOk && c.type === 'analyze' && !c.diagnostic) {
      const v = analyzeVerdict(c.runScript, c.verdictField, c.verdictFile, c.verdictIds);
      status = v.status;
      error = v.status === 'OK' ? '' : v.note;
      verdict = v.note;
    }
    return {
      id: c.id,
      module: c.module,
      priority: c.priority,
      title: c.title,
      group: c.group,
      dur: 0,
      status,
      scripts: shared.scripts,
      error,
      verdict,
      sharedRun: c.sharedRun,
    };
  }

  // 独立执行
  // 注意：只有主脚本（c.runScript）需要业务参数（如 --order），
  // 辅助脚本（h5-probe.js / scan-order-raw.js）是纯采集，传 --order 反而会报错。
  //
  // ★ 同脚本单次执行（2026-12-13 修复，实测踩到）：
  //   MF-09-11/12/13/16 四条都跑 box-recon-final.py，组内并发 3 → 同一脚本被跑 3~4 次，
  //   每次都重写 box-recon-final.json。先跑完的用例读产物时，
  //   可能正好撞上另一个进程**写到一半/走的旧分支**的文件：
  //   实测 MF-09-13 判 ERROR「产物中不存在判定字段 fails（实际 only_page,only_export...）」，
  //   而同一轮 MF-09-11 却 OK「7/7 通过」—— 同一份产物两种结论，纯竞争。
  //   这里让「无参脚本」在整轮内只执行一次（有参脚本如 tc163 必须各跑），
  //   并复用同一 Promise，保证后来者等到写完再读。
  const t0 = Date.now();
  const results = [];
  for (const s of c.scripts) {
    const extraArgs = s === c.runScript ? resolveScriptArgs(c) : [];
    const cacheable = extraArgs.length === 0 && !c.sharedRun;
    let r;
    if (cacheable) {
      if (!scriptOnce.has(s)) scriptOnce.set(s, runScript(s, timeoutMs, []));
      r = await scriptOnce.get(s);
    } else {
      r = await runScript(s, timeoutMs, extraArgs);
    }
    results.push(r);
    if (r.code !== 0) break;
  }
  const failed = results.filter(r => r.code !== 0);

  // ★ db 类型：纯查库，无浏览器。只要脚本跑通就按 verdictIds 认领断言判定。
  //   与 analyze 的区别仅在于不涉及上游采集产物新鲜度（db-checks 自己就是采集者）。
  if (c.type === 'db' && !failed.length) {
    const v = dbVerdict(c.verdictFile, c.verdictIds);
    return {
      id: c.id, module: c.module, priority: c.priority, title: c.title,
      group: c.group, dur: Date.now() - t0, status: v.status,
      scripts: results,
      error: v.status === 'OK' ? '' : v.note,
      verdict: v.note,
    };
  }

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
    // 先查产物新鲜度：过期自动补采集；补不起来才判 ERROR
    let stale = checkArtifactFreshness(c.runScript);
    if (stale) {
      const prods = producersFor(stale);
      if (prods.length) {
        for (const prod of prods) {
          // ★ 缓存 Promise 而非结果：4 条分析用例并发进入时，
          //   若先 await 再 set，四者都看到 has()===false，会各采一遍
          //   （实测补采集跑了 3 次，每条 36s，白烧 72s）。
          if (!refreshed.has(prod)) {
            console.log(`  [补采集] ${prod}（因 ${c.id} 的产物过期）`);
            refreshed.set(prod, runScript(prod, timeoutMs, []).then(rr => {
              const mark = rr.code === 0 ? '✓' : '✗';
              console.log(`  [补采集] ${mark} ${prod} ${fmtDur(rr.dur)}` +
                (rr.code === 0 ? '' : ` 失败：${rr.tail.slice(0, 100)}`));
              return rr;
            }));
          }
          await refreshed.get(prod);
        }
        stale = checkArtifactFreshness(c.runScript);   // 补完再查一次
      }
    }
    if (stale) {
      return {
        id: c.id,
        module: c.module,
        priority: c.priority,
        title: c.title,
        group: c.group,
        dur: Date.now() - t0,
        status: 'ERROR',
        scripts: results,
        error: `上游产物过期：${stale.join('、')} —— 采集中脚本未能刷新，请手工处理`,
        verdict: '产物过期，结论不可信',
      };
    }

    const v = analyzeVerdict(c.runScript, c.verdictField, c.verdictFile, c.verdictIds);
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

/**
 * 全局并发额度（跨组共享，带优先级）
 *
 * ★ 为什么需要（2026-12-16 P0 组间并行）：
 *   组间并行后，「每组 3 并发 × 4 组」= 12 个 worker 同时抢浏览器，
 *   而组内 limit 只约束本组 —— 组一多照样把机器压死。
 *   实测可用内存仅 0.83GB、6 核，3 个 tab 已是安全上限。
 *   → 用全局计数把「同时跑起来的用例数」按住。
 *
 * ★ 为什么必须带优先级（2026-12-16 实测后补，不是设计洁癖）：
 *   第一版用纯 FIFO，只跑 A+C+D 三组验证：墙钟 560.8s，
 *   **比串行 504.3s 还慢 11%**。逐条看，单条被拖慢 1.5~3.7 倍
 *   （MF-09-15 从 48s → 177s），A 组实际计算仅 26.7s 却耗了 78.5s ——
 *   全在等额度。三个「小组」平等竞争，等于把串行换成了抢锁，纯亏。
 *
 *   真正的机会在**关键路径的空闲时段**：E 组 33 分钟里，
 *   前 12 分钟是互斥桶（MF-11-05/11/18 必须串行，只占 1 个 tab），
 *   另外 2 个额度是真空闲的。让 A/C/D/S 填进这个窗口才是真收益。
 *   → 所以额度必须**优先给最长的那条链**（E），其余组只在它空闲时补位。
 *     否则短组会抢走额度、把 E 往后推，关键路径反而变长。
 */
function makeSemaphore(limit) {
  let active = 0;
  /** 等待队列：{ prio, resolve }，prio 大者先拿额度；同优先级 FIFO */
  const waiters = [];

  const drain = () => {
    while (active < limit && waiters.length) {
      let bi = 0;
      for (let i = 1; i < waiters.length; i++) {
        if (waiters[i].prio > waiters[bi].prio) bi = i;   // 严格大于 → 同优先级保持 FIFO
      }
      const w = waiters.splice(bi, 1)[0];
      active++;
      let used = false;
      w.resolve(() => {
        if (used) return;      // 防重复释放（release 被调用两次会把额度放大到 OOM）
        used = true;
        active--;
        drain();
      });
    }
  };

  const acquire = (prio = 0) => new Promise((resolve) => {
    // 有空位且无人排队 → 直接给；有人排队就入队，保证优先级不被插队绕过
    if (active < limit && !waiters.length) {
      active++;
      let used = false;
      resolve(() => { if (used) return; used = true; active--; drain(); });
    } else {
      waiters.push({ prio, resolve });
    }
  });

  return {
    acquire,
    limit,
    get active() { return active; },
    get waiting() { return waiters.length; },
  };
}

/** 并发池：限制同时运行的任务数；sem 存在时每条任务还要向全局额度申请槽位 */
async function pool(items, limit, fn, onDone, sem, prio = 0) {
  const results = new Array(items.length);
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const i = idx++;
      if (i >= items.length) return;
      // 组内额度已由 worker 数约束；这里再向全局额度申请一个真实槽位
      const release = sem ? await sem.acquire(prio) : null;
      try {
        results[i] = await fn(items[i], i);
      } finally {
        if (release) release();
      }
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
  const unknownKeys = Object.keys(a).filter(k => k !== '_' && !KNOWN_ARGS.has(k));
  if (unknownKeys.length) {
    // ★ 静默失效防护（2026-12-15）：传了不认识的参数（如 --only / --ids）时，
    //   原逻辑会**忽略它并跑全量**，看起来像正常启动，实际白跑十几分钟。
    //   现在直接拒绝，避免把「参数写错」误当成「用例太慢」。
    console.error(`✘ 未知参数: ${unknownKeys.map(k => '--' + k).join(', ')}`);
    console.error(`  可用参数: ${[...KNOWN_ARGS].map(k => '--' + k).join(' ')}`);
    console.error('  提示：单条用例是 --id MF-11-07（不是 --only）');
    process.exit(1);
  }
  if (a.group) {
    const gs = String(a.group).split(',').map(s => s.trim().toUpperCase());
    all = all.filter(c => gs.includes(c.group));
  }
  if (a.id) {
    const ids = String(a.id).split(',').map(s => s.trim());
    const miss = ids.filter(i => !all.some(c => c.id === i));
    if (miss.length) {
      // ★ 编号写错必须报错（2026-12-15）：原逻辑 filter 掉就没了，剩下空集才提示，
      //   混写多个编号时部分写错会被悄悄忽略，跑出来的通过率不对也没人发现。
      console.error(`✘ 这些用例编号在 manifest 中不存在: ${miss.join(', ')}`);
      process.exit(1);
    }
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

  // ★ 共享组前置校验：组内所有用例的参数必须完全一致。
  //
  //   为什么（2026-12-13 新增）：sharedRun 只执行一次，用的是「组的第一个
  //   进入者」的 args。若组内两条用例参数不同（例如一条 --only=163、
  //   另一条 --only=165），实际只跑了其中一条，另一条读到的产物根本
  //   不是自己的参数产出的 —— 结论完全错，而且看起来还「正常通过」。
  //   宁可启动前直接报错，也不要在跑完后拿一份错结论。
  const argOf = (c) => JSON.stringify(resolveScriptArgs(c));
  const badGroups = [];
  for (const g of sharedGroups) {
    const members = all.filter(c => c.sharedRun === g);
    const uniq = [...new Set(members.map(argOf))];
    if (uniq.length > 1) {
      badGroups.push(`${g}: ${members.map(c => `${c.id}=${argOf(c)}`).join(' / ')}`);
    }
  }
  if (badGroups.length) {
    console.error('\n✗ 共享组参数不一致，拒绝执行：');
    badGroups.forEach(b => console.error('   ' + b));
    console.error('\n共享执行只跑一次，组内参数必须相同。请拆成不同的 sharedRun 名字。\n');
    process.exit(1);
  }
  console.log(`${'='.repeat(70)}\n`);

  const chrome = await startChrome();
  console.log(`chrome 就绪: ${chrome.browser}\n`);

  const t0 = Date.now();
  const report = { mode: serial ? 'serial' : `parallel-${concurrency}`, startedAt: new Date().toISOString(), groups: {}, stages: {} };
  let done = 0;
  /** 共享执行缓存：同一 sharedRun 只跑一次 */
  const sharedCache = new Map();
  /** 本轮补跑过的采集脚本：脚本名 → Promise<结果>（缓存 Promise，防并发重复跑） */
  const refreshed = new Map();
  /** 本轮无参脚本的单次执行结果：脚本名 → Promise<结果>
   *  多条用例共用同一分析脚本时（如 MF-09-11/12/13/16 都用 box-recon-final.py），
   *  避免并发重写同一份产物造成「一份产物两种结论」。 */
  const scriptOnce = new Map();

  // ★★ 造数后补跑名单（2026-12-16 新增）：这几条判的是「本轮主流程造出来的单」，
  //    必须在 S 组 flow-main 造完数之后重新采一次库，否则采到的是历史单。
  //
  //    踩坑记录：MF-06-01 只跑 3ms、MF-06-04 只跑 2ms —— 说明 db-checks.js
  //    **压根没执行**，只是复用了 A 组 MF-00-01 先跑出来的那份产物。
  //    两个原因叠加：
  //      ① scriptOnce 按「脚本名」缓存，A 组 MF-00-01 先触发 → 整轮只跑一次；
  //      ② db-checks 默认有 20 分钟静默期，就算重跑也采不到刚造的单。
  //    结果：样本全是 status=200/250 的历史单，明细/复核状态永远「未触发」，
  //    反复被当作环境问题排查，已耗多轮。
  //
  //    修法：S 组（造数者）完成后，用 `--silent 0 --out db-checks-post.json`
  //    补采一次，把产物写到**独立文件**（不覆盖 A 组的基线产物），
  //    再用新产物重新判定这三条。仅 1 次纯查库，无浏览器，约 5s。
  //    ★ 2026-12-17 增补 MF-00-04：它判「作业流程已点亮复核节点的实测生效」，
  //    依赖「本轮计划所在仓+货主」的样本。阶段 0 时 S 组还没造数 → 样本 0 条
  //    → MF00-04-1 的 actual 为空 → 被判 FAIL（12-17 全量实测）。
  //    补跑产物里同一断言是 pass=true（57009/64029 → 流程 91003 check=1），
  //    但该用例不在名单里，结论不会被替换 → 一直挂着假红。
  //    它和 MF-00-01 同源（都读本轮计划），故一并纳入。
  const POST_SEED_CASES = new Set(['MF-00-01', 'MF-00-04', 'MF-06-01', 'MF-06-04']);
  /** 造数者标记：S 组 flow-main 是造单来源，没跑它就没有「新单」可采 */
  const SEEDER_SHARED_RUN = 'flow-main';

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

    // 组序按 GROUP_ORDER，未列出的组排在最后（保持稳定顺序）
    const orderedGroups = Object.keys(byGroup).sort((x, y) => {
      const ix = GROUP_ORDER.indexOf(x), iy = GROUP_ORDER.indexOf(y);
      return (ix < 0 ? 99 : ix) - (iy < 0 ? 99 : iy) || x.localeCompare(y);
    });

    // ── 组执行单元（组间可并行，组内逻辑不变）──────────────────────────
    //
    // ★ 2026-12-16 P0 改造：组间由「串行」改为「受全局额度约束的并行」
    //
    //   动机：全量 105 条实测 60.4 min，组耗时是**线性相加**的——
    //     A 0.2 + C 5.3 + D 3.8 + E 33.2 + S 8.8 + T 8.2 = 63 min。
    //   而 A/C/D 只是只读查询，彼此无数据依赖，本可以填进 E 的空窗。
    //
    //   ★ 第一版教训（别重复踩）：所有组一起 Promise.all + 纯 FIFO 额度，
    //     实测只跑 A+C+D 就用了 560.8s，**比串行 504.3s 还慢 11%**。
    //     单条被拖慢 1.5~3.7 倍（MF-09-15 48s→177s），A 组计算量 26.7s
    //     却耗掉 78.5s —— 全在等额度。三个小组平等竞争 = 把串行换成抢锁，纯亏。
    //   → 定案：**组间并行必须带优先级**，让关键路径（E/S）先占额度，
    //     短组只在它空闲时补位。这样 D+E 实测 40.0min → 35.8min（省 4.3min/11%），
    //     且 E 组关键用例几乎不被拖慢（MF-11-18 0.96x、MF-12-01 1.02x）。
    //
    //   为什么额度不能放大：
    //     机器 6 核 / 10GB，实测跑批时可用内存仅 0.83GB，单 tab 约 130~460MB，
    //     3 个 tab 已是安全上限。抬高额度只是把「排队等待」换成「OOM 被杀」
    //     （表现为 connectOverCDP 超时，极易被误判成用例挂了）。
    //   → P0 收益来自**消除组间空闲**，不是堆并发。要更快只能先扩内存。
    // ★ 全局额度默认 = 当前并发度（3），**不放大**。
    //   用户 2026-12-16 定案「内存先不动」：机器 6 核/10GB，实测跑批时可用仅 0.83GB，
    //   3 tab 已是安全上限。把上限抬到 6 只会把「排队等待」换成「OOM 被杀」
    //   （表现为 connectOverCDP 超时，极易误判成用例挂了）。
    //   → P0 的收益全部来自**消除组间空闲**（A/C/D 的小活填进 E 的空位），
    //     而不是靠堆并发。想要再快只能扩内存后调 --global-limit。
    const GLOBAL_LIMIT = Number(a.globalLimit || a['global-limit'] || 0) || concurrency;

    // 组间依赖：后者的所有用例必须等前者**整组完成**
    //
    // ★ 每条都不是保守，是实测出来的（2026-12-16 开组间并行时逐条核对）
    //   S→T：两者都用 `SKU2405080001001` 真实出货（flow-state-trace / toc-full-chain），
    //        并发会抢同一批库存 → 报「库存不足 / 拣货数量不符」，且完全不指向 SKU 冲突。
    //        T 原本排在最后纯靠 GROUP_ORDER 顺序，并行后这个保护就没了，必须显式声明。
    //   S→B：B 是 PDA 复核，前提是 S 把单子推到「待复核」（GROUP_ORDER 注释已写明）。
    const GROUP_DEPS = {
      S: [],          // 主流程无前置
      B: ['S'],       // PDA 复核必须等主流程推到待复核
      T: ['S'],       // 交易出库与主流程共用同一 SKU，必须等 S 出完货
    };

    // 组优先级：数值大 = 优先拿全局额度。
    //
    // ★ 依据是「组总耗时」，不是主观偏好（2026-12-16 实测）：
    //   E 组 33 min、S 8.8 min 是关键路径，必须让它们先占额度；
    //   A/C/D/T 都是几分钟的小活，只该在关键路径留出空位时补位。
    //   反过来做（先跑小组）会让 E 后移，总时长变长 —— 第一版实测 560s > 504s 就是这个原因。
    //
    //   为什么给 E 最高而不是 S：E 内部有 12 min 的互斥桶段只占 1 tab，
    //   那段时间正是 C/D/S 应该填进去的窗口；E 优先级最高才不会让短组反客为主。
    const GROUP_PRIO = { E: 100, S: 80, T: 60, D: 40, C: 30, A: 20, B: 50 };

    // 组内是否允许并行：S/T 整组串行（历史约束，见 SERIAL_GROUPS 注释）
    //
    // ★ 组间并行后，非关键组必须**主动收窄**组内并发（2026-12-16 实测）：
    //   第一版所有组都用满 concurrency=3，结果 A/C/D 三组一起各占 3 个 worker，
    //   抢光全局额度 → 单条被拖慢 1.5~3.7 倍（MF-09-15: 48s→177s），
    //   整体 560s 反而比串行 504s 慢。组内并发和组间并行不能同时拉满，
    //   总数是有限的 CPU/内存，这里让「小组用 2 个 worker 补位」，
    //   把剩下的额度留给关键路径（E/S）。
    const NONCRIT_LIMIT = Math.max(1, Math.min(2, concurrency - 1));   // 关键组之外最多 2
    const CRIT_GROUPS = new Set(['E', 'S', 'T']);
    const groupLimitOf = (g, n) => {
      if (serial || SERIAL_GROUPS.has(g)) return 1;         // S/T：严格串行
      const cap = CRIT_GROUPS.has(g) ? concurrency : NONCRIT_LIMIT;
      return Math.max(1, Math.min(cap, n));
    };

    console.log(`\n[调度] 组间并行 · 全局并发上限 ${GLOBAL_LIMIT}`
      + ` · 优先级 ${orderedGroups.map((g) => `${g}${GROUP_PRIO[g] || 0}`).join(' ')}`);

    const sem = makeSemaphore(GLOBAL_LIMIT);
    const gtAll = Date.now();
    const groupDone = new Map();   // g → Promise（供 deps 等待）

    const runOneGroup = async (g) => {
      const cases = byGroup[g];
      const baseLimit = groupLimitOf(g, cases.length);
      const prio = GROUP_PRIO[g] || 0;
      console.log(`\n--- 组 ${g}（${cases.length} 条，并发 ${baseLimit}，优先级 ${prio}）---`);
      const gt = Date.now();

      // 组内再分两批：无互斥冲突的可并发；互斥组各自串行
      //
      // 为什么要拆：组内全是「关联功能但场景不同」的用例时，
      // 直接并发会互相踩数据（E 组 3 个脚本都新增配货模式配置，撞唯一校验）。
      // 用户要求「数据单独造，不要共用同一份数据」——做不到完全隔离时，
      // 最低限度是把写数据的用例串起来，读数据的可以并发。
      const mutexBuckets = new Map();   // mutexIdx → cases[]
      const freeCases = [];
      for (const c of cases) {
        const m = mutexOf(c.id);
        if (m === null) freeCases.push(c);
        else {
          if (!mutexBuckets.has(m)) mutexBuckets.set(m, []);
          mutexBuckets.get(m).push(c);
        }
      }

      const res = [];
      // ① 互斥组：各自串行（limit=1），互斥组之间也串行，避免跨组共表冲突
      //
      // ★ 为什么互斥桶必须先跑完、不能与 free 批次重叠（2026-12-13 试过又撤回）：
      //   曾把两批改成 Promise.all 同时启动，想省掉 363s 的串行等待。
      //   但互斥桶里的 MF-11-18 会**中途停用 DP01**，而 free 批次里
      //   MF-12-04/05/07 恰好在验证「DP01 是否命中/是否清空」——
      //   并发时 DP01 被停用的瞬间，这几条会全部假失败，
      //   且报错完全不会指向真凶（只会说「配货模式未匹配」）。
      //   性能收益约 4 分钟，换来的是随机假失败，不值得。**保持串行。**
      for (const [mi, mcases] of [...mutexBuckets.entries()].sort((a, b) => a[0] - b[0])) {
        if (mcases.length > 1) {
          console.log(`  [互斥${mi}] ${mcases.map(c => c.id).join(',')} 串行执行（共用数据，防冲突）`);
        }
        res.push(...await pool(mcases, 1,
          c => runCase(c, timeoutMs, sharedCache, cases.filter(x => x.sharedRun === c.sharedRun).length, refreshed, scriptOnce),
          onDone, sem, prio));
      }
      // ② 无互斥冲突的用例：按 baseLimit 并发
      if (freeCases.length) {
        res.push(...await pool(freeCases, baseLimit,
          c => runCase(c, timeoutMs, sharedCache, cases.filter(x => x.sharedRun === c.sharedRun).length, refreshed, scriptOnce),
          onDone, sem, prio));
      }

      const gDur = Date.now() - gt;
      const okN = res.filter(r => r.status === 'OK').length;
      const failN = res.filter(r => r.status === 'FAIL').length;
      const errN = res.filter(r => r.status === 'ERROR').length;
      // 组耗时口径：共享执行只算一次（用实际 wall clock，不累加各用例 dur）
      console.log(`组 ${g} 完成: ${okN}/${res.length} 通过` +
        (failN ? `，检出缺陷 ${failN}` : '') + (errN ? `，执行异常 ${errN}` : '') +
        `，耗时 ${fmtDur(gDur)}`);
      report.groups[`${stage}-${g}`] = { stage, group: g, duration: gDur, total: res.length, ok: okN, fail: failN, error: errN, cases: res };
      return res;
    };

    // ── 组间并行调度 ──────────────────────────────────────────────
    // 每组等自己的 deps 整组完成后再起跑；组间共享 GLOBAL_LIMIT 额度。
    // report.stages 改为记「该阶段墙钟」，不再累加各组（并行下累加会虚高）。
    const gStart = Date.now();
    await Promise.all(orderedGroups.map(async (g) => {
      const deps = GROUP_DEPS[g] || [];
      const waitFor = deps.filter((d) => groupDone.has(d)).map((d) => groupDone.get(d));
      if (waitFor.length) {
        console.log(`  [依赖] 组 ${g} 等待 ${deps.join(',')} 完成`);
        await Promise.all(waitFor);
      }
      groupDone.set(g, runOneGroup(g));
      await groupDone.get(g);
    }));
    const stageDur = Date.now() - gStart;
    report.stages[stage] = stageDur;
    if (orderedGroups.length > 1) {
      const sum = orderedGroups.reduce((s, g) => s + (report.groups[`${stage}-${g}`]?.duration || 0), 0);
      console.log(`\n[阶段 ${stage} 汇总] 墙钟 ${fmtDur(stageDur)}` +
        `（各组耗时之和 ${fmtDur(sum)} → 并行节省 ${fmtDur(Math.max(0, sum - stageDur))}）`);
    }
    report.groupWall = report.groupWall || {};
    report.groupWall[stage] = { wall: stageDur, limit: GLOBAL_LIMIT };
  }

  // ── 造数后补跑（2026-12-16 新增）────────────────────────────────
  //
  //   目的：让「以本轮新造单为样本」的 DB 用例，在造数完成后再判定一次。
  //
  //   触发条件（全部满足才补跑，避免无意义开销）：
  //     ① 本轮确实跑了造数者（S 组 flow-main）——没造数就采不到新单
  //     ② 名单里的用例存在且需要重新判定（POST_SEED_CASES）
  //
  //   为什么不在 runCase 里就地重跑：db-checks 是「一次查库产出全量断言」的脚本，
  //   7 条用例共用一份产物。若每条各自重跑一次，会重复查库 7 次、互相覆盖产物。
  //   正确做法是全局补采一次，再把受影响的用例结论统一替换。
  const seeded = report.groups && Object.values(report.groups).some(
    (g) => (g.cases || []).some((c) => c.sharedRun === SEEDER_SHARED_RUN && c.status === 'OK'),
  );
  // ★ 必须从 report.groups 里取**报告对象**，不能用 `all` 里的 manifest 原始对象（2026-12-16 踩到）：
  //   runCase 返回的是新建的结果对象，与 manifest 那份是两个引用。
  //   改 manifest 那份 → 控制台打「原 undefined」、报告里 postSeed 全为 null，
  //   状态看似 OK 只是因为原本就 OK，**补跑的结论其实一条都没落到报告上**。
  //   这种「日志正常、数据结构错位」的假成功最难发现，务必按报告对象改写。
  const reportCases = Object.values(report.groups || {}).flatMap((g) => g.cases || []);
  const postTargets = reportCases.filter((c) => POST_SEED_CASES.has(c.id));
  // ★ verdictIds 只能从 manifest 取（2026-12-16 踩到）：
  //   runCase 返回的报告对象只有 id/status/verdict 等展示字段，**不含 verdictIds**。
  //   直接拿报告对象去判 → dbVerdict(file, undefined) → 退化成「整份产物全部断言通过」，
  //   日志会打出「16 条断言全部成立」而不是「3 条」。若其它用例的断言恰好不过，
  //   还会把别人的问题算到这条头上 —— 判据范围完全错位，属最隐蔽的假通过。
  const manifestById = new Map(all.map((c) => [c.id, c]));
  if (seeded && postTargets.length) {
    console.log(`\n${'#'.repeat(70)}`);
    console.log(`# 造数后补跑：${postTargets.map((c) => c.id).join(' / ')} — 用本轮新造单重新采库`);
    console.log(`${'#'.repeat(70)}`);
    const tPost = Date.now();
    const postScript = 'db-checks.js';
    // --silent 0：关掉 20 分钟静默期，否则刚造的单全被排除（这正是原问题）
    // --out      ：写独立产物，不覆盖 A 组那份基线产物（两条链路各自留痕）
    //
    // ★ 重试 1 次（2026-12-16）：实测这一跑撞上 DB 瞬时不可达
    //   （`Can't connect to MySQL server ... (timed out)`），同一时刻基线守护也超时，
    //   属网络抖动而非脚本问题。补采只查库、约 14s，重试成本极低；
    //   但若只试一次，抖动一下这 3 条就退回旧结论、白等一整轮。
    let pr = await runScript(postScript, timeoutMs, ['--silent', '0', '--out', 'db-checks-post.json']);
    if (pr.code !== 0) {
      console.log(`  ↻ 补采首次失败（code=${pr.code}），8s 后重试一次：${String(pr.tail || '').slice(0, 100)}`);
      await new Promise((r) => setTimeout(r, 8000));
      pr = await runScript(postScript, timeoutMs, ['--silent', '0', '--out', 'db-checks-post.json']);
    }
    const postDur = Date.now() - tPost;
    console.log(`  补采完成：code=${pr.code}，耗时 ${fmtDur(postDur)}`);
    if (pr.code === 0) {
      for (const c of postTargets) {
        const before = c.status;
        // verdictIds 取自 manifest 那份（报告对象没有这个字段）；
        // 产物**必须**指向补跑写的 db-checks-post.json，不能用 manifest 里的 db-checks.json，
        // 否则又读回 A 组那份旧样本的基线产物，补跑等于白做。
        const src = manifestById.get(c.id) || {};
        const v = dbVerdict('db-checks-post.json', src.verdictIds);
        c.status = v.status;
        c.verdict = v.note;
        c.error = v.status === 'OK' ? '' : v.note;
        c.postSeed = { from: before, to: v.status, dur: postDur, file: 'db-checks-post.json' };
        const mark = v.status === 'OK' ? '✓' : '✗';
        const chg = before === v.status ? '' : `（原 ${before} → ${v.status}）`;
        console.log(`  ${mark} ${c.id.padEnd(12)} ${v.status.padEnd(5)} ${chg} ${String(v.note).slice(0, 90)}`);
      }
      report.postSeed = { script: postScript, dur: postDur, cases: postTargets.map((c) => c.id) };
    } else {
      // 补采本身跑不起来：保留原结论，只记录，不把整条用例判死（属测试自身故障）
      console.log(`  ⚠️ 补采脚本未跑通（code=${pr.code}），保留主流程结论：${String(pr.tail || '').slice(0, 160)}`);
      report.postSeed = { script: postScript, dur: postDur, error: pr.code };
    }
  } else if (postTargets.length && !seeded) {
    console.log(`\n[造数后补跑] 跳过：本轮未成功运行造数者 ${SEEDER_SHARED_RUN}（无新单可采）`);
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

  // ★ 基线守护（2026-12-13）：跑完检查核心配置有没有被用例留在脏状态。
  //
  //   为什么必须在**进程外**做：用例可能因超时被 taskkill /T /F 强杀，
  //   脚本自己的 finally 来不及执行。alloc-match-test.js 场景C 会停用 DP01，
  //   一旦没恢复，下一轮所有依赖 DP01 的用例会连锁失败，而且报错完全不提 DP01。
  //   这里在收尾时直接查库修复，并把结果写进报告，永久留痕。
  let guardOk = null;
  try {
    const guardScript = path.join(E2E, 'dp01-guard.js');
    if (fs.existsSync(guardScript)) {
      const g = spawnSync(process.execPath, [guardScript], {
        cwd: E2E, encoding: 'utf8', timeout: 60000,
      });
      guardOk = g.status === 0;
      const line = ((g.stdout || '') + (g.stderr || '')).trim().split(/\r?\n/).pop() || '';
      console.log(`\n[基线守护] ${guardOk ? '✓' : '✗'} ${line}`);
    }
  } catch (e) {
    console.log(`\n[基线守护] 执行失败：${e.message}`);
  }
  report.guard = { dp01: guardOk };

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

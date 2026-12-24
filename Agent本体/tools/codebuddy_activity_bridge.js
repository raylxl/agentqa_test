#!/usr/bin/env node
/**
 * codebuddy_activity_bridge.js — 把 CodeBuddy / Multica(CodeBuddy 运行时) 会话记录
 * （~/.codebuddy/projects/<cwd-key>/<sessionId>.jsonl）转成计时工具认的活动底账行
 * （.zcode/agent_activity.jsonl），给 timeline_mark.py 当底账取数。
 *
 * 为什么需要：ZCode 宿主有 PostToolUse / UserPromptSubmit / Stop 钩子写底账；Multica 里
 * 跑在 CodeBuddy 运行时的 agent（如调度方-WB）既不触发 ~/.codebuddy 的钩子（那边注册的是
 * 别家 hook），也读不到 CLAUDE_CONFIG_DIR 下我们自己的 hooks → 底账 0 行 → timeline_mark
 * 只能标 unknown/wall。CodeBuddy 会话记录每行带毫秒 timestamp，可等价还原回合与工具时刻。
 *
 * 用法：
 *   node codebuddy_activity_bridge.js --session <CodeBuddy 会话 id> [--merge]
 *        --session   会话 id（= CODEBUDDY_SESSION_ID / CLAUDE_SESSION_ID；也接受 sid16 前缀）
 *        --merge     真的追加到底账（默认只 dry-run 打印将写入多少行）
 *        --cb-home   默认 %USERPROFILE%\.codebuddy
 *        --activity  默认 <ZCodetest>/.zcode/agent_activity.jsonl
 *        --state     默认 <activity 同目录>/codebuddy_bridge_state.json（按会话记已导入到第几行，幂等）
 *   node codebuddy_activity_bridge.js --selftest
 *
 * 产出事件（与 hooks 同形）：turn_in（回合开始）/ turn_out（回合结束）/ post（工具调用结束）
 * 回合边界：user message 且 providerData.startsNewUserRequest=true → turn_in；
 *           该回合最后一行（assistant message status=completed/incomplete 或回合尾事件）→ turn_out。
 * 过滤：只认本会话；行号 <= 已导入位点的跳过（幂等）；时间一律北京时间秒级。
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

function bj(ms) {
  // 北京时间，年月日时分秒（与 timeline_mark.fmt_dt 同格式）
  const d = new Date(ms + 8 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ` +
         `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}+08:00`;
}

function homeDir(opts) {
  return opts.cbHome || path.join(os.homedir(), '.codebuddy');
}

/** 在 <cb-home>/projects/* 下找 <session>.jsonl（先精确，再前缀匹配，要求唯一） */
function sessionFile(cbHome, sid) {
  const base = path.join(cbHome, 'projects');
  if (!fs.existsSync(base)) throw new Error(`CodeBuddy projects 目录不存在：${base}`);
  const hits = [];
  for (const proj of fs.readdirSync(base)) {
    const d = path.join(base, proj);
    let names;
    try { names = fs.readdirSync(d); } catch (e) { continue; }
    for (const n of names) {
      if (!n.endsWith('.jsonl')) continue;
      const stem = n.slice(0, -6);
      if (stem === sid) hits.unshift(path.join(d, n));
      else if (stem.startsWith(sid)) hits.push(path.join(d, n));
    }
  }
  if (!hits.length) throw new Error(`找不到会话记录：${sid}`);
  if (hits.length > 1) throw new Error(`会话 id 前缀不唯一（${hits.length} 个）：${sid}`);
  return hits[0];
}

/** 读 jsonl → {rows:[{line,rec}]}（坏行跳过，line 为 1 起的物理行号，做幂等位点） */
function readTranscript(file) {
  const text = fs.readFileSync(file, 'utf8');
  const rows = [];
  let bad = 0;
  let line = 0;
  for (const raw of text.split('\n')) {
    line++;
    const s = raw.trim();
    if (!s) continue;
    try {
      rows.push({ line, rec: JSON.parse(s) });
    } catch (e) {
      bad++;
    }
  }
  return { rows, bad, lines: line };
}

function isTurnIn(rec) {
  const pd = rec && rec.providerData;
  return rec && rec.type === 'message' && rec.role === 'user' && !!(pd && pd.startsNewUserRequest);
}

/** → [{line, time, event, tool}]；回合按「下一个 turn_in 之前」收口，最后一回合留开（由工具按底账收口） */
function toActivity(items) {
  const evs = items
    .filter((x) => x && x.rec && typeof x.rec.timestamp === 'number')
    .sort((a, b) => a.line - b.line);
  const out = [];
  let cur = null; // {startLine, start, last, lastLine}
  const flush = (close) => {
    if (!cur) return;
    out.push({ line: cur.startLine, time: cur.start, event: 'turn_in', tool: 'UserPromptSubmit' });
    if (close) out.push({ line: cur.lastLine, time: cur.last, event: 'turn_out', tool: 'Stop' });
    cur = null;
  };
  for (const { line, rec } of evs) {
    if (isTurnIn(rec)) {
      flush(true);
      cur = { start: rec.timestamp, last: rec.timestamp, startLine: line, lastLine: line };
      continue;
    }
    if (cur) {
      if (rec.timestamp >= cur.last) {
        cur.last = rec.timestamp;
        cur.lastLine = line;
      }
    }
    if (rec.type === 'function_call_result' && rec.status !== 'incomplete') {
      out.push({ line, time: rec.timestamp, event: 'post', tool: String(rec.name || 'Tool') });
    }
  }
  flush(false); // 进行中的回合：只写 turn_in，不伪造结束
  return out.sort((a, b) => a.line - b.line);
}

function loadState(p) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    return {};
  }
}

function saveState(p, s) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(s, null, 2), 'utf8');
}

function merge({ sid, cbHome, activity, state, dry }) {
  const file = sessionFile(cbHome, sid);
  const fullSid = path.basename(file, '.jsonl');
  const { rows, bad, lines } = readTranscript(file);
  const acts = toActivity(rows);
  const st = loadState(state);
  const from = st[fullSid] || 0;
  const fresh = acts.filter((a) => a.line > from);
  const st16 = String(fullSid).slice(0, 16);
  // 与既有底账行同形（json.dumps 默认分隔符：冒号后带空格）；timeline_mark.sid_seen 按 "sid": "…" 字面匹配
  const rowLine = (a) => '{"ts": ' + JSON.stringify(bj(a.time)) + ', "event": ' + JSON.stringify(a.event) +
    ', "tool": ' + JSON.stringify(a.tool) + ', "fp": "", "sid": ' + JSON.stringify(st16) +
    ', "src": "codebuddy-bridge"}';
  const outLines = fresh.map(rowLine);
  console.log(`[i] 会话 ${fullSid}：行 ${lines}（坏行 ${bad}）、活动行 ${acts.length}、` +
              `已导入至 line=${from}、本次新增 ${fresh.length}`);
  if (dry) {
    for (const l of outLines.slice(0, 5)) console.log('    ' + l);
    if (outLines.length > 5) console.log(`    …（共 ${outLines.length} 行，加 --merge 落盘）`);
    return 0;
  }
  if (outLines.length) {
    fs.mkdirSync(path.dirname(activity), { recursive: true });
    fs.appendFileSync(activity, outLines.join('\n') + '\n', 'utf8');
  }
  // 位点取已扫到的最大物理行号（本会话记录只追加，下一次只导新增行）
  const mark = Math.max(from, lines);
  if (mark !== from) { st[fullSid] = mark; saveState(state, st); }
  console.log(`[OK] 追加 ${outLines.length} 行 → ${activity}；位点 line=${mark}；` +
              `打点时请设 ZCODE_SESSION_ID=${st16}`);
  return 0;
}

function selftest() {
  let ok = true;
  const eq = (name, got, exp) => {
    const good = JSON.stringify(got) === JSON.stringify(exp);
    ok = ok && good;
    console.log(`  ${good ? '✓' : '✗'} ${name}：${JSON.stringify(got)}` + (good ? '' : `（应为 ${JSON.stringify(exp)}）`));
  };
  eq('北京时间格式', bj(Date.UTC(2026, 11, 10, 6, 30, 5)), '2026-12-10 14:30:05+08:00');
  // 两回合：回合1 收口（turn_in + 2 post + turn_out），回合2 进行中（turn_in + 1 post）
  const items = [
    { line: 1, rec: { type: 'message', role: 'user', providerData: { startsNewUserRequest: true }, timestamp: 1000 } },
    { line: 2, rec: { type: 'function_call', name: 'Bash', timestamp: 1500 } },
    { line: 3, rec: { type: 'function_call_result', name: 'Bash', status: 'completed', timestamp: 3000 } },
    { line: 4, rec: { type: 'message', role: 'assistant', status: 'completed', timestamp: 4000 } },
    { line: 5, rec: { type: 'function_call_result', name: 'Write', status: 'completed', timestamp: 3500 } },
    { line: 6, rec: { type: 'message', role: 'user', providerData: { startsNewUserRequest: true }, timestamp: 9000 } },
    { line: 7, rec: { type: 'function_call_result', name: 'Read', status: 'completed', timestamp: 10000 } },
    { line: 8, rec: { type: 'message', role: 'user', providerData: { isCompactContinue: true }, timestamp: 11000 } },
  ];
  const a = toActivity(items);
  eq('活动行数（turn_in×2 + post×3 + turn_out×1）', a.length, 6);
  eq('回合起点', a.filter((x) => x.event === 'turn_in').map((x) => x.time), [1000, 9000]);
  eq('回合1 止点＝回合内最后一个事件（乱序行取最大时刻）', a.filter((x) => x.event === 'turn_out').map((x) => x.time), [4000]);
  eq('工具时刻取 function_call_result', a.filter((x) => x.event === 'post').map((x) => x.time), [3000, 3500, 10000]);
  eq('工具名', a.filter((x) => x.event === 'post').map((x) => x.tool), ['Bash', 'Write', 'Read']);
  eq('进行中回合不收口（仅 1 个 turn_out）', a.filter((x) => x.event === 'turn_out').length, 1);
  eq('压缩续接消息不算新回合', a.filter((x) => x.event === 'turn_in').length, 2);
  // 幂等位点：只导 line > from
  eq('幂等过滤', a.filter((x) => x.line > 5).map((x) => x.event), ['turn_in', 'post']);
  console.log(`[${ok ? 'GREEN' : 'RED'}] codebuddy_activity_bridge selftest ${ok ? '全过' : '有失败项'}`);
  return ok ? 0 : 1;
}

function main(argv) {
  const a = { cbHome: homeDir({}), dry: true };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--selftest') return selftest();
    if (k === '--merge') { a.dry = false; continue; }
    if (k.startsWith('--')) { a[k.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = argv[i + 1]; i++; }
  }
  const activity = a.activity || path.join(__dirname, '..', '..', '..', '.zcode', 'agent_activity.jsonl');
  const state = a.state || path.join(path.dirname(activity), 'codebuddy_bridge_state.json');
  const sid = a.session || process.env.CODEBUDDY_SESSION_ID || process.env.CLAUDE_SESSION_ID || '';
  if (!sid) {
    console.log('用法：node codebuddy_activity_bridge.js --session <CodeBuddy 会话 id> [--merge] ｜ --selftest\n' +
                '      （不给 --session 时取环境变量 CODEBUDDY_SESSION_ID / CLAUDE_SESSION_ID）');
    return 2;
  }
  try {
    return merge({ sid: String(sid).trim(), cbHome: homeDir(a), activity, state, dry: a.dry });
  } catch (e) {
    console.log('[RED] ' + e.message);
    return 2;
  }
}

process.exit(main(process.argv));

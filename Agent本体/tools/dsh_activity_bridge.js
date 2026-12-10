#!/usr/bin/env node
/**
 * dsh_activity_bridge.js — 把 DSH 会话记录（.dsh/sessions/<proj>/<id>/session.v4.jsonl.zstd）
 * 转成计时工具认的活动底账行（.zcode/agent_activity.jsonl），给 timeline_mark.py 当第 4 路取数。
 *
 * 为什么需要：ZCode 宿主有 PostToolUse / UserPromptSubmit / Stop 钩子写底账；
 * DSH 宿主不触发这些钩子 → timeline_mark 取不到底账，只能标 wall（墙钟含用户等待，违反
 * 「净耗时=agent 操作」口径）。DSH 记录里每个事件都带毫秒 time，可等价还原回合与工具时刻。
 *
 * 用法：
 *   node dsh_activity_bridge.js --session <DSH 会话 id> [--merge]
 *        --session   session-xxxxxxxx-…（也是打点时 ZCODE_SESSION_ID 要设的值）
 *        --merge     真的追加到底账（默认只 dry-run 打印将写入多少行）
 *        --dsh-home  默认 %USERPROFILE%\.dsh
 *        --activity  默认 <ZCodetest>/.zcode/agent_activity.jsonl
 *        --state     默认 <activity 同目录>/dsh_bridge_state.json（按会话记已导入 seq，幂等）
 *   node dsh_activity_bridge.js --selftest
 *
 * 产出事件（与 hooks 同形）：turn_in（回合开始）/ turn_out（回合结束）/ post（工具调用结束）
 * 过滤：只认本会话；seq <= 已导入位点的跳过（幂等）；时间一律北京时间秒级。
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]); // zstd frame magic（记录是追加写的多帧）
const TURN_IN_TYPES = new Set(['turn/start']);
const POST_TYPES = new Set(['tool/result']);

function bj(ms) {
  // 北京时间，年月日时分秒（与 timeline_mark.fmt_dt 同格式）
  const d = new Date(ms + 8 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ` +
         `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}+08:00`;
}

function sessionFile(dshHome, sid) {
  const base = path.join(dshHome, 'sessions');
  if (!fs.existsSync(base)) throw new Error(`DSH sessions 目录不存在：${base}`);
  let hit = null;
  for (const proj of fs.readdirSync(base)) {
    const f = path.join(base, proj, sid, 'session.v4.jsonl.zstd');
    if (fs.existsSync(f)) hit = f;
  }
  if (!hit) throw new Error(`找不到会话记录：${sid}`);
  return hit;
}

function readTranscript(file) {
  const buf = fs.readFileSync(file);
  const cuts = [];
  let i = 0;
  while (true) {
    const j = buf.indexOf(MAGIC, i);
    if (j < 0) break;
    cuts.push(j);
    i = j + 4;
  }
  if (!cuts.length) throw new Error('不是 zstd 帧序列（魔数未命中）');
  const parts = [];
  let bad = 0;
  for (let k = 0; k < cuts.length; k++) {
    const end = k + 1 < cuts.length ? cuts[k + 1] : buf.length;
    try {
      parts.push(zlib.zstdDecompressSync(buf.subarray(cuts[k], end)));
    } catch (e) {
      bad++;
    }
  }
  const rows = [];
  for (const line of Buffer.concat(parts).toString('utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      rows.push(JSON.parse(line));
    } catch (e) {
      /* 半行跳过 */
    }
  }
  return { rows, frames: cuts.length, bad };
}

/** → [{seq, time, event, tool}]；回合按「下一个 turn_in 之前」收口，最后一回合留开（由工具按底账收口） */
function toActivity(rows) {
  const evs = rows
    .filter((r) => r && typeof r.time === 'number' && typeof r.seq === 'number')
    .sort((a, b) => a.seq - b.seq);
  const out = [];
  let cur = null; // {start, last}
  const flush = (close) => {
    if (!cur) return;
    out.push({ seq: cur.turnSeq, time: cur.start, event: 'turn_in', tool: 'UserPromptSubmit' });
    if (close) out.push({ seq: cur.lastSeq, time: cur.last, event: 'turn_out', tool: 'Stop' });
    cur = null;
  };
  for (const r of evs) {
    if (TURN_IN_TYPES.has(r.type)) {
      flush(true);
      cur = { start: r.time, last: r.time, turnSeq: r.seq, lastSeq: r.seq };
      continue;
    }
    if (cur) {
      if (r.time >= cur.last) {
        cur.last = r.time;
        cur.lastSeq = r.seq;
      }
    }
    if (POST_TYPES.has(r.type)) out.push({ seq: r.seq, time: r.time, event: 'post', tool: 'Tool' });
  }
  flush(false); // 进行中的回合：只写 turn_in，不伪造结束
  return out.sort((a, b) => a.seq - b.seq);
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

function merge({ sid, dshHome, activity, state, dry }) {
  const file = sessionFile(dshHome, sid);
  const { rows, frames, bad } = readTranscript(file);
  const acts = toActivity(rows);
  const st = loadState(state);
  const from = st[sid] || 0;
  const fresh = acts.filter((a) => a.seq > from);
  const st16 = String(sid).slice(0, 16);
  const lines = fresh.map((a) => JSON.stringify({
    ts: bj(a.time), event: a.event, tool: a.tool, fp: '', sid: st16, src: 'dsh-bridge',
  }));
  console.log(`[i] 会话 ${sid}：帧 ${frames}（坏帧 ${bad}）、事件 ${rows.length}、活动行 ${acts.length}、` +
              `已导入至 seq=${from}、本次新增 ${fresh.length}`);
  if (dry) {
    for (const l of lines.slice(0, 5)) console.log('    ' + l);
    if (lines.length > 5) console.log(`    …（共 ${lines.length} 行，加 --merge 落盘）`);
    return 0;
  }
  if (lines.length) {
    fs.mkdirSync(path.dirname(activity), { recursive: true });
    fs.appendFileSync(activity, lines.join('\n') + '\n', 'utf8');
    st[sid] = acts.length ? acts[acts.length - 1].seq : from;
    saveState(state, st);
  }
  console.log(`[OK] 追加 ${lines.length} 行 → ${activity}；位点 seq=${st[sid] || from}；` +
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
  // 两回合：回合1 收口，回合2 进行中
  const rows = [
    { seq: 1, time: 1000, type: 'turn/start' },
    { seq: 2, time: 2000, type: 'tool/call' },
    { seq: 3, time: 3000, type: 'tool/result' },
    { seq: 4, time: 9000, type: 'turn/start' },
    { seq: 5, time: 10000, type: 'tool/result' },
  ];
  const a = toActivity(rows);
  eq('活动行数（turn_in×2 + post×2 + turn_out×1）', a.length, 5);
  eq('回合起点', a.filter((x) => x.event === 'turn_in').map((x) => x.time), [1000, 9000]);
  eq('回合1 止点＝回合内最后一个事件', a.filter((x) => x.event === 'turn_out').map((x) => x.time), [3000]);
  eq('工具时刻取 tool/result', a.filter((x) => x.event === 'post').map((x) => x.time), [3000, 10000]);
  console.log(`[${ok ? 'GREEN' : 'RED'}] dsh_activity_bridge selftest ${ok ? '全过' : '有失败项'}`);
  return ok ? 0 : 1;
}

function main(argv) {
  const a = { dshHome: path.join(os.homedir(), '.dsh'), dry: true };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--selftest') return selftest();
    if (k === '--merge') { a.dry = false; continue; }
    if (k.startsWith('--')) { a[k.slice(2)] = argv[i + 1]; i++; }
  }
  const activity = a.activity || path.join(__dirname, '..', '..', '..', '.zcode', 'agent_activity.jsonl');
  const state = a.state || path.join(path.dirname(activity), 'dsh_bridge_state.json');
  if (!a.session) {
    console.log('用法：node dsh_activity_bridge.js --session <DSH 会话 id> [--merge] ｜ --selftest');
    return 2;
  }
  try {
    return merge({ sid: a.session, dshHome: a.dshHome, activity, state, dry: a.dry });
  } catch (e) {
    console.log('[RED] ' + e.message);
    return 2;
  }
}

process.exit(main(process.argv));

# -*- coding: utf-8 -*-
"""metrics_quality.py — 质量度量「可算集」取数器（P0-1 / 方案工作流 B）

设计边界（写死在代码里，防日后跑偏）：
1. **只从已有账本/规格池取数**，不新增人工填报、不手写数字；
2. 算得出来的照算，算不出来的输出 `N/A + 不可算原因`，**禁止用「待补」「0」占位**；
3. 每个数字都能回到一条可重跑命令（输出里带 `出处`）；
4. `--write` 幂等；`--check` 比对存储快照与实时重算，漂移即 exit 1。

数据源（全部经 `agent_paths.resolve()` 解析，不写死机器路径）：
- 执行账本：`{paths.用例文件}/执行记录/*.jsonl`
- 执行集：  `{paths.用例文件}/执行记录/执行范围清单.json`（只有一份，2026-10-27，A~D 四章）
- 规格池：  `{paths.jt_chrome}/pw_layered/specs/*.js`（spec 内自带 `TC-…` 引用）
- 产出：    `{paths.ai_test}/质量度量_当前_v1.md` + `quality_metrics.json`

用法：
  python metrics_quality.py            # 打印当前口径与数字（不落盘）
  python metrics_quality.py --write    # 生成 md + json
  python metrics_quality.py --check    # 校验快照无漂移
  python metrics_quality.py --json     # 只输出 json
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import agent_paths  # noqa: E402

# ── 判定词表：账本里实际出现过的写法 → 四态 ────────────────────────────────
# 别名表必须显式列出；未知值进「未归类」，绝不静默丢弃（P0-1 的根因就是口径散）
ALIASES = {
    "通过": "PASS", "PASS": "PASS", "通过（改判）": "PASS", "改判通过": "PASS",
    "失败": "FAIL", "FAIL": "FAIL", "缺陷未修复维持": "FAIL",
    "BLOCKED": "BLOCKED", "阻塞": "BLOCKED", "SUSPEND": "BLOCKED", "挂起": "BLOCKED",
    "NOT_EXECUTED": "NOT_EXECUTED", "失效跳过": "NOT_EXECUTED", "失效出示": "NOT_EXECUTED",
    "MANUAL": "NOT_EXECUTED",
}
STATES = ("PASS", "FAIL", "BLOCKED", "NOT_EXECUTED")
TC_RE = re.compile(r"TC-[A-Z0-9]+(?:-[A-Z0-9]+)+")
SPEC_TC_RE = re.compile(r"TC-[A-Z0-9]+(?:-[A-Z0-9]+)+")


def _p(name: str) -> Path:
    p = agent_paths.resolve(name)
    if p is None:
        raise SystemExit(f"[metrics] 路径解析失败：paths.{name}（先跑 agent_paths.py --doctor）")
    return Path(p)


def ledger_files() -> list[Path]:
    d = _p("用例文件") / "执行记录"
    return sorted((p for p in d.glob("*.jsonl") if p.is_file()), key=lambda p: p.stat().st_mtime)


def scope_file() -> Path | None:
    f = _p("用例文件") / "执行记录" / "执行范围清单.json"
    return f if f.is_file() else None


def spec_files() -> list[Path]:
    d = _p("jt_chrome") / "pw_layered" / "specs"
    return sorted(d.glob("*.js")) if d.is_dir() else []


VERDICT_KEYS = ("判定", "status", "结果", "result")


def _state_of(row: dict) -> str:
    raw = None
    for k in VERDICT_KEYS:
        if row.get(k) is not None:
            raw = row[k]
            break
    if raw is None:
        return "UNKNOWN"
    return ALIASES.get(str(raw).strip(), "UNKNOWN")


def scan_ledgers() -> dict:
    """读全部账本。

    去重粒度 = **(账本文件, TC)**：文件内后出现的行覆盖前面的行（复测行＝终态）；
    **不做跨文件 TC 去重**——同一 TC 号（如 `TC-GEN-EDIT01`）在不同需求的账本里会复用，
    跨文件合并会把甲需求的 PASS 覆盖到乙需求，得出假通过率。跨文件复用数单独统计并披露。
    """
    files = ledger_files()
    rows_total = rows_tc = rows_other = evidence_rows = unclassified = rows_no_verdict = 0
    unclassified_samples: list[str] = []
    per_file: dict[str, dict[str, str]] = {}
    tc_files: dict[str, set[str]] = defaultdict(set)
    retest_rows: list[dict] = []
    fingerprint = hashlib.sha1()

    for f in files:
        fingerprint.update(f"{f.name}:{f.stat().st_size}:{int(f.stat().st_mtime)};".encode())
        finals: dict[str, str] = {}
        with f.open(encoding="utf-8", errors="replace") as fh:
            for lineno, line in enumerate(fh, 1):
                line = line.strip()
                if not line:
                    continue
                try:
                    row = json.loads(line)
                except Exception:
                    rows_other += 1
                    continue
                if not isinstance(row, dict):
                    rows_other += 1
                    continue
                rows_total += 1
                tc = row.get("TC") or row.get("tc") or row.get("case_id") or row.get("id")
                if not tc:
                    rows_other += 1
                    continue
                if row.get("type") and not (row.get("判定") or row.get("status") or row.get("结果")):
                    evidence_rows += 1          # 证据/附加行，不是判定行
                    continue
                rows_tc += 1
                if not any(row.get(k) is not None for k in VERDICT_KEYS):
                    rows_no_verdict += 1      # 只有进度/摘要行，没有判定字段
                    continue
                st = _state_of(row)
                if st == "UNKNOWN":
                    unclassified += 1
                    if len(unclassified_samples) < 8:
                        raw = next((row.get(k) for k in VERDICT_KEYS if row.get(k) is not None), "?")
                        unclassified_samples.append(f"{f.name}:{lineno} 判定={raw!r}")
                    continue
                finals[str(tc)] = st
                tc_files[str(tc)].add(f.name)
                if row.get("retest") or row.get("retestOf"):
                    retest_rows.append({"tc": str(tc), "state": st, "src": f"{f.name}:{lineno}"})
        per_file[f.name] = finals

    spec_tcs = set()
    for s in spec_files():
        try:
            txt = s.read_text(encoding="utf-8", errors="replace")
        except Exception:
            continue
        spec_tcs.update(m.group(0) for m in SPEC_TC_RE.finditer(txt))

    return {
        "files": files,
        "rows_total": rows_total,
        "rows_tc": rows_tc,
        "rows_other": rows_other,
        "rows_no_verdict": rows_no_verdict,
        "evidence_rows": evidence_rows,
        "unclassified": unclassified,
        "unclassified_samples": unclassified_samples,
        "per_file": per_file,
        "tc_files": tc_files,
        "retest_rows": retest_rows,
        "spec_tcs": spec_tcs,
        "fingerprint": fingerprint.hexdigest()[:16],
    }


def compute() -> dict:
    s = scan_ledgers()
    counts = Counter()
    for finals in s["per_file"].values():
        counts.update(finals.values())
    judged = sum(counts[k] for k in STATES)
    pass_fail = counts["PASS"] + counts["FAIL"]

    rt = Counter(r["state"] for r in s["retest_rows"])
    rt_total = sum(rt.values())

    pass_tcs = {tc for finals in s["per_file"].values() for tc, st in finals.items() if st == "PASS"}
    hit = pass_tcs & s["spec_tcs"]
    multi = {tc: sorted(fs) for tc, fs in s["tc_files"].items() if len(fs) > 1}

    coverage = None
    sf = scope_file()
    all_tcs = set(s["tc_files"])
    if sf:
        try:
            data = json.loads(sf.read_text(encoding="utf-8"))
            scope_tcs = {str(x.get("TC")) for rows in data.values() for x in rows if x.get("TC")}
            if scope_tcs:
                executed = scope_tcs & all_tcs
                coverage = {
                    "scope_total": len(scope_tcs),
                    "scope_done": len(executed),
                    "ratio": round(len(executed) / len(scope_tcs), 4),
                }
        except Exception:
            coverage = None

    metrics = {
        "四态分布": {
            "PASS": counts["PASS"], "FAIL": counts["FAIL"],
            "BLOCKED": counts["BLOCKED"], "NOT_EXECUTED": counts["NOT_EXECUTED"],
            "已判定合计": judged,
            "未归类": s["unclassified"],
            "非账本行（无 TC 字段，其他结构）": s["rows_other"],
            "证据/附加行（type 字段，非判定）": s["evidence_rows"],
            "无判定行（有 TC、无判定字段）": s["rows_no_verdict"],
            "口径": "账本条目级（同一 TC 号在不同需求账本里会复用，故合计≠唯一用例数）",
        },
        "通过率": {
            "值": round(counts["PASS"] / pass_fail, 4) if pass_fail else None,
            "口径": "PASS ÷ (PASS+FAIL)，即「有明确成败的终态」内通过占比；不含 BLOCKED/NOT_EXECUTED；账本条目级",
        },
        "复测通过率": {
            "复测条数": rt_total,
            "复测PASS": rt["PASS"],
            "值": round(rt["PASS"] / rt_total, 4) if rt_total else None,
            "口径": "账本带 retest/retestOf 的行里 PASS 占比",
        },
        "spec沉淀率": {
            "PASS用例数": len(pass_tcs),
            "有spec的PASS数": len(hit),
            "值": round(len(hit) / len(pass_tcs), 4) if pass_tcs else None,
            "口径": "PASS 用例（按 TC 号去重）中，规格池里能按 TC 号找到 spec 的占比",
        },
        "跨账本复用TC": {
            "数量": len(multi),
            "样例": dict(list(multi.items())[:5]),
            "说明": "同一 TC 号出现在多个需求账本里；这些号不能跨需求合并统计",
        },
        "执行覆盖率": coverage or {
            "值": None,
            "不可算原因": "执行集只有一份 2026-10-27 的 A~D 四章清单，覆盖 1 个需求；全量执行集未结构化（治理 JSON 的 planned_tc_ids 未汇总）",
        },
        "假PASS率": {"值": None, "不可算原因": "usecase-qc 结论是自由文本报告，未结构化到「假 PASS 条数」字段"},
        "漏测率（需求线）": {"值": None, "不可算原因": "上线后逃逸缺陷无结构化数据源（一站式/ISS 未接）"},
        "漏测率（用例）": {"值": None, "不可算原因": "同上：无逃逸缺陷 ↔ 用例的映射"},
        "缺陷检出密度": {"值": None, "不可算原因": "缺陷台账为叙述文字，无结构化缺陷账本"},
    }
    return {
        "generated_at": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "inputs": {
            "账本文件数": len(s["files"]),
            "账本行数": s["rows_total"],
            "账本内TC行数": s["rows_tc"],
            "规格池文件数": len(spec_files()),
            "规格池内TC数": len(s["spec_tcs"]),
            "指纹": s["fingerprint"],
        },
        "未归类样例": s["unclassified_samples"],
        "metrics": metrics,
    }


def _cmd_hint() -> list[str]:
    return [
        "Get-ChildItem \"{用例文件}\\执行记录\\*.jsonl\" | Measure-Object",
        "python -X utf8 Agent本体\\tools\\metrics_quality.py --json",
        "Get-ChildItem \"{jt_chrome}\\pw_layered\\specs\\*.js\" | Measure-Object",
    ]


def render_md(m: dict) -> str:
    mt = m["metrics"]
    inp = m["inputs"]

    def cell(v):
        return "N/A" if v["值"] is None else f"{v['值']}"

    lines = [
        "# 质量度量 · 当前值 v1（自动生成，勿手改）",
        "",
        f"> 生成时间：{m['generated_at']}　|　取数器：`Agent本体\\tools\\metrics_quality.py --write`",
        "> 口径正本：`AiTest\\质量度量口径_v1.md`。本文件只填「可算集」；不可算项一律 **N/A + 原因**，禁止用 0/待补 占位。",
        "",
        "## 一、取数输入（可复核）",
        "",
        "| 项 | 值 |",
        "|---|---|",
        f"| 执行账本文件 | {inp['账本文件数']} 个 `*.jsonl` |",
        f"| 账本总行 | {inp['账本行数']} |",
        f"| 带 TC 的账本行 | {inp['账本内TC行数']} |",
        f"| 规格池文件 | {inp['规格池文件数']} 个 `specs\\*.js` |",
        f"| 规格池内 TC 引用 | {inp['规格池内TC数']} |",
        f"| 输入指纹（文件/大小/时间） | `{inp['指纹']}` |",
        "",
        "## 二、可算集",
        "",
        "| 指标 | 值 | 口径 |",
        "|---|---|---|",
        f"| 通过率 | {cell(mt['通过率'])} | {mt['通过率']['口径']} |",
        f"| 复测通过率 | {cell(mt['复测通过率'])}（{mt['复测通过率']['复测PASS']}/{mt['复测通过率']['复测条数']}） | {mt['复测通过率']['口径']} |",
        f"| spec 沉淀率 | {cell(mt['spec沉淀率'])}（{mt['spec沉淀率']['有spec的PASS数']}/{mt['spec沉淀率']['PASS用例数']}） | {mt['spec沉淀率']['口径']} |",
        "",
        "## 三、四态分布（账本条目级，同一 TC 号跨需求复用不合并）",
        "",
        "| 状态 | 条数 |",
        "|---|---|",
        f"| PASS | {mt['四态分布']['PASS']} |",
        f"| FAIL | {mt['四态分布']['FAIL']} |",
        f"| BLOCKED | {mt['四态分布']['BLOCKED']} |",
        f"| NOT_EXECUTED | {mt['四态分布']['NOT_EXECUTED']} |",
        f"| **已判定合计** | {mt['四态分布']['已判定合计']} |",
        f"| 未归类（判定值不在词表内） | {mt['四态分布']['未归类']} |",
        f"| 证据/附加行（带 type，非判定） | {mt['四态分布']['证据/附加行（type 字段，非判定）']} |",
        f"| 无判定行（有 TC、无判定字段） | {mt['四态分布']['无判定行（有 TC、无判定字段）']} |",
        f"| 非账本行（无 TC，他种结构） | {mt['四态分布']['非账本行（无 TC 字段，其他结构）']} |",
        "",
        f"> 口径：{mt['四态分布']['口径']}。",
        f"> 跨账本复用的 TC 号 **{mt['跨账本复用TC']['数量']}** 个（样例：`{', '.join(mt['跨账本复用TC']['样例']) or '无'}`），"
        "这些号不能跨需求相加，故本表是「账本条目」口径，不是「唯一用例」口径。",
        "",
    ]
    if m["未归类样例"]:
        lines += ["> 未归类样例（需补词表或修账本）：", ">"]
        lines += [f"> - `{x}`" for x in m["未归类样例"]]
        lines.append("")

    cov = mt["执行覆盖率"]
    lines += [
        "## 四、不可算集（N/A 是结论，不是待办）",
        "",
        "| 指标 | 状态 | 原因 |",
        "|---|---|---|",
    ]
    for k in ("执行覆盖率", "假PASS率", "漏测率（需求线）", "漏测率（用例）", "缺陷检出密度"):
        v = mt[k]
        if v.get("值") is None:
            lines.append(f"| {k} | N/A | {v.get('不可算原因', '')} |")
    if cov.get("值") is not None:
        lines.append(f"\n> 执行覆盖率局部可算：{cov['scope_done']}/{cov['scope_total']}（{cov['ratio']}，范围＝2026-10-27 A~D 四章清单）")
    lines += [
        "",
        "## 五、出处（每个数字一条可重跑命令）",
        "",
        "```powershell",
        'python -X utf8 "D:\\tester\\ZCodetest\\agentqa_test\\Agent本体\\tools\\metrics_quality.py" --json',
        'python -X utf8 "D:\\tester\\ZCodetest\\agentqa_test\\Agent本体\\tools\\metrics_quality.py" --check',
        "```",
        "",
        "## 六、版式约定",
        "",
        "- 本文件由 `--write` 全量重写，**禁手改**；口径变更改 `质量度量口径_v1.md` 与取数器，不直接改数字。",
        "- `--check` 比对「存储快照 vs 实时重算」，任一指标漂移 exit 1；账本新增/回填后需重跑 `--write` 并提交。",
        "",
    ]
    return "\n".join(lines)


def _paths() -> tuple[Path, Path]:
    ai = _p("ai_test")
    return ai / "质量度量_当前_v1.md", ai / "quality_metrics.json"


def _strip_volatile(m: dict) -> dict:
    out = json.loads(json.dumps(m, ensure_ascii=False))
    out.pop("generated_at", None)
    return out


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="metrics_quality", description="质量度量可算集取数器")
    ap.add_argument("--write", action="store_true", help="生成 md + json")
    ap.add_argument("--check", action="store_true", help="校验快照无漂移")
    ap.add_argument("--strict", action="store_true", help="配合 --check：账本单纯增长也算红（默认只告警）")
    ap.add_argument("--json", action="store_true", help="只打印 json")
    a = ap.parse_args(argv)

    m = compute()
    md_path, json_path = _paths()
    if a.json:
        print(json.dumps(m, ensure_ascii=False, indent=2))
        return 0
    if a.check:
        if not json_path.is_file():
            print(f"[check] 缺少快照：{json_path}（先 --write）")
            return 1
        old = json.loads(json_path.read_text(encoding="utf-8"))
        cur = _strip_volatile(m)
        if _strip_volatile(old) != cur:
            oi, ci = old.get("inputs", {}), cur.get("inputs", {})
            append_only = (
                oi.get("账本文件数") == ci.get("账本文件数")
                and (ci.get("账本行数") or 0) > (oi.get("账本行数") or 0)
                and oi.get("规格池文件数") == ci.get("规格池文件数")
            )
            if append_only and not a.strict:
                print(f"[stale] 账本在增长：{oi.get('账本行数')} → {ci.get('账本行数')} 行（+"
                      f"{(ci.get('账本行数') or 0) - (oi.get('账本行数') or 0)}），快照未重算。")
                print("[stale] 这是执行中的正常状态（另一会话在写账本）；收尾跑 --write 固化，要严格失败加 --strict")
                return 0
            old_m, new_m = old.get("metrics", {}), cur.get("metrics", {})
            for k in new_m:
                if old_m.get(k) != new_m.get(k):
                    print(f"[drift] {k}: 快照={json.dumps(old_m.get(k), ensure_ascii=False)} → 重算={json.dumps(new_m.get(k), ensure_ascii=False)}")
            if old.get("inputs") != cur.get("inputs"):
                print(f"[drift] inputs: {old.get('inputs')} → {cur.get('inputs')}")
            print("[check] 有漂移：账本变了但快照没更（跑 --write 并提交）")
            return 1
        print(f"[check] 无漂移（指纹 {cur['inputs']['指纹']}）")
        return 0
    if a.write:
        ai = _p("ai_test")
        ai.mkdir(parents=True, exist_ok=True)
        md_path.write_text(render_md(m), encoding="utf-8")
        json_path.write_text(json.dumps(m, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"[write] {md_path}")
        print(f"[write] {json_path}")
        print(f"[write] 通过率={m['metrics']['通过率']['值']} 复测={m['metrics']['复测通过率']['值']} "
              f"spec沉淀={m['metrics']['spec沉淀率']['值']}")
        return 0

    print(render_md(m))
    return 0


if __name__ == "__main__":
    sys.exit(main())

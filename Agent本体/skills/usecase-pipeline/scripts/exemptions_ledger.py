# -*- coding: utf-8 -*-
"""exemptions_ledger.py — 统一豁免/批准台账（P1 v1 2026-12-16）

把 coverage_parity / provenance_check / W08 的批准项合并成一份可审计台账：
  _exemptions.json + _exemptions.md（谁、何时、哪条、为什么批准）。
只读输入；不改变各门禁结果。

用法：
  python exemptions_ledger.py --coverage <coverage.json> [--provenance <prov.json>] [--w08 <w08.json>] \
      --out <_exemptions.md> [--out-json <_exemptions.json>]
  python exemptions_ledger.py --selftest
"""
import argparse
import io
import json
import os
import sys
import tempfile
import time


PENDING_KEYS = ("missing", "changed", "downgraded", "rule_gaps", "required_gaps")
# challenger_preflight.py 的 W08 项用 check 字段（w08_new），旧版/手工台账可能用 kind
W08_KINDS = ("w08", "w08_new", "w08_tail")


def read_json(p, label=""):
    if not p:
        return {}
    if not os.path.isfile(p):
        print("[WARN] %s 不存在，按空处理：%s" % (label or "输入文件", p), file=sys.stderr)
        return {}
    return json.load(io.open(p, encoding="utf-8-sig"))


def w08_items(w):
    """取 W08 项。challenger_preflight 返回 {"ok","hard","warn","stats","quotes"}，没有 approved/w08 键，
    所以硬编码 approved 会恒空——按 kind/check 从 hard/warn 里筛。"""
    if isinstance(w, list):
        return w
    items = []
    for key in ("approved", "w08"):  # 兼容旧版/手工台账直接给批准项
        v = w.get(key)
        if isinstance(v, list):
            items += v
    for key in ("hard", "warn"):
        items += [x for x in (w.get(key) or [])
                  if isinstance(x, dict) and str(x.get("kind") or x.get("check") or "") in W08_KINDS]
    return items


def build(coverage=None, provenance=None, w08=None):
    cov = read_json(coverage, "--coverage")
    prov = read_json(provenance, "--provenance")
    w = read_json(w08, "--w08") if w08 else {}
    approved = cov.get("approved") or []
    sections = {
        "coverage": {
            "approved": approved,
            "missing": cov.get("missing") or [],
            "changed": cov.get("changed") or [],
            "downgraded": cov.get("downgraded") or [],
            "rule_gaps": cov.get("rule_gaps") or [],
            "required_gaps": cov.get("required_gaps") or [],
        },
        "provenance": {
            "hard": prov.get("hard") or [],
            "warn": prov.get("warn") or [],
        },
        "w08": w08_items(w),
    }
    summary = {
        "coverage_approved": len(sections["coverage"]["approved"]),
        # 2026-12-16 待批准不能重复计已批准项：优先用 coverage_parity 的 hard 列表，缺省时剔除已批准 id
        "coverage_pending": _pending(cov, approved),
        "provenance_hard": len(sections["provenance"]["hard"]),
        "provenance_warn": len(sections["provenance"]["warn"]),
        "w08_approved": len(sections["w08"]),
    }
    return {"generated_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "summary": summary, "sections": sections}


def _pending(cov, approved):
    hard = cov.get("hard")
    if isinstance(hard, list):
        return len(hard)
    app = {(x.get("kind"), x.get("tc")) for x in approved if isinstance(x, dict)}
    return sum(len([x for x in (cov.get(k) or []) if (k, x) not in app]) for k in PENDING_KEYS)


def fmt_item(x):
    """dict 项格式化成 kind/check + TC + 一句话，别把裸 dict 打进 md。"""
    if isinstance(x, dict):
        head = " ".join(str(x.get(f)) for f in ("kind", "check", "tc") if x.get(f))
        return "%s：%s" % (head, str(x.get("msg") or "")[:200]) if head else str(x)
    return str(x)


def render(data):
    s = data["summary"]
    lines = ["# 统一豁免/批准台账", "",
             "> 汇总 coverage/provenance/W08 的批准与待处理项；审批须有理由/负责人/日期。", "",
             "| 项 | 数量 |", "| --- | ---: |",
             "| 覆盖已批准 | %d |" % s["coverage_approved"],
             "| 覆盖待批准 | %d |" % s["coverage_pending"],
             "| 溯源硬性 | %d |" % s["provenance_hard"],
             "| 溯源提醒 | %d |" % s["provenance_warn"],
             "| W08 已批准 | %d |" % s["w08_approved"], ""]
    for name in ("coverage", "provenance", "w08"):
        lines += ["## %s" % name, ""]
        val = data["sections"][name]
        if isinstance(val, list):
            lines += ["、".join(fmt_item(x) for x in val) if val else "无", ""]
            continue
        for k, v in val.items():
            if v:
                lines.append("- **%s**：%s" % (k, "；".join(fmt_item(x) for x in v)[:500]))
        lines.append("")
    return "\n".join(lines)


def selftest():
    with tempfile.TemporaryDirectory() as td:
        c = os.path.join(td, "c.json")
        p = os.path.join(td, "p.json")
        w = os.path.join(td, "w.json")
        io.open(c, "w", encoding="utf-8", newline="\n").write(json.dumps({"approved": [{"kind": "missing", "tc": "TC-A-01"}], "missing": ["TC-A-02"]}, ensure_ascii=False))
        io.open(p, "w", encoding="utf-8", newline="\n").write(json.dumps({"hard": [], "warn": [{"id": "TC-A-03"}]}, ensure_ascii=False))
        # 2026-12-16 challenger_preflight 真实形状：没有 approved/w08 键，W08 项在 hard 里
        io.open(w, "w", encoding="utf-8", newline="\n").write(json.dumps(
            {"ok": False, "hard": [{"check": "w08_new", "tc": "TC-PKG-01", "msg": "新章标题带说明性尾标"}],
             "warn": [{"check": "chapter_count", "tc": "-", "msg": "不算 W08"}],
             "stats": {"w08_new": 1}, "quotes": 0}, ensure_ascii=False))
        data = build(c, p, w)
        assert data["summary"]["coverage_approved"] == 1, data
        assert data["summary"]["coverage_pending"] == 1, data
        assert data["summary"]["w08_approved"] == 1, data
        # 已批准项不能同时算待批准：coverage 带 hard 时以 hard 为准
        c2 = os.path.join(td, "c2.json")
        io.open(c2, "w", encoding="utf-8", newline="\n").write(json.dumps(
            {"approved": [{"kind": "missing", "tc": "TC-C-01"}], "missing": ["TC-C-01"], "hard": []}, ensure_ascii=False))
        assert build(c2)["summary"]["coverage_pending"] == 0, build(c2)
        # md 里不能出现裸 dict
        assert "{'kind'" not in render(data) and '"kind"' not in render(data), render(data)
        print("[SELFTEST] OK w08=%d" % data["summary"]["w08_approved"])
        return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--coverage")
    ap.add_argument("--provenance")
    ap.add_argument("--w08")
    ap.add_argument("--out")
    ap.add_argument("--out-json")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    data = build(a.coverage, a.provenance, a.w08)
    out = a.out or "_exemptions.md"
    io.open(out, "w", encoding="utf-8", newline="\n").write(render(data) + "\n")
    if a.out_json:
        io.open(a.out_json, "w", encoding="utf-8", newline="\n").write(json.dumps(data, ensure_ascii=False, indent=1) + "\n")
    print("[OK] %s（覆盖批准 %d／待批 %d；溯源硬性 %d）" % (
        out, data["summary"]["coverage_approved"], data["summary"]["coverage_pending"], data["summary"]["provenance_hard"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())

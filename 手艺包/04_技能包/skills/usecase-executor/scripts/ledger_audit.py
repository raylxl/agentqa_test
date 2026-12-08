# -*- coding: utf-8 -*-
"""收尾硬闸：BLOCKED 举证与账本审计（usecase-executor 2026-12-07 立）。

把 D2/D3/D5 与《测试执行结果判定标准_v1》§2.2/§2.3/§2.4/§5 变成机器拦截。
退出码：0 放行 / 1 审计不通过（禁出报告） / 2 入参错误。
"""
import argparse
import json
import os
import re
import sys
from collections import OrderedDict

FINAL_STATES = frozenset({"PASS", "FAIL", "NOT_EXECUTED", "BLOCKED", "SKIP"})
STATUS_MAP = {
    "PASS": "PASS", "pass": "PASS", "通过": "PASS",
    "FAIL": "FAIL", "fail": "FAIL", "失败": "FAIL", "不通过": "FAIL",
    "NOT_EXECUTED": "NOT_EXECUTED", "未执行": "NOT_EXECUTED",
    "BLOCKED": "BLOCKED", "blocked": "BLOCKED", "阻塞": "BLOCKED",
    "SKIP": "SKIP", "跳过": "SKIP", "manual_only": "SKIP",
}
INTERMEDIATE = frozenset({"PENDING", "OBSERVE", "待复核", "观察", "SUSPEND", "挂起"})

BLOCKED_TYPES = frozenset({"env", "tool", "data", "dependency", "环境", "工具", "数据", "依赖"})

# 出现这些理由即证明是「执行器判不了」，不是外部通道阻断 → 禁记 BLOCKED
BANNED_REASONS = [
    (r"元素未找到|定位不到|找不到(元素|控件|按钮)|locator.*(fail|not found)", "元素未找到"),
    (r"(没有|无|未查到|查不到)数据|rows\s*=\s*0|结果为空", "无数据"),
    (r"规则(未命中|匹配不上|无法匹配)|判定器|不匹配", "规则未命中"),
    (r"预期(字段)?为空|预期为空|无预期|未写预期", "预期为空"),
    (r"超时|timeout|等待不足|固定等待|未渲染", "超时/等待不足"),
    (r"脚本(异常|报错|失败)|代码(异常|报错)|error in script", "脚本异常"),
]

# 证据三元组字段别名（宽松兼容，缺失即 fail closed）
STEP_KEYS = ("steps", "step", "操作步骤", "actions")
EVIDENCE_KEYS = ("evidence", "evidence_path", "evidence_file", "blocker_evidence",
                 "log_path", "screenshot", "截图", "response", "response_file",
                 "assertReq", "actual", "实际")
EXPECT_KEYS = ("expected", "expect", "预期", "assertion")
DISPOSAL_KEYS = ("disposal", "处置", "处置建议", "action", "fix_suggestion")
TYPE_KEYS = ("blocked_type", "blocker_type", "阻断类型")


def read_jsonl(path):
    rows = []
    with open(path, "r", encoding="utf-8", errors="replace") as fh:
        for lineno, line in enumerate(fh, 1):
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            try:
                obj = json.loads(line)
            except json.JSONDecodeError as exc:
                raise ValueError("%s:%d JSON 解析失败：%s" % (path, lineno, exc))
            if not isinstance(obj, dict):
                raise ValueError("%s:%d 不是对象行" % (path, lineno))
            obj["_line"] = lineno
            rows.append(obj)
    return rows


def load_planned(path):
    """计划集支持：JSON 数组 / JSON 对象 planned_tc_ids / 每行一个 TC 的 txt。"""
    if not os.path.isfile(path):
        raise ValueError("计划集文件不存在：%s" % path)
    with open(path, "r", encoding="utf-8", errors="replace") as fh:
        text = fh.read().strip()
    if not text:
        raise ValueError("计划集文件为空：%s" % path)
    if path.lower().endswith(".json"):
        data = json.loads(text)
        if isinstance(data, list):
            ids = data
        elif isinstance(data, dict):
            plan = data.get("execution_plan", data)
            ids = plan.get("planned_tc_ids") or plan.get("dispatch") or plan.get("tc_ids") or []
        else:
            raise ValueError("计划集 JSON 格式不支持：%s" % path)
    else:
        ids = [ln.strip() for ln in text.splitlines()
               if ln.strip() and not ln.strip().startswith("#")]
    return [str(x).strip() for x in ids if str(x).strip()]


def pick(obj, keys):
    for key in keys:
        val = obj.get(key)
        if val not in (None, "", [], {}):
            return val
    return None


def tc_of(obj):
    return str(pick(obj, ("tc_id", "tc", "TC", "case_id", "id", "用例编号")) or "")


def status_of(obj):
    raw = str(pick(obj, ("status", "判定", "result", "final_status")) or "").strip()
    if raw in INTERMEDIATE:
        return None
    return STATUS_MAP.get(raw, raw if raw in FINAL_STATES else "UNKNOWN")


def evidence_text(obj):
    return " ".join(str(pick(obj, (k,)) or "") for k in EVIDENCE_KEYS)


def is_file_evidence(obj):
    """BLOCKED 必须落可追溯的证据文件，不接受纯文字自述。"""
    for key in EVIDENCE_KEYS:
        val = obj.get(key)
        if isinstance(val, (list, dict)):
            val = json.dumps(val, ensure_ascii=False)
        val = str(val or "").strip()
        if not val:
            continue
        candidates = [val]
        # 兼容 "路径:说明" / "路径|说明" / "[路径]" 等写法
        candidates += [part.strip(" []()（）") for part in re.split(r"[:：|]", val)]
        for cand in candidates:
            if os.path.isfile(cand):
                return True
            if os.path.isfile(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", cand)):
                return True
    return False


def banned_reason(reason):
    text = str(reason or "")
    for pattern, label in BANNED_REASONS:
        if re.search(pattern, text, re.I):
            return label
    return None


def main():
    ap = argparse.ArgumentParser(description="执行账本收尾硬闸：BLOCKED 举证与覆盖度审计")
    ap.add_argument("--ledger", required=True, help="本轮账本 JSONL（终态按同 TC 末次覆盖）")
    ap.add_argument("--planned", required=True, help="计划集：JSON 数组 / planned_tc_ids / 每行一个 TC 的 txt")
    ap.add_argument("--report", help="拟出报告 .md（存在性/禁忌词检查）")
    ap.add_argument("--report-glob", help="可选：报告 Glob，命中 >1 份即违反 D5（一版到底）")
    ap.add_argument("--min-coverage", type=float, default=80.0, help="PASS+FAIL 占计划集最低百分比，0=关闭")
    ap.add_argument("--max-blocked-pct", type=float, default=5.0, help="BLOCKED 占已终态条目最高百分比，负数=关闭")
    ap.add_argument("--sample", type=int, default=10, help="从 BLOCKED/NOT_EXECUTED 抽反证样本数")
    ap.add_argument("--sample-out", help="抽样清单输出 JSON（交给真实执行器反证）")
    ap.add_argument("--recheck", help="反证结果 JSONL：tc + status(PASS/FAIL) 或 executable:true")
    args = ap.parse_args()

    try:
        planned = load_planned(args.planned)
        rows = read_jsonl(args.ledger)
    except (ValueError, OSError, json.JSONDecodeError) as exc:
        print("[AUDIT-ERR] %s" % exc, file=sys.stderr)
        return 2

    # 终态归集：同 TC 末次覆盖（复测行覆盖首败行）
    final = OrderedDict()
    for row in rows:
        tc = tc_of(row)
        status = status_of(row)
        if not tc or status is None:
            continue
        final[tc] = (status, row)

    issues = []
    warnings = []

    # ① 计划集 / dispatch 对账
    planned_set, final_set = set(planned), set(final)
    missing = sorted(planned_set - final_set)
    extra = sorted(final_set - planned_set)
    if missing:
        issues.append("①计划集未 dispatch/未落终态 %d 条：%s" % (len(missing), ", ".join(missing[:15])))
    if extra:
        issues.append("①账本含计划外 TC %d 条：%s" % (len(extra), ", ".join(extra[:15])))

    # ②③④ BLOCKED 四条件 / 证据三元组 / 禁词降级
    counts = {s: 0 for s in FINAL_STATES}
    blocked_rows = []
    ne_rows = []
    for tc, (status, row) in final.items():
        counts[status] = counts.get(status, 0) + 1
        reason = pick(row, ("reason", "原因", "blocker", "block_reason", "note", "备注"))
        if status == "BLOCKED":
            blocked_rows.append(tc)
            btype = str(pick(row, TYPE_KEYS) or "").strip()
            if btype not in BLOCKED_TYPES:
                issues.append("②%s BLOCKED 缺合法 blocked_type（%s）：%s" %
                              (tc, btype or "空", str(reason or "")[:80]))
            bad = banned_reason(reason)
            if bad:
                issues.append("④%s BLOCKED 理由命中禁词[%s]→应落 NOT_EXECUTED/用例质量问题：%s" %
                              (tc, bad, str(reason)[:80]))
            if not str(pick(row, DISPOSAL_KEYS) or "").strip():
                issues.append("②%s BLOCKED 缺处置建议 disposal" % tc)
            if not is_file_evidence(row):
                issues.append("②%s BLOCKED 无可追溯阻断证据文件" % tc)
        elif status == "NOT_EXECUTED":
            ne_rows.append(tc)
            if not str(reason or "").strip():
                issues.append("③%s NOT_EXECUTED 缺未到验证点原因" % tc)
        if status in ("PASS", "FAIL"):
            for label, keys in (("步骤", STEP_KEYS), ("证据", EVIDENCE_KEYS), ("预期", EXPECT_KEYS)):
                if not pick(row, keys):
                    issues.append("③%s %s 缺证据三元组[%s]" % (tc, status, label))
            if status == "FAIL" and not evidence_text(row):
                issues.append("③%s FAIL 缺预期 vs 实际记录" % tc)

    # ⑤ 覆盖率与 BLOCKED 占比
    terminal = max(1, sum(counts[s] for s in ("PASS", "FAIL", "BLOCKED", "NOT_EXECUTED")))
    executed = counts["PASS"] + counts["FAIL"]
    coverage = 100.0 * executed / max(1, len(planned))
    blocked_pct = 100.0 * counts["BLOCKED"] / terminal
    if args.min_coverage > 0 and coverage < args.min_coverage:
        issues.append("⑤覆盖率 %.1f%% < 阈值 %.1f%%（PASS+FAIL %d / 计划 %d）" %
                      (coverage, args.min_coverage, executed, len(planned)))
    if args.max_blocked_pct >= 0 and blocked_pct > args.max_blocked_pct:
        issues.append("⑤BLOCKED 占比 %.1f%% > 阈值 %.1f%%（%d/%d）" %
                      (blocked_pct, args.max_blocked_pct, counts["BLOCKED"], terminal))

    # ⑥ 抽样反证
    sample_pool = blocked_rows + ne_rows
    sample = sample_pool[:max(0, args.sample)]
    if args.sample_out and sample:
        out_dir = os.path.dirname(os.path.abspath(args.sample_out))
        if out_dir and not os.path.isdir(out_dir):
            os.makedirs(out_dir, exist_ok=True)
        with open(args.sample_out, "w", encoding="utf-8") as fh:
            json.dump({"pool": len(sample_pool), "sample": sample,
                       "hint": "用真实 CDP/接口重放逐条执行；结果写 JSONL 后传 --recheck"},
                      fh, ensure_ascii=False, indent=2)
    if args.recheck:
        for row in read_jsonl(args.recheck):
            tc = tc_of(row)
            judged = status_of(row)
            executable = str(pick(row, ("executable", "可判", "can_execute")) or "").lower() in ("true", "1", "yes", "是")
            if tc in sample and (executable or judged in ("PASS", "FAIL")):
                issues.append("⑥反证 %s 实际可判（%s）→ BLOCKED/NOT_EXECUTED 整批打回重跑" %
                              (tc, judged or "executable=true"))

    # 报告检查
    if args.report:
        if not os.path.isfile(args.report):
            issues.append("⑦报告不存在：%s" % args.report)
        else:
            with open(args.report, "r", encoding="utf-8", errors="replace") as fh:
                text = fh.read()
            if not text.strip():
                issues.append("⑦报告为空：%s" % args.report)
            if "抽测" in text:
                issues.append("⑦报告含禁忌词「抽测」（§20.4）")
            if "覆盖率" not in text and "覆盖度" not in text:
                issues.append("⑦报告缺覆盖率声明")
    if args.report_glob:
        import glob
        found = glob.glob(args.report_glob)
        if len(found) > 1:
            issues.append("⑦同一用例版本命中 %d 份报告，违反 D5 一份报告：%s" %
                          (len(found), ", ".join(os.path.basename(x) for x in found[:6])))

    print("=" * 64)
    print("BLOCKED 举证与账本审计")
    print("=" * 64)
    print("计划集 %d 条；账本终态 %d 条" % (len(planned), len(final)))
    print("PASS=%d FAIL=%d NOT_EXECUTED=%d BLOCKED=%d SKIP=%d" %
          (counts["PASS"], counts["FAIL"], counts["NOT_EXECUTED"], counts["BLOCKED"], counts["SKIP"]))
    print("覆盖率(PASS+FAIL/计划)=%.1f%%  BLOCKED占比=%.1f%%  反证样本=%d" % (coverage, blocked_pct, len(sample)))
    if warnings:
        print("\n[WARN]")
        for w in warnings:
            print(" - " + w)
    if issues:
        print("\n[FAIL] 审计不通过 %d 项（禁出报告/禁收尾）：" % len(issues))
        for issue in issues:
            print(" - " + issue)
        return 1
    print("\n[PASS] 六检全绿，允许进入报告生成与收尾。")
    return 0


if __name__ == "__main__":
    sys.exit(main())

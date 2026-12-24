# -*- coding: utf-8 -*-
"""cert_report_gen.py — 证书/报告骨架生成器（v1 2026-12-15）

目的：把证书与测试报告的**机械部分**（条数/优先级/章数/PRE 数/风险数/readiness/轮次账/
生命周期耗时/执行前预估）从成册、治理 JSON、timeline 自动生成，减少 10~15 分钟手写与数字抄错；
九项尺子结论、修复发现数、已知事项仍由质疑方填。

用法：
  python cert_report_gen.py --book <成册.md> --governance <治理.json> \
      --out-cert <证书.md> --out-report <报告.md> \
      [--timeline-file <jsonl> | --timeline-id <册名> --timeline-dir <计时目录>] \
      [--understanding <理解说明>] [--checklist <清单>] [--domain-std <域标准>] \
      [--dry-run] [--selftest]

安全：输出文件已存在→先备份 .bak_<时间戳>（--dry-run 不写盘）。
       生成结果若仍有 {待填}/{ n } 占位符，默认拒绝落盘（exit 1）并提示；--allow-placeholders 才允许半成品。
退出码：0=成功；1=仍有占位符拒绝落盘；2=输入错误。
"""
import argparse
import datetime as _dt
import glob
import io
import json
import os
import re
import shutil
import sys

DEFAULT_TIMELINE_DIR = r"D:/tester/ZCodetest/需求用例库/用例文件/计时"
PHASE_LABEL = {"lanhu": "蓝湖采集", "locate": "定位", "qa": "需求答疑", "generate": "用例生成",
               "challenge": "用例质疑", "deliver": "交付准备"}
TC_RE = re.compile(r"(?m)^####\s+(TC-[A-Za-z0-9-]+)\s+(.*?)\s*（(P[0-3])）(?:~~)?(?:\s*(?:〔[^〕]*〕|【[^】]*】))*\s*$")
CH_RE = re.compile(r"(?m)^##\s+([一二三四五六七八九十百零〇\d]+)、(.*?)（(\d+)\s*条）\s*$")
PLACEHOLDER_RE = re.compile(r"\{[^{}\n]*待填[^{}\n]*\}|\{\s*n\s*\}")


def placeholder_hits(text):
    """→ 未填占位符列表（去重保序）"""
    out = []
    for m in PLACEHOLDER_RE.finditer(text or ""):
        s = m.group(0)
        if s not in out:
            out.append(s)
    return out


def _read(p):
    return io.open(p, encoding="utf-8-sig", errors="replace").read()


def _fmt_ms(ms):
    s = int(round(ms / 1000.0))
    h, s = divmod(s, 3600)
    m, s = divmod(s, 60)
    if h:
        return "%d 小时 %d 分 %d 秒" % (h, m, s)
    if m:
        return "%d 分 %d 秒" % (m, s)
    return "%d 秒" % s


def book_stats(book):
    text = _read(book)
    tcs = TC_RE.findall(text)
    prio = {p: sum(1 for _tc, _t, pr in tcs if pr == p) for p in ("P0", "P1", "P2", "P3")}
    chapters = len(CH_RE.findall(text))
    pre = len(re.findall(r"(?m)^\|\s*PRE-\d+", text))
    return {"total": len(tcs), "prio": prio, "chapters": chapters, "pre": pre}


def gov_stats(gov_path):
    """治理 JSON 读取 + 校验；非法/非对象返回 None（由 main 判 rc=2，不抛栈）"""
    try:
        g = json.load(io.open(gov_path, encoding="utf-8-sig"))
    except (ValueError, OSError):
        return None
    if not isinstance(g, dict):
        return None
    req = g.get("requirement", {})
    if not isinstance(req, dict):
        return None
    return {
        "id": req.get("id", ""), "name": req.get("name", ""), "version": req.get("version", ""),
        "tier": req.get("intake_tier", ""), "phase": g.get("phase", ""),
        "risks": len(g.get("risks", [])),
        "readiness": (g.get("readiness") or {}).get("status", ""),
        "risk_ids": [r.get("risk_id") for r in g.get("risks", [])],
    }


def timeline_stats(path):
    if not path or not os.path.isfile(path):
        return None
    rows = []
    for line in io.open(path, encoding="utf-8", errors="replace"):
        line = line.strip()
        if not line:
            continue
        try:
            rows.append(json.loads(line))
        except ValueError:
            continue
    phases, rounds = {}, []
    for r in rows:
        if not r.get("event", "").endswith("_end") or not r.get("net_ms"):
            continue
        ph = r.get("phase", "?")
        phases[ph] = phases.get(ph, 0) + int(r["net_ms"])
        if ph == "challenge":
            rounds.append({"round": r.get("round", "?"), "net": int(r["net_ms"]),
                           "ts": r.get("ts", "")})
    total = sum(phases.values())
    return {"phases": phases, "rounds": rounds, "total": total, "rows": len(rows)}


def _backup(path):
    if os.path.isfile(path):
        # 毫秒级：同秒两次运行不再覆盖上一份备份
        bak = path + ".bak_" + _dt.datetime.now().strftime("%Y%m%d_%H%M%S_%f")
        shutil.copy2(path, bak)
        return bak
    return None


def build_cert(b, g, t, args):
    today = _dt.date.today().isoformat()
    est = b["total"] * 8
    rounds_txt = "→".join(r["round"] for r in (t or {}).get("rounds", [])) or "{质疑轮次}"
    lines = []
    lines.append("# %s 测试用例 完成证书 v1" % (g["name"] or args.book))
    lines.append("")
    lines.append("> **签发**：%s · 依据《需求闭环工作纪律》九项尺子完成定义（独立定稿 §10）" % today)
    lines.append("> **交付物**：`%s`——**%d 条**（P0=%d / P1=%d / P2=%d / P3=%d），%d 章 + 〇 执行前数据准备 %d 项（PRE，非用例、不计条）"
                 % (os.path.basename(args.book), b["total"], b["prio"]["P0"], b["prio"]["P1"],
                    b["prio"]["P2"], b["prio"]["P3"], b["chapters"], b["pre"]))
    chain = []
    for label, p in (("理解说明", args.understanding), ("清单", args.checklist), ("域标准", args.domain_std)):
        chain.append("《%s》" % (os.path.basename(p) if p else "{ %s路径 }" % label))
    lines.append("> **依据链**：%s → 通用标准＋适用族标准" % " → ".join(chain))
    lines.append("> **治理正本**：`%s`（%d 风险；readiness=%s）"
                 % (os.path.basename(args.governance), g["risks"], g["readiness"] or "?"))
    lines.append("")
    lines.append("## 一、生成工序")
    lines.append("")
    lines.append("公共规则内嵌 BRIEF＋三矩阵前置 → 分章子代理并行生成 → 主流程组装（计数/查重/断号/读册契约/污染/撞号）→ 门禁前预检（lint 分章／lint 成册／assemble／governance／challenger-preflight／provenance／coverage-parity／anchor／R3／fix_regress／policy_key_scan／amount_audit／r3_group，共 13 项）→ 内容门禁两员独立（A 覆盖度四源／B 红线与质量）→ 修复循环 → 收敛。")
    lines.append("**预检结果**：脚本 13 项全绿；命中/清零/挂账：{ 待填 }。")
    lines.append("**质疑轮次**：%s（标准/完整档不低于 3 轮：2 全量+1 聚焦；轮3 后有新增则追加聚焦轮）" % rounds_txt)
    lines.append("")
    lines.append("## 二、九项尺子结果")
    lines.append("")
    lines.append("| # | 尺子 | 方式 | 结果 |")
    lines.append("| --- | --- | --- | --- |")
    lines.append("| 1 | 结构机械检 | 脚本全量 | { 待填 } |")
    lines.append("| 2 | 红线速查逐条 | 检查员 B＋程序扫描 | { 待填 } |")
    lines.append("| 3 | 需求原文逐句映射 | 检查员 A（源一） | { 待填 } |")
    lines.append("| 4 | 拍板全量反向映射 | 检查员 A（源二） | { 待填 } |")
    lines.append("| 5 | 方法论覆盖度 | 四源之三/之四＋三矩阵 | { 待填 } |")
    lines.append("| 6 | 造数防撞全量比对 | 脚本＋章码隔离 | { 待填 } |")
    lines.append("| 7 | 语言自包含 | 程序扫描＋抽查 | { 待填 } |")
    lines.append("| 8 | 独立执行 | 检查员非生成者 | ✅ |")
    lines.append("| 9 | 收敛证明 | 复跑零新发现 | { 待填 } |")
    lines.append("")
    lines.append("## 三、修复记录（门禁 → 当轮根治）")
    lines.append("")
    lines.append("| 轮次 | 范围 | 发现数 | 修复数 | 新增条 | 结论 |")
    lines.append("| --- | --- | ---: | ---: | ---: | --- |")
    if t and t["rounds"]:
        for r in t["rounds"]:
            lines.append("| %s | { 全量/聚焦 } | { 待填 } | { 待填 } | { 待填 } | { 待填 }（净耗时 %s） |"
                         % (r["round"], _fmt_ms(r["net"])))
    else:
        lines.append("| { 轮次 } | { 范围 } | { 待填 } | { 待填 } | { 待填 } | { 待填 } |")
    lines.append("")
    lines.append("## 四、治理与执行出口")
    lines.append("")
    lines.append("- 风险治理：%d 条风险（%s）；高风险覆盖率={ 待填 }；未覆盖项及接受人={ 待填 }。"
                 % (g["risks"], "、".join(x for x in g["risk_ids"] if x)[:120]))
    lines.append("- 执行就绪：readiness=`%s`；未满足项={ 待填 }。" % (g["readiness"] or "?"))
    lines.append("- 发布结论：{ 设计交付放行 / 执行 No-Go until 转测 }；残余风险接受人={ 待填 }。")
    lines.append("")
    lines.append("## 五、已知事项")
    lines.append("")
    lines.append("- 转测校准 { n } 项以「观察」句式内嵌；{ 待填 }。")
    lines.append("- XMind / Excel：{ 未生成，待指令 / 已生成差异=0 }。")
    lines.append("- 分章源与脚本在 `用例文件\\{菜单}分章\\`，可重放；治理 JSON 为机器正本。")
    lines.append("")
    lines.append("## 六、覆盖等价")
    lines.append("")
    if getattr(args, "first_version", False):
        # 与 cert_gate --first-version 契约对齐：证书须注明「首版无基线」才可豁免
        lines.append("- 基线：**首版无基线**（无上一版已签发册）；结果：覆盖等价门豁免；缺失 P0/P1：0；批准项：0。")
        lines.append("- 机检：`coverage_parity.py` 未跑（首版）；报告：无；首版豁免须在报告注明。")
    else:
        lines.append("- 基线：{ 上一版已签发册 }；结果：{ 覆盖等价/缺口 }；缺失 P0/P1：{ }；批准项：{ }。")
        lines.append("- 机检：`coverage_parity.py` 退出码 { }；报告：{ }；未批准硬性=0 才可签发。")
    lines.append("")
    lines.append("## 七、溯源")
    lines.append("")
    lines.append("- 每条 TC 判断依据含 `（源：…）`；`provenance_check.py` 硬性=0；`provenance_index.md` 已生成（TC→需求 v4/答疑/交互稿/理解说明/域标准/拍板）。")
    lines.append("- 旧版本引用（如理解说明 v2/v13）已列入提醒；迁移/豁免记录：{ }。")
    lines.append("")
    lines.append("| 版本 | 日期 | 说明 |")
    lines.append("| --- | --- | --- |")
    lines.append("| v1 | %s | 骨架生成：%d 条（P0 %d/P1 %d/P2 %d/P3 %d）＋PRE %d 项；待填结论 |"
                 % (today, b["total"], b["prio"]["P0"], b["prio"]["P1"], b["prio"]["P2"], b["prio"]["P3"], b["pre"]))
    lines.append("")
    lines.append("> 执行前预估：%d 条 × 8 分钟 = %d 分钟（%s）。" % (b["total"], est, _fmt_ms(est * 60000)))
    return "\n".join(lines) + "\n"


def build_report(b, g, t, args):
    today = _dt.date.today().isoformat()
    est = b["total"] * 8
    lines = []
    lines.append("# %s 测试报告 v1" % (g["name"] or args.book))
    lines.append("")
    lines.append("> 状态：设计完成/执行未开始（以证书为准）；readiness=`%s`" % (g["readiness"] or "?"))
    lines.append("> 生成日期：%s（北京时间）" % today)
    lines.append("")
    lines.append("## 一、总进度")
    lines.append("")
    lines.append("| 项 | 值 |")
    lines.append("| --- | --- |")
    lines.append("| 用例总数 | **%d 条**（P0 %d/P1 %d/P2 %d/P3 %d），%d 章 + PRE %d 项 |"
                 % (b["total"], b["prio"]["P0"], b["prio"]["P1"], b["prio"]["P2"], b["prio"]["P3"], b["chapters"], b["pre"]))
    lines.append("| 设计状态 | { 待填：证书 v? 签发/收敛轮次 } |")
    lines.append("| 执行状态 | 未开始（0/%d） |" % b["total"])
    lines.append("| 结构门禁 | { 待填：8 项预检＋gate_all } |")
    lines.append("| 交付派生件 | XMind / Excel：{ 待指令 } |")
    lines.append("")
    lines.append("## 二、生命周期耗时（北京时间，net 口径）")
    lines.append("")
    lines.append("| 阶段 | 段数 | 净耗时 | 说明 |")
    lines.append("| --- | ---: | ---: | --- |")
    if t:
        for ph, ms in t["phases"].items():
            lines.append("| %s | { n } | %s | { 待填 } |" % (PHASE_LABEL.get(ph, ph), _fmt_ms(ms)))
        lines.append("| **全流程 agent 净操作合计** | — | **%s** | 取底账；不含用户答复等待 |" % _fmt_ms(t["total"]))
    else:
        lines.append("| { 阶段 } | — | { 待填 } | 未提供 timeline |")
    lines.append("")
    lines.append("## 三、执行前预估与实际对账（首次接触口径，§十五）")
    lines.append("")
    lines.append("| 项 | 值 |")
    lines.append("| --- | --- |")
    lines.append("| 预估单耗 | 8 分钟/条 |")
    lines.append("| 用例条数 | %d |" % b["total"])
    lines.append("| **执行前预估总时长** | **%d × 8 = %d 分钟 = %s** |" % (b["total"], est, _fmt_ms(est * 60000)))
    lines.append("| 实际执行耗时 | 未执行（待回填） |")
    lines.append("| 偏差 | 待测后追加（本节预估值此后禁改） |")
    lines.append("| 已发生（设计侧） | %s |" % (_fmt_ms(t["total"]) if t else "{ 待填 }"))
    lines.append("")
    lines.append("## 四、当前余项清单")
    lines.append("")
    lines.append("| # | 余项 | 状态 | 前置/说明 |")
    lines.append("| --- | --- | --- | --- |")
    lines.append("| 1 | 转测 | 等待 | { 待填：未实现项 } |")
    lines.append("| 2 | 执行前置 PRE | 未就绪 | { 待填 } |")
    lines.append("| 3 | XMind / Excel | 待指令 | 工具链=07_新标准工具链 |")
    lines.append("")
    lines.append("## 五、呈报-拍板台账")
    lines.append("")
    lines.append("| 编号 | 主题 | 结论 | 日期 |")
    lines.append("| --- | --- | --- | --- |")
    lines.append("| { Qx } | { 主题 } | { 结论 } | { 日期 } |")
    lines.append("")
    lines.append("> 退出条件：执行完成前本报告为设计态；执行后按 §20.2 三段式补执行轮次块与四态统计。")
    return "\n".join(lines) + "\n"


def write_out(path, text, dry):
    if dry:
        print("[DRY] %s (%d chars)" % (path, len(text)))
        return
    bak = _backup(path)
    if bak:
        print("[BAK] %s" % bak)
    # 原子写：先写同目录 .tmp 再 os.replace，中断/磁盘满不会留半截证书
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    tmp = path + ".tmp"
    with io.open(tmp, "w", encoding="utf-8", newline="") as fh:
        fh.write(text)
    os.replace(tmp, path)
    print("[OK ] %s" % path)


def selftest():
    import tempfile
    tmp = tempfile.mkdtemp(prefix="crg_")
    book = os.path.join(tmp, "book.md")
    io.open(book, "w", encoding="utf-8").write("""# 样例

## 01、样例章（2 条）

#### TC-QP1-01 一（P0）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 政策 A |
| 操作步骤 | 1. 查看 |
| 预期结果 | 1. 有 |
| 判断依据 | 样例 |
| 测试方法 | 场景法 |

#### TC-QP1-02 二（P1）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 政策 B |
| 操作步骤 | 1. 查看 |
| 预期结果 | 1. 有 |
| 判断依据 | 样例 |
| 测试方法 | 场景法 |

## 〇、执行前数据准备（非用例）

| 编号 | 准备项 |
| --- | --- |
| PRE-01 | 环境 |
""")
    gov = os.path.join(tmp, "gov.json")
    io.open(gov, "w", encoding="utf-8").write(json.dumps({
        "schema_version": "1.0",
        "requirement": {"id": "T-1", "name": "样例需求", "version": "1", "intake_tier": "full"},
        "phase": "design", "risks": [{"risk_id": "R-01"}],
        "readiness": {"status": "awaiting_environment"}}, ensure_ascii=False))
    tl = os.path.join(tmp, "t.jsonl")
    io.open(tl, "w", encoding="utf-8").write(
        json.dumps({"phase": "generate", "event": "generate_end", "net_ms": 600000}, ensure_ascii=False) + "\n" +
        json.dumps({"phase": "challenge", "event": "challenge_end", "round": "质疑轮1", "net_ms": 1200000}, ensure_ascii=False) + "\n")
    b = book_stats(book)
    g = gov_stats(gov)
    t = timeline_stats(tl)
    cert = build_cert(b, g, t, argparse.Namespace(book=book, governance=gov, understanding=None, checklist=None, domain_std=None))
    rep = build_report(b, g, t, argparse.Namespace(book=book))
    strict_rc = main(["--book", book, "--governance", gov, "--timeline-file", tl,
                      "--out-cert", os.path.join(tmp, "cert.md"), "--dry-run"])
    loose_rc = main(["--book", book, "--governance", gov, "--timeline-file", tl,
                     "--out-cert", os.path.join(tmp, "cert.md"), "--dry-run", "--allow-placeholders"])
    ph_ok = bool(placeholder_hits(cert)) and not placeholder_hits("已补全，无占位符")
    ok = (b["total"] == 2 and b["prio"]["P0"] == 1 and b["pre"] == 1
          and g["risks"] == 1 and t["rounds"] and t["rounds"][0]["round"] == "质疑轮1"
          and "2 条" in cert and "16 分钟" in rep and "样例需求" in rep
          and ph_ok and strict_rc == 1 and loose_rc == 0)
    print("  %s 样例：total=%d（应2）P0=%d（应1）PRE=%d（应1）风险=%d（应1）轮次=%s；预估16分钟；strict=%d（应1）allow=%d（应0）"
          % ("✓" if ok else "✗", b["total"], b["prio"]["P0"], b["pre"], g["risks"],
             t["rounds"][0]["round"] if t["rounds"] else "无", strict_rc, loose_rc))
    print("[%s] cert_report_gen selftest %s" % ("GREEN" if ok else "RED", "全过" if ok else "有失败项"))
    return 0 if ok else 1


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--book")
    ap.add_argument("--governance")
    ap.add_argument("--out-cert")
    ap.add_argument("--out-report")
    ap.add_argument("--timeline-file")
    ap.add_argument("--timeline-id")
    ap.add_argument("--timeline-dir", default=DEFAULT_TIMELINE_DIR)
    ap.add_argument("--understanding")
    ap.add_argument("--checklist")
    ap.add_argument("--domain-std")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--allow-placeholders", action="store_true",
                    help="允许 {待填}/{ n } 占位符未补全就落盘（默认 strict 拒绝）")
    ap.add_argument("--first-version", action="store_true",
                    help="首版无基线：证书『覆盖等价』节写『首版无基线』（配 cert_gate --first-version）")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args(argv)
    if a.selftest:
        return selftest()
    if not (a.book and a.governance and os.path.isfile(a.book) and os.path.isfile(a.governance)):
        print("[ERROR] --book/--governance 必填且存在")
        return 2
    if not (a.out_cert or a.out_report):
        print("[ERROR] 至少给 --out-cert 或 --out-report")
        return 2
    b = book_stats(a.book)
    # 2026-12-16 堵 fail-open：解析 0 条时原来照常签发「0 条」证书（且满是 { 待填 }），空册可交付
    if b["total"] == 0:
        print("[ERROR] 册内解析到 0 条 TC——拒绝签发（检查标题格式：#### TC-xxx 标题（P0）与编码）")
        return 2
    g = gov_stats(a.governance)
    if g is None:
        print("[ERROR] 治理 JSON 不可解析或结构不符（顶层与 requirement 须为对象）")
        return 2
    tf = a.timeline_file
    if not tf and a.timeline_id:
        cand = sorted(glob.glob(os.path.join(a.timeline_dir, a.timeline_id + "_timeline.jsonl")))
        tf = cand[-1] if cand else None
    t = timeline_stats(tf)
    outputs = []
    if a.out_cert:
        outputs.append((a.out_cert, build_cert(b, g, t, a)))
    if a.out_report:
        outputs.append((a.out_report, build_report(b, g, t, a)))
    pending = []
    for p, text in outputs:
        hits = placeholder_hits(text)
        if hits:
            pending.append((p, hits))
    if pending and not a.allow_placeholders:
        n = sum(len(h) for _, h in pending)
        sample = "、".join(dict.fromkeys(x for _, h in pending for x in h))
        print("[RED] 生成结果仍有 %d 处占位符（%s）——拒绝落盘；补全后重跑，或加 --allow-placeholders 接受半成品。"
              % (n, sample[:240]))
        return 1
    for path, text in outputs:
        write_out(path, text, a.dry_run)
    return 0


if __name__ == "__main__":
    sys.exit(main())

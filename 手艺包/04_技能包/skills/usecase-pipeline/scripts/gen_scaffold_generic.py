# -*- coding: utf-8 -*-
"""gen_scaffold_generic.py — 通用需求生成骨架一键器（v1 2026-12-14）

与 interface 专用的 gen_scaffold.py 分开：本脚本不假设接口传参域，按配置生成
_BRIEF.md / _导语.md / _PRE.md / _修改记录.md / <book_stem>_测试用例_v1_治理.json 五件骨架。
只出骨架，内容由后续工序填；写盘前自动备份同名文件（.bak_<时间戳>）。

用法：
  python gen_scaffold_generic.py --config <scaffold.json> --outdir <分章目录> [--dry-run] [--json]
  python gen_scaffold_generic.py --selftest

config 最小字段见 assets/gen_scaffold_generic.example.json。
"""
import argparse, glob, io, json, os, re, shutil, sys, tempfile
from datetime import datetime

def load(p):
    return json.load(io.open(p, encoding="utf-8"))

def backup(path, dry):
    if dry or not os.path.exists(path):
        return None
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    bak = "%s.bak_%s" % (path, ts)
    shutil.copy2(path, bak)
    return bak

def write(path, text, dry, log):
    if dry:
        log.append("[DRY] %s (%d chars)" % (path, len(text)))
        return
    bak = backup(path, dry)
    if bak:
        log.append("[BAK] %s" % bak)
    io.open(path, "w", encoding="utf-8", newline="\n").write(text)
    log.append("[OK ] %s" % path)

def build(c):
    g = lambda k, d="": c.get(k, d)
    name, menu, batch = g("name"), g("menu"), g("batch")
    chapters = g("chapters") or []
    risks = g("risks") or []
    ch_rows = "\n".join("| %s | %s | %s | %s | %s |" % (
        x.get("no", ""), x.get("name", ""), x.get("prefix", ""), x.get("target", ""), x.get("coverage", ""))
        for x in chapters)
    risk_rows = "\n".join("| %s | %s | %s | %s | %s |" % (
        r.get("id", ""), r.get("desc", ""), r.get("level", ""), r.get("min", ""), r.get("chapter", ""))
        for r in risks)
    p0 = sum(1 for r in risks if r.get("min") == "P0")
    p1 = sum(1 for r in risks if r.get("min") == "P1")
    p2 = sum(1 for r in risks if r.get("min") == "P2")
    p3 = sum(1 for r in risks if r.get("min") == "P3")

    brief = """# BRIEF — {name}

> **策略卡（首行）**：入口档位＝{tier}；关键风险＝{key_risks}；P0/P1/P2/P3 预估≈{p0}/{p1}/{p2}/{p3}；全谱系＝功能/UI/安全/兼容/可靠性/可观测性 test，性能/可访问性 not_test（原文未提，触发条件另登记）；执行集＝全量；入口＝{name} 转测＋{tenant} 账号＋执行前置；出口＝结构门禁＋治理硬门＋独立质疑证书。
> **角色自检（L0）**：按《测试角色定位标准_v1》六层姿态；全谱系结论见上。

## 一、范围与依据

| 项 | 值 |
| --- | --- |
| 需求 | {name} |
| 需求原文 | `{req_doc}` |
| 理解说明（唯一口径源） | `{understanding}` |
| 清单（拍板） | `{checklist}`（{verdict_range}） |
| 域标准 | `{domain_std}` |
| 本轮范围 | {scope} |

## 二、口径卡（子代理必读；完整口径见理解说明，冲突以原文为准）

<!-- 待填：本章/本域口径 3~5KB；命中域标准先引表，表外才深挖 -->

## 三、三矩阵（逐格指定归属章）

### 表一 · 口径两两交叉
| 拍板 A | 拍板 B | 交叉场景 | 归属章 |
| --- | --- | --- | --- |
<!-- 待填 -->

### 表二 · 操作时序对
| 先 → 后 | 断言要点 | 归属章 |
| --- | --- | --- |
<!-- 待填 -->

### 表三 · 越权/旁路清单
| 越权路径 | 断言 | 归属章 |
| --- | --- | --- |
<!-- 待填；不测项留痕理由 -->

## 四、章节规划与指派对账

| 章 | 章名 | 前缀 | 目标条数 | 覆盖要求 |
| --- | --- | --- | --- | --- |
{ch_rows}

## 五、风险—覆盖深度矩阵（治理 JSON 同源）

| risk_id | 风险描述 | 等级 | minimum_priority | 归属章 |
| --- | --- | --- | --- | --- |
{risk_rows}

## 六、造数与数据

- 样本池：{samples}
- 业务日期窗：{date_window}
- 造数隔离：{cust_prefix}{{章码}}；不造无关客户/订单；资金类逐笔登记

## 七、执行集与出口

| 项 | 值 |
| --- | --- |
| 执行集 | 全量 |
| 入口条件 | {name} 转测（当前 readiness=awaiting_environment） |
| 设计出口 | BRIEF＋治理 JSON＋assemble 门禁＋lint 全绿＋独立质疑证书 |
| 执行出口 | P0 全绿；P1 无阻塞失败；证据链可回溯 |
""".format(name=name, tier=g("tier", "标准"), key_risks=g("key_risks", "待填"),
           p0=p0, p1=p1, p2=p2, p3=p3, tenant=g("tenant", "示例租户"),
           req_doc=g("req_doc"), understanding=g("understanding"), checklist=g("checklist"),
           verdict_range=g("verdict_range", "全部闭环"), domain_std=g("domain_std", "未建（以理解说明为域事实源）"),
           scope=g("scope", "待填"), ch_rows=ch_rows or "| 01 | 待填 | XX1 | 待定 | 待填 |",
           risk_rows=risk_rows or "| R-01 | 待填 | high | P0 | 01 |",
           samples=g("samples", "待填"), date_window=g("date_window", "执行当日"),
           cust_prefix=g("cust_prefix", "TEST"))

    intro = """## 导语与口径说明

> **本册范围**：{name}（{scope}）。
> **口径来源**：《{understanding}》＋《{checklist}》（{verdict_range}）；判断依据格内按清单编号引用，正文不写编号。
> **执行前提**：{name} 转测后方可执行；未转测时全册记 BLOCKED。
> **判定主通道**：界面断言＋后台只读核对＋（如有）报文/日志取证；金额/方向类以账单与结算记录为准。
> **造数隔离**：{cust_prefix}{{章码}}；优先现网主数据；业务日期窗 {date_window}。
> **优先级**：P0＝关键阻断/资损/核心流程；P1＝高风险重要；P2＝一般/观察；P3＝低风险观察。
> **治理**：策略卡与风险矩阵见 `_BRIEF.md`；机器正本＝同名治理 JSON。
""".format(name=name, scope=g("scope", "待填"), understanding=g("understanding"),
           checklist=g("checklist"), verdict_range=g("verdict_range", "全部闭环"),
           cust_prefix=g("cust_prefix", "TEST"), date_window=g("date_window", "执行当日"))

    pre = """## 〇、执行前数据准备（非用例）

| 编号 | 准备项 |
| --- | --- |
| PRE-01 | 租户＝{tenant}；菜单路径＝{menu_path}；确认页面/字段与理解说明一致 |
| PRE-02 | 账号＝{account}；相关机构/菜单可见性确认 |
| PRE-03 | 样本池：{samples}（名称逐字，禁改写；执行前重拉） |
| PRE-04 | 环境状态样本（已维护/未维护、已配置/未配置等两态；缺一态记 BLOCKED） |
| PRE-05 | 配置期望值（费率/字典等；执行前登记，不写死） |
| PRE-06 | 金额/字典维护入口与权限（改后恢复原值） |
| PRE-07 | 支付/外部通道可用性；成功样本逐笔登记 |
| PRE-08 | 只读核对通道（库表/日志/接口；账密不贴对话） |
| PRE-09 | 列表/导出入口名称与位置（执行前逐字登记） |
| PRE-10 | 存量历史记录样本（兼容用；不改历史数据） |
| PRE-11 | 清场约定：真实业务产物禁删禁改；逐笔登记 |
| PRE-12 | 未转测时全册 BLOCKED；转测后按章序执行 |

## 基础数据说明

> 非用例、不计条、不参与执行；来源=目标系统实测/前端 router/后端 @TableName/DDL。待按理解说明“菜单与数据落点”补齐。
""".format(tenant=g("tenant", "示例租户"), menu_path=g("menu_path", "待填"),
           account=g("account", "待填"), samples=g("samples", "待填"))

    footer = """## 修改记录

| 版本 | 日期 | 说明 |
| --- | --- | --- |
| v1 | {date} | 首版骨架：{name}；{nch} 章；依据理解说明＋清单；生成阶段治理 phase=qa → 质疑后升版 |
""".format(date=g("date", datetime.now().strftime("%Y-%m-%d")), name=name, nch=len(chapters))

    gov_risks = []
    for r in risks:
        gov_risks.append({
            "risk_id": r.get("id", ""), "description": r.get("desc", ""),
            "level": r.get("level", "medium"), "risk_owner": "开发",
            "impact": r.get("impact", 3), "likelihood": r.get("likelihood", 2), "exposure": r.get("exposure", 2),
            "minimum_priority": r.get("min", "P1"), "test_depth": r.get("depth", "功能级"),
            "nfr_dimensions": ["functional"], "execution_set": "full",
            "tc_ids": [], "residual_risk": "None", "risk_acceptor": "None",
        })
    gov = {
        "schema_version": "1.0",
        "requirement": {"id": g("req_id", "FIN-%s-%s" % (g("year", "2026"), menu)),
                        "name": name, "version": batch, "intake_tier": g("tier", "standard")},
        "phase": "qa", "policy": {},
        "full_spectrum": {
            "functional": {"decision": "test", "reason": "核心功能面"},
            "ui": {"decision": "test", "reason": "界面/交互/提示"},
            "performance": {"decision": "not_test", "reason": "原文未提；触发条件另登记"},
            "security": {"decision": "test", "reason": "资金/权限/旁路"},
            "compatibility": {"decision": "test", "reason": "存量/字典兼容"},
            "reliability": {"decision": "test", "reason": "幂等/补单（观察级）"},
            "accessibility": {"decision": "not_test", "reason": "无新增无障碍要求"},
            "observability": {"decision": "test", "reason": "账单/结算/余额只读核对"},
        },
        "risks": gov_risks,
        "execution_sets": {"full": {"priorities": ["P0", "P1", "P2", "P3"]}},
        "readiness": {"status": "awaiting_environment", "note": "%s 未转测；转测后改 ready 再执行" % name},
    }
    return brief, intro, pre, footer, gov

def plan_batches(chapters, outdir, n):
    """按章体量均衡分组（2026-12-18）：整批并发受限流约束，8 章一刀切会让重章扎堆超时。
    体量优先取已落盘分章文件的字节数，其次 BRIEF 里的目标条数；都没有按 1 计。"""
    items = []
    for x in chapters:
        no = str(x.get("no", "")).zfill(2)
        w, unit, label = 1.0, "章", no
        hit = sorted(glob.glob(os.path.join(outdir or "", no + "_*.md")))
        if hit:
            w = max(os.path.getsize(hit[0]) / 1024.0, 0.1)
            unit, label = "KB", os.path.basename(hit[0])[:-3]
        else:
            nums = [int(v) for v in re.findall(r"\d+", str(x.get("target", "")))]
            if nums:
                w, unit = float(sum(nums)) / len(nums), "条"
            label = "%s_%s" % (no, x.get("name", "") or x.get("prefix", ""))
        items.append({"no": no, "weight": w, "unit": unit, "label": label})
    groups = [{"items": [], "weight": 0.0} for _ in range(max(1, min(n, len(items) or 1)))]
    for it in sorted(items, key=lambda v: -v["weight"]):
        g = min(groups, key=lambda x: x["weight"])
        g["items"].append(it)
        g["weight"] += it["weight"]
    for g in groups:
        g["items"].sort(key=lambda v: v["no"])
    return [g for g in groups if g["items"]]


def format_batches(groups):
    lines = ["[分批] %d 章 → %d 批（按章体量均衡；批内并发、整批返回再发下一批）"
             % (sum(len(g["items"]) for g in groups), len(groups))]
    for i, g in enumerate(groups, 1):
        sums = {}
        for it in g["items"]:
            sums.setdefault(it["unit"], 0.0)
            sums[it["unit"]] += it["weight"]
        size = "＋".join(("%.1f" if u == "KB" else "%.0f") % w + " " + u for u, w in sums.items())
        lines.append("  批%d：%d 章｜≈%s：%s" % (
            i, len(g["items"]), size, " ".join(it["label"] for it in g["items"])))
    return lines


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--config")
    ap.add_argument("--outdir")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--batches", type=int, default=0, help="只打印分章派工分组（按章体量均衡；本轮不写盘）")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        c = {"name": "自测需求", "menu": "自测菜单", "batch": "1.0", "understanding": "u.md",
             "checklist": "c.md", "chapters": [{"no": "01", "name": "章一", "prefix": "X1", "target": "3~5"}],
             "risks": [{"id": "R-01", "desc": "风险", "level": "high", "min": "P0", "chapter": "01"}]}
        b, i, p, f, g = build(c)
        assert "BRIEF" in b and "章节规划" in b and "R-01" in b
        assert "导语" in i and "PRE-01" in p and "修改记录" in f and g["phase"] == "qa"
        c2 = dict(c, chapters=[{"no": "0%d" % k, "name": "章%d" % k, "prefix": "X%d" % k,
                                "target": t} for k, t in
                               enumerate(["40~50", "3~5", "30~40", "2~3"], 1)])
        gs = plan_batches(c2["chapters"], "", 2)
        assert len(gs) == 2 and sum(len(x["items"]) for x in gs) == 4
        # 最大的两章必须分在不同的批（均衡），且批内回原章序
        big = {it["no"] for x in gs for it in x["items"] if it["weight"] > 30}
        assert len(big) == 2 and all(len({it["no"] for it in x["items"]} & big) == 1 for x in gs), gs
        assert all([it["no"] for it in x["items"]] == sorted(it["no"] for it in x["items"]) for x in gs)
        print("\n".join(format_batches(gs)))
        print("[SELFTEST] OK")
        return
    if not (a.config and a.outdir):
        ap.error("--config 与 --outdir 必填（或 --selftest）")
    c = load(a.config)
    brief, intro, pre, footer, gov = build(c)
    if a.batches:
        print("\n".join(format_batches(plan_batches(c.get("chapters") or [], a.outdir, a.batches))))
        return
    log = []
    stem = c.get("book_stem") or c.get("name", "成册名")
    gov_path = os.path.join(os.path.dirname(os.path.abspath(a.outdir)), "%s_测试用例_v1_治理.json" % stem)
    write(os.path.join(a.outdir, "_BRIEF.md"), brief, a.dry_run, log)
    write(os.path.join(a.outdir, "_导语.md"), intro, a.dry_run, log)
    write(os.path.join(a.outdir, "_PRE.md"), pre, a.dry_run, log)
    write(os.path.join(a.outdir, "_修改记录.md"), footer, a.dry_run, log)
    write(gov_path, json.dumps(gov, ensure_ascii=False, indent=2), a.dry_run, log)
    if a.json:
        print(json.dumps({"ok": True, "dry_run": a.dry_run, "files": log, "gov": gov_path}, ensure_ascii=False, indent=1))
    else:
        print("\n".join(log))
        print("下一步：填空骨架→派分章代理→assemble→gate_all→challenger")

if __name__ == "__main__":
    main()

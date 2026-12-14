# -*- coding: utf-8 -*-
"""gen_scaffold.py — 接口传参类需求 生成骨架一键器（v1 2026-12-14）

用法：
  python gen_scaffold.py --config <scaffold.json> --outdir <分章目录> [--dry-run]

config 最小字段（见 assets/gen_scaffold.example.json）：
  name/req_doc/understanding/checklist/menu/batch/tenant/menu_path/account
  iface1/iface2/field_true/field_drop/obs_app/obs_keywords/verdict_range
  prefix/chapters/date_window/domain_std

产出（--dry-run 只打印不写）：_BRIEF.md / _导语.md / _PRE.md / _修改记录.md / <成册名>_治理.json
说明：模板结构对齐 assets/interface-param-scaffold.md；本脚本只出骨架，内容由分章代理填。
"""
import argparse, io, json, os, sys

def load(p):
    return json.load(io.open(p, encoding="utf-8"))

def w(path, text, dry):
    if dry:
        print("[DRY] would write %s (%d chars)" % (path, len(text)))
        return
    io.open(path, "w", encoding="utf-8", newline="\n").write(text)
    print("[OK] %s" % path)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", required=True)
    ap.add_argument("--outdir", required=True)
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    c = load(a.config)
    g = lambda k, d="": c.get(k, d)

    name, menu, batch = g("name"), g("menu"), g("batch")
    ft = g("field_true", [])       # 取真值字段
    fd = g("field_drop", [])       # 不传字段
    chapters = g("chapters") or [
        ("01", "%s取值（%s）" % ("/".join(ft), "、".join(ft)), g("prefix","XX")+"1", "8~10"),
        ("02", "%s不传" % "、".join(fd), g("prefix","XX")+"2", "5~6"),
        ("03", "阻断与主数据字典", g("prefix","XX")+"3", "7~8"),
        ("04", "业务回归与上传汇总" if g("iface2") else "业务回归", g("prefix","XX")+"4", "6~7"),
        ("05", "报文观测取证", g("prefix","XX")+"5", "2~3"),
    ]

    # ---- BRIEF ----
    ch_rows = "\n".join("| %s | %s | %s | %s | 取值/边界/不串号/变更 |" % (no, nm, pf, tgt) for no, nm, pf, tgt in chapters)
    brief = """# BRIEF — {name}

> **策略卡（首行）**：入口档位＝标准（接口传参改造、报文级变化、需报文取证）；关键风险＝{ft} 取错/串号、{fd} 未删净、未维护仍可执行；P0/P1/P2/P3 预估≈10/12/6/2；全谱系＝功能 test、可观测性 test、安全 部分测（合规）、UI/可靠性 观察、性能/兼容/可访问性 不测（纯传参无性能面）；执行集＝全量；入口＝{name}转测＋账号＋数据；出口＝结构门禁＋质疑证书＋P0 全绿。
> **角色自检（L0）**：按《测试角色定位标准_v1》六层姿态；全谱系结论见上。

## 一、范围与依据

| 项 | 值 |
| --- | --- |
| 需求原文 | `{req_doc}` |
| 理解说明（唯一口径源） | `{understanding}` |
| 清单（拍板） | `{checklist}`（{verdict_range}） |
| 域标准 | `{domain_std}` |
| 本轮范围 | 仅本轮优化点；其它优化点差异登记不覆盖 |

## 二、三矩阵

### 表一 · 交叉
| A | B | 交叉场景 | 归属章 |
| --- | --- | --- | --- |
| {ft} 取真值 | {fd} 不传 | 同一报文既取真值又无删字段 | 01+02 交界（各写各侧） |
| 未维护阻断 | 批量操作 | 一批含不合规样本→整批阻断 0 产出 | 03 |
| 特殊单据（红票等） | {ft} 真值 | 特殊单据报文取真实值 | 02/04 |

### 表二 · 时序
| 先 → 后 | 断言要点 | 归属章 |
| --- | --- | --- |
| 改主数据→重新触发 | 取新值（无缓存） | 01 |
| 操作1成功→操作2 | 两接口取值一致 | 04 |
| 触发被阻断→后续操作 | 无新增数据、下游口径不含 | 03 |

### 表三 · 越权
| 越权路径 | 断言 | 归属章 |
| --- | --- | --- |
| 本轮无权限面 | 留痕不测（理由） | — |

## 三、章节规划与指派对账

| 章 | 章名 | 前缀 | 目标条数 | 覆盖要求 |
| --- | --- | --- | --- | --- |
{ch_rows}

## 四、风险矩阵（治理 JSON 同源）

| risk_id | 风险 | 等级 | minimum_priority | 归属章 |
| --- | --- | --- | --- | --- |
| R-01 | {ft} 未取真实值/串号 | high | P0 | 01 |
| R-02 | {fd} 仍有值（未删净） | high | P0 | 02 |
| R-03 | 未维护/边界不合规仍可执行 | high | P0 | 03 |
| R-04 | 批量部分放行 | medium | P1 | 03 |
| R-05 | 特殊场景漏改 | medium | P1 | 02/04 |
| R-06 | 主数据变更取旧值 | medium | P2 | 01 |
| R-07 | 报文无法观测 | low | P3 | 05 |

## 五、造数与数据

- 主数据样本：{samples}（现网取，禁改档案；测后登记）
- 未维护样本：{empty_source}（不补录）
- 业务日期窗：{date_window}
- 造数前缀：{cust_prefix}{{章码}}

## 六、执行集与出口

| 项 | 值 |
| --- | --- |
| 执行集 | 全量 |
| 入口条件 | {name} 转测（未实现时 readiness=awaiting_environment） |
| 设计出口 | BRIEF＋治理 JSON＋assemble 门禁＋lint 全绿 |
| 执行出口 | P0 全绿；报文断言有日志证据 |
""".format(name=name, ft="、".join(ft), fd="、".join(fd), req_doc=g("req_doc"),
           understanding=g("understanding"), checklist=g("checklist"),
           verdict_range=g("verdict_range"), domain_std=g("domain_std"),
           ch_rows=ch_rows, samples=g("samples"), empty_source=g("empty_source"),
           date_window=g("date_window"), cust_prefix=g("cust_prefix", "TEST"))

    intro = """## 导语与口径说明

> **本册范围**：仅覆盖 {name} 的 {point}（{one_line}）。
> **口径来源**：`{understanding}` 与 `{checklist}`（{verdict_range}）。
> **执行前提**：{name} 转测后方可执行；未转测执行记 BLOCKED。
> **判定主通道**：报文取数用 ZBASE 应用 `{obs_app}`（关键字 `{obs_keywords}`）。
> **造数隔离**：{cust_prefix}{{章码}}；优先现网主数据；业务日期窗 {date_window}。
> **优先级**：P0={ft}取值错误/{fd}未删净/校验缺失；P1=特殊场景漏改/批量绕过；P2/P3=变更取值/字典维护/观测。
""".format(name=name, point=g("point", "本轮优化点"), one_line=g("one_line", ""),
           understanding=g("understanding"), checklist=g("checklist"),
           verdict_range=g("verdict_range"), obs_app=g("obs_app"),
           obs_keywords=g("obs_keywords"), cust_prefix=g("cust_prefix", "TEST"),
           date_window=g("date_window"), ft="、".join(ft), fd="、".join(fd))

    pre = """## 〇、执行前数据准备（非用例）

| 编号 | 准备项 |
| --- | --- |
| PRE-01 | 鲸天切租户={tenant}；菜单路径={menu_path}；{iface2} 入口实际位置确认 |
| PRE-02 | 账号={account}；相关菜单可见性确认 |
| PRE-03 | 主数据样本（{samples}；取现网并记录具体名称，禁改档案） |
| PRE-04 | 不合规样本（{empty_source}；不补录） |
| PRE-05 | 业务数据前提（已关账/未开票等条件；无则 BLOCKED 不造数） |
| PRE-06 | 外部平台/沙箱可用性确认 |
| PRE-07 | 日志通道预检（应用={obs_app}，关键字可检索对照） |
| PRE-08 | 基准数据（{iface2} 的核对基准，执行前记录） |
| PRE-09 | 对照组（不同取值主体 1 家） |
| PRE-10 | 业务日期窗：{date_window} |
| PRE-11 | 清场约定：只读现网主数据；业务自然产物登记 |
| PRE-12 | 未转测时全册记 BLOCKED；转测后按章序执行 |

## 基础数据说明

> 非用例、不计条、不参与执行；来源=鲸天实测/前端 router/后端 @TableName/DDL。

### 菜单与页面

| 菜单 | 导航路径 | 前端路由 | 职责 |
| --- | --- | --- | --- |
| {menu} | {menu_path} | {route} | {menu_duty} |

### 数据库表

| 库.表 | 用途 | 关键字段 | 唯一键/说明 |
| --- | --- | --- | --- |
{db_rows}

### 读写链路

| 环节 | 链路 | 证据出口 |
| --- | --- | --- |
{link_rows}

### 核验状态

| 项 | 状态 |
| --- | --- |
{verify_rows}
""".format(tenant=g("tenant"), menu_path=g("menu_path"), iface2="、".join(g("iface_names", [])),
           account=g("account"), samples=g("samples"), empty_source=g("empty_source"),
           obs_app=g("obs_app"), date_window=g("date_window"), menu=menu,
           route=g("route"), menu_duty=g("menu_duty"),
           db_rows="\n".join("| %s | %s | %s | %s |" % tuple(r) for r in g("db_tables", [])),
           link_rows="\n".join("| %s | %s | %s |" % tuple(r) for r in g("links", [])),
           verify_rows="\n".join("| %s | %s |" % tuple(r) for r in g("verify", [])))

    footer = """## 修改记录

| 版本 | 日期 | 说明 |
| --- | --- | --- |
| v1 | {date} | 首版：仅 {point} 独立册；{nch} 章；依据理解说明＋清单（{verdict_range}）；生成阶段治理 phase=qa → 质疑后升版 |
""".format(date=g("date", "2026-12-14"), point=g("point", "本轮优化点"),
           nch=len(chapters), verdict_range=g("verdict_range"))

    # ---- 治理 JSON ----
    gov = {
        "schema_version": "1.0",
        "requirement": {"id": g("req_id", "FIN-%s-%s" % (g("year", "2026"), menu)),
                        "name": name, "version": batch, "intake_tier": "standard"},
        "phase": "qa", "policy": {},
        "full_spectrum": {
            "functional": {"decision": "test", "reason": "取值/不传/校验/回归是核心功能面"},
            "ui": {"decision": "test", "reason": "阻断提示文案可读性（观察级）"},
            "performance": {"decision": "not_test", "reason": "纯传参改动无性能面"},
            "security": {"decision": "test", "reason": "字段删除=合规要求；无新增接口权限面"},
            "compatibility": {"decision": "not_test", "reason": "无前端改版"},
            "reliability": {"decision": "test", "reason": "失败提示与阻断链路（观察级）"},
            "accessibility": {"decision": "not_test", "reason": "无新增交互控件"},
            "observability": {"decision": "test", "reason": "报文日志取证是判定主通道"}
        },
        "risks": [
            {"risk_id": "R-01", "description": "%s 未取真实值/串号" % "、".join(ft), "level": "high", "risk_owner": "开发", "impact": 4, "likelihood": 3, "exposure": 3, "minimum_priority": "P0", "test_depth": "报文级", "nfr_dimensions": ["observability"], "execution_set": "full", "residual_risk": "None", "risk_acceptor": "None"},
            {"risk_id": "R-02", "description": "%s 仍有值（未删净）" % "、".join(fd), "level": "high", "risk_owner": "开发", "impact": 4, "likelihood": 3, "exposure": 2, "minimum_priority": "P0", "test_depth": "报文级", "nfr_dimensions": ["security"], "execution_set": "full", "residual_risk": "None", "risk_acceptor": "None"},
            {"risk_id": "R-03", "description": "未维护/边界不合规仍可执行（校验缺失）", "level": "high", "risk_owner": "开发", "impact": 4, "likelihood": 2, "exposure": 2, "minimum_priority": "P0", "test_depth": "流程级", "nfr_dimensions": ["functional"], "execution_set": "full", "residual_risk": "None", "risk_acceptor": "None"},
            {"risk_id": "R-04", "description": "批量操作部分放行（绕过阻断）", "level": "medium", "risk_owner": "开发", "impact": 3, "likelihood": 2, "exposure": 2, "minimum_priority": "P1", "test_depth": "流程级", "nfr_dimensions": ["functional"], "execution_set": "full", "residual_risk": "None", "risk_acceptor": "None"},
            {"risk_id": "R-05", "description": "特殊场景（红票/特殊能力）漏改", "level": "medium", "risk_owner": "开发", "impact": 3, "likelihood": 3, "exposure": 2, "minimum_priority": "P1", "test_depth": "报文级", "nfr_dimensions": ["functional"], "execution_set": "full", "residual_risk": "None", "risk_acceptor": "None"},
            {"risk_id": "R-06", "description": "主数据变更后仍取旧值（缓存）", "level": "medium", "risk_owner": "开发", "impact": 3, "likelihood": 1, "exposure": 2, "minimum_priority": "P2", "test_depth": "功能级", "nfr_dimensions": ["functional"], "execution_set": "full", "residual_risk": "None", "risk_acceptor": "None"},
            {"risk_id": "R-07", "description": "报文无法观测（应用无日志致字段不可取证）", "level": "low", "risk_owner": "测试负责人", "impact": 2, "likelihood": 3, "exposure": 2, "minimum_priority": "P3", "test_depth": "观察项", "nfr_dimensions": ["observability"], "execution_set": "full", "observation": {"metric": "报文日志可取到且含目标字段", "owner": "测试负责人"}, "residual_risk": "取证依赖实现调整", "risk_acceptor": "测试负责人"}
        ],
        "execution_sets": {"full": {"priorities": ["P0", "P1", "P2", "P3"]}},
        "readiness": {"status": "awaiting_environment", "note": "%s 未转测；转测后改 ready 再执行" % name}
    }

    out = a.outdir
    if not a.dry_run:
        os.makedirs(out, exist_ok=True)
    w(os.path.join(out, "_BRIEF.md"), brief, a.dry_run)
    w(os.path.join(out, "_导语.md"), intro, a.dry_run)
    w(os.path.join(out, "_PRE.md"), pre, a.dry_run)
    w(os.path.join(out, "_修改记录.md"), footer, a.dry_run)
    gw = os.path.join(os.path.dirname(os.path.abspath(out)), "%s_测试用例_v1_治理.json" % g("book_stem", "成册名"))
    if a.dry_run:
        print("[DRY] would write %s" % gw)
    else:
        io.open(gw, "w", encoding="utf-8", newline="\n").write(json.dumps(gov, ensure_ascii=False, indent=2))
        print("[OK] %s" % gw)
    print("下一步：填空骨架→派分章代理（口径卡见 assets/interface-param-scaffold.md §六）→assemble")

if __name__ == "__main__":
    main()

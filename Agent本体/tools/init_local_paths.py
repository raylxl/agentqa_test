# -*- coding: utf-8 -*-
"""init_local_paths.py — 首次部署：自动生成本机路径覆盖（agent-company.local.json）

为什么需要它
------------
`公司包/agent-company.json` 是**共享正本**，里面的 paths 是打包人机器上的绝对路径
（如 C:/Users/<某人>/.workbuddy/.../ai-test-jingtian/公司包/标准体系）。
新成员克隆到自己电脑后，这些路径全部指向别人的机器 → 技能找不到标准、找不到执行工具。

`migrate_paths.py` 只认两个历史根（/Users/kimfang/WorkBuddy/ai测试agent 与 D:\\tester\\ZCodetest），
认不出别的绝对路径，**不能**用来修这种路径。

正确做法：不动共享正本，生成机器级覆盖文件 agent-company.local.json。
`agent_paths.py` 的解析顺序里 local 优先级更高（doctor 里标注为 `(local)`），
只覆盖本机不同的键，正本保持原样、可继续 git pull 更新。

用法
----
  python Agent本体/tools/init_local_paths.py                  # 按脚本位置推断包根，生成/更新覆盖
  python Agent本体/tools/init_local_paths.py --workspace D:/mydata   # 指定工作区根（需求库放哪）
  python Agent本体/tools/init_local_paths.py --dry-run        # 只打印将写入的内容，不落盘
  python Agent本体/tools/init_local_paths.py --check          # 只检查现状是否已本地化（不写）

幂等：重复跑只会重算并覆盖 local 文件，不碰 agent-company.json。
"""
import argparse
import json
import os
import sys
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

HERE = Path(__file__).resolve().parent          # <包根>/Agent本体/tools
PACK_ROOT = HERE.parents[1]                     # <包根>
CONFIG = PACK_ROOT / "公司包" / "agent-company.json"
LOCAL = PACK_ROOT / "公司包" / "agent-company.local.json"

# 包内顶层目录名（用于从旧绝对路径里切出"包内相对子路径"）
TOP_DIRS = ("公司包", "skills", "手艺包", "Agent本体", "avatars", "agents")

# 工作区类键 → 相对工作区根的默认落位（与部署器创建的占位骨架一致）
WORKSPACE_KEYS = {
    "需求文档": "需求用例库/需求文档",
    "用例文件": "需求用例库/用例文件",
    "ai_test": "AiTest",
    "需求流水线台账": "需求流水线台账_v1.md",
    "总用例库": "总用例库",
}


def norm(p):
    return str(p).replace("\\", "/").rstrip("/")


def is_abs(p):
    s = norm(p)
    return s.startswith("/") or (len(s) > 1 and s[1] == ":")


def split_pack_subpath(value):
    """从旧绝对路径切出包内相对子路径；切不出返回 None。

    例：C:/x/ai-test-jingtian/公司包/标准体系 → 公司包/标准体系
        C:/x/ai-test-jingtian/skills/xxx      → skills/xxx
    """
    parts = [x for x in norm(value).split("/") if x]
    for i, seg in enumerate(parts):
        if seg in TOP_DIRS:
            sub = "/".join(parts[i:])
            # 同名段可能是偶然出现（如路径里有个文件夹也叫 skills），要求后面还有内容或就是顶层目录本身
            return sub
    return None


def under_root(value, root):
    """判断该绝对路径是否已位于当前包根之下。"""
    v = norm(value).lower()
    r = norm(root).lower()
    return v == r or v.startswith(r + "/")


def build(root, workspace):
    cfg = json.loads(CONFIG.read_text(encoding="utf-8"))
    paths = cfg.get("paths") or {}
    overrides = {}
    report = []

    for key, val in paths.items():
        s = norm(val)
        if not is_abs(s):
            continue                                    # 非绝对路径（含占位符）不动
        if under_root(s, root):
            report.append((key, s, s, "已在包根下，无需覆盖"))
            continue

        if key in WORKSPACE_KEYS:
            new = norm(Path(workspace) / WORKSPACE_KEYS[key].replace("/", os.sep))
        else:
            sub = split_pack_subpath(s)
            if sub is None:
                report.append((key, s, "(保留原值)", "切不出包内子路径，未覆盖"))
                continue
            new = norm(Path(root) / sub.replace("/", os.sep))

        overrides[key] = new
        report.append((key, s, new, "已改指本机"))

    return cfg, overrides, report


def main():
    ap = argparse.ArgumentParser(description="生成本机路径覆盖 agent-company.local.json")
    ap.add_argument("--workspace", help="工作区根（需求库/用例库放哪）；默认=包根的上一级")
    ap.add_argument("--dry-run", action="store_true", help="只打印，不写文件")
    ap.add_argument("--check", action="store_true", help="只检查是否已本地化")
    a = ap.parse_args()

    if not CONFIG.is_file():
        sys.exit("[红] 找不到共享配置：%s" % CONFIG)

    root = PACK_ROOT
    workspace = Path(a.workspace).expanduser() if a.workspace else root.parent

    print("=" * 62)
    print("本机路径初始化")
    print("=" * 62)
    print("  包根    ：%s" % norm(root))
    print("  工作区  ：%s" % norm(workspace))
    print("  共享配置：%s" % norm(CONFIG))

    cfg, overrides, report = build(root, workspace)

    print("\n── 逐项判定 ──")
    for key, old, new, why in report:
        mark = "[改] " if why.startswith("已改指") else ("[留] " if "保留" in why else "[OK] ")
        print("%s%-14s %s" % (mark, key, why))
        if why.startswith("已改指") or "保留" in why:
            print("       旧：%s" % old)
            print("       新：%s" % new)

    if a.check:
        # 判据 = 最终解析结果是否可达（不是"有没有写过 local"）：
        # 已生成过 local 文件时，shared 值本来就仍指向原机，拿它判会永远报"未本地化"。
        unreachable = []
        for key, new, why in [(r[0], r[2], r[3]) for r in report]:
            if "保留" in why or new in (None, "", "(保留原值)"):
                continue
            if not Path(new).exists():
                unreachable.append((key, new))
        if unreachable:
            print("\n[结论] %d 个路径不可达，需生成/修正本机覆盖"
                  "（去掉 --check 执行）：" % len(unreachable))
            for k, v in unreachable:
                print("       %-14s %s" % (k, v))
            sys.exit(2)
        print("\n[结论] 路径已全部本地化且可达 ✅")
        return

    if not overrides:
        print("\n[OK] 所有路径已在本机，无需生成覆盖文件")
        return

    payload = {
        "_说明": ("本机路径覆盖（由 init_local_paths.py 生成）。只覆盖 paths 中本机不同的键；"
                  "agent-company.json 保持原样以便 git pull 更新。本文件为机器专属，不入仓。"),
        "paths": overrides,
    }
    text = json.dumps(payload, ensure_ascii=False, indent=2)

    if a.dry_run:
        print("\n── 将写入 %s（dry-run）──" % norm(LOCAL))
        print(text)
        print("\n[dry-run] 未落盘。")
        return

    LOCAL.write_text(text, encoding="utf-8", newline="\n")
    print("\n[OK] 已写入 %s（%d 个键）" % (norm(LOCAL), len(overrides)))

    # 凭证空骨架：agent-secrets.json 被 .gitignore 排除，新克隆里本来就没有，
    # 不补则 doctor/param_check 必报"凭证文件不可达"。只从模板拷空壳，绝不写任何真实值。
    sec = PACK_ROOT / "公司包" / "agent-secrets.json"
    tpl = PACK_ROOT / "公司包" / "agent-secrets.template.json"
    if not sec.exists() and tpl.exists():
        sec.write_text(tpl.read_text(encoding="utf-8"), encoding="utf-8", newline="\n")
        print("[OK] 已从模板补 agent-secrets.json 空骨架（请按说明第 3 节填入你的凭证）")
    elif not sec.exists():
        print("[黄] 缺 agent-secrets.json，且模板不在，请手动创建（见说明第 3 节）")

    # 工作区目录骨架：新成员机器上这些目录还不存在，不建则 doctor 报不可达
    made = []
    for key in WORKSPACE_KEYS:
        if key not in overrides:
            continue
        target = Path(overrides[key])
        if target.suffix:                       # 台账是文件：建父目录，并补一个占位台账
            if not target.parent.exists():
                target.parent.mkdir(parents=True, exist_ok=True)
                made.append(norm(target.parent))
            if not target.exists():
                target.write_text(
                    "# 需求流水线台账（本机占位，格式见专家包说明）\n\n"
                    "| 线 | 需求 | 当前阶段 | 断点详情 | 待拍板 | 阻塞 | 下一步动作 | 最后更新 |\n"
                    "| --- | --- | --- | --- | --- | --- | --- | --- |\n",
                    encoding="utf-8", newline="\n")
                made.append(norm(target))
        elif not target.exists():
            target.mkdir(parents=True, exist_ok=True)
            made.append(norm(target))
    if made:
        print("[OK] 已建工作区占位 %d 项：" % len(made))
        for m in made:
            print("       %s" % m)
    print("\n下一步校验：")
    print('  python "%s" --doctor --strict' % (HERE / "agent_paths.py"))
    print('  python "%s" --check' % (PACK_ROOT / "公司包" / "param_check.py"))


if __name__ == "__main__":
    main()

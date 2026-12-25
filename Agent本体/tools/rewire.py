# -*- coding: utf-8 -*-
r"""rewire.py — agentqa_test 三包接线体检与改名工具（2026-11-14 目录化重构立，同日收拢 agentqa_test）

布局：workspace\\agentqa_test\\{Agent本体, 手艺包, 公司包} = 物理正本；
ZCode 只认固定运行位（workspace\\.zcode\\skills、用户目录 skills、cli\\config.json 的 hook 路径），
之间靠目录联接（junction）与配置路径接线。本工具管这层接线，使目录**改名后仍兼容**。

用法：
  python rewire.py --status                 体检：三包定位/接线贯通/hook 路径/公司配置路径可达
  python rewire.py --status --auto          体检并按宿主自检结果一并核对（~/.workbuddy 等存在即纳入）
  python rewire.py --repair --auto          按接线表重建缺失/断开的联接；自动检测已装宿主；
                                            并把 hooks 幂等写进 cli\config.json（新机器部署=解压后只跑这一条）
  python rewire.py --repair --auto --adopt-existing
                                            额外收编联接位上的实体目录（仅当内容与本体重合：先备份再改联接）
  python rewire.py --rename 公司包 新名      改名（agentqa_test 下的子目录名）：迁目录→重建受影响联接
                                            →改 hook 配置路径→改公司配置路径值→登记路径迁移别名→旧名留兼容联接
  python rewire.py --rename 公司包 新名 --dry-run  只打印改名计划（摘/建联接＋改写配置），不落盘

说明：改 cli\\config.json 属重启级配置，执行后必须重开会话才生效（硬规则 8）。
"""
import argparse
import io
import json
import os
import subprocess
import sys
from pathlib import Path

AGENT_ROOT = Path(__file__).resolve().parents[2]          # …\agentqa_test\Agent本体\tools\ 上溯两级= agentqa_test
WORKSPACE = AGENT_ROOT.parent                              # workspace 根（联接位所在）
USER_ZCODE = Path(os.environ.get("ZCODE_HOME") or (Path(os.path.expanduser("~")) / ".zcode")).expanduser()
CLI_CONFIG = USER_ZCODE / "cli" / "config.json"
# WorkBuddy 宿主技能位：默认用户级 ~/.workbuddy/skills；本机可设 WORKBUDDY_SKILLS_DIR 指向 D 盘项目级目录（落 D 盘）
WORKBUDDY_SKILLS = Path(os.environ.get("WORKBUDDY_SKILLS_DIR") or (Path(os.path.expanduser("~")) / ".workbuddy" / "skills")).expanduser()
ENV_SKILLS = ["jingtian-login", "jingtian-org-switch", "jingtian-tenant-switch", "pm-center-login"]


IS_MAC = sys.platform == "darwin"          # 2026-11-16 Mac 适配轮：Mac 无 Junction/PowerShell，用原生 symlink


def is_junction(p):
    if IS_MAC:
        try:
            return os.path.islink(p)       # Mac：符号链接即"联接"
        except OSError:
            return False
    try:
        return bool(os.lstat(p).st_file_attributes & 0x400)   # Windows：FILE_ATTRIBUTE_REPARSE_POINT
    except (OSError, AttributeError):
        return False


def find_dir(marker):
    """在 agentqa_test 下按内容特征找子目录（改名免疫）；跳过点开头与联接"""
    for d in sorted(AGENT_ROOT.iterdir()):
        try:
            if d.name.startswith(".") or not d.is_dir() or is_junction(d):
                continue
            if (d / marker).exists():
                return d
        except OSError:
            continue
    return None


def locate():
    return (find_dir(Path("skills") / "usecase-orchestrator"),   # Agent本体
            find_dir("agent-company.json"),                      # 公司包
            find_dir(Path("03_检查脚本") / "generic_layer_check.py"))  # 手艺包


def wiring(agent, company, workbuddy=False, claude=False, codex=False, codebuddy=False, zcode=True,
           opencode=False):
    """接线表：(联接位置, 物理目标, 说明)。zcode=False 时不改 ZCode 运行位。"""
    w = []
    if zcode:
        w.append((WORKSPACE / ".zcode" / "skills", agent / "skills", "流程技能运行位（ZCode 发现口）"))
    # agent 内部技能挂载始终需要：这是物理本体内的公司环境技能联接，不是宿主选择。
    for n in ("devops-login", "zbase-login", "zbase-log-query"):
        w.append((agent / "skills" / n, company / "skills" / n, "环境技能挂入技能树"))
    if zcode:
        w.append((USER_ZCODE / "cli" / "hooks", agent / "hooks", "hook 旧路径兼容联接（缓存未失效会话用；稳定后可删）"))
        for n in ENV_SKILLS:
            w.append((USER_ZCODE / "skills" / n, company / "skills" / n, "用户级环境技能运行位"))
        craft = find_dir(Path("03_检查脚本") / "generic_layer_check.py")
        if craft:
            w.append((WORKSPACE / "通用测试agent包", craft, "手艺包旧名兼容联接"))
    def add_skill_links(base, tag):
        for src_dir in (agent / "skills", company / "skills"):
            if src_dir.is_dir():
                for s in sorted(src_dir.iterdir()):
                    if s.name.startswith((".", "__")) or not s.is_dir() or is_junction(s):
                        continue
                    w.append((base / s.name, s, f"{tag} 宿主技能位：{s.name}"))

    for flag, base, tag in ((workbuddy, WORKBUDDY_SKILLS, "WorkBuddy"),
                            (claude, CLAUDE_HOME / "skills", "Claude Code"),
                            (codex, Path(os.path.expanduser("~")) / ".codex" / "skills", "Codex"),
                            (codebuddy, Path(os.path.expanduser("~")) / ".codebuddy" / "skills", "CodeBuddy")):
        if flag:
            add_skill_links(base, tag)
    if opencode:
        # OpenCode 的技能发现走兼容源 ~/.claude/skills（见 hosts/opencode.py）；
        # 未接 Claude 时也要补这批联接，否则 OpenCode 看不到任何技能。
        add_skill_links(CLAUDE_HOME / "skills", "OpenCode 兼容")
        w.append((opencode_home() / "plugins" / "agentqa-gate", agent / "hosts" / "opencode_plugin",
                  "OpenCode 闸门插件位（启动自动加载，无需改 opencode.json）"))
    # 同一联接位只留一条（Claude + OpenCode 共用 ~/.claude/skills）
    seen, uniq = set(), []
    for item in w:
        if item[0] in seen:
            continue
        seen.add(item[0])
        uniq.append(item)
    return uniq


def make_junction(link, target):
    link, target = Path(link), Path(target)
    if not target.is_dir():
        raise RuntimeError(f"联接目标不存在或不是目录，拒绝创建悬空联接：{target}")
    if link.exists() or is_junction(link):
        if is_junction(link):
            (link.unlink() if IS_MAC and link.is_symlink() else os.rmdir(link))   # 只删联接本身，不碰目标内容
        else:
            raise RuntimeError(f"联接位已被实体目录占用，拒绝覆盖：{link}")
    link.parent.mkdir(parents=True, exist_ok=True)   # 新机器上联接位父目录可能不存在
    if IS_MAC:
        try:
            os.symlink(target, link, target_is_directory=True)   # Mac 原生符号链接
            return
        except OSError as e:
            raise RuntimeError(f"建符号链接失败 {link} -> {target}: {e}")
    qlink=str(link).replace("'", "''"); qtarget=str(target).replace("'", "''")
    r = subprocess.run(["powershell", "-NoProfile", "-Command",
                        f"New-Item -ItemType Junction -Path '{qlink}' -Target '{qtarget}' | Out-Null"],
                       capture_output=True)
    if r.returncode != 0:
        raise RuntimeError(f"建联接失败 {link} -> {target}: {r.stderr.decode('utf-8', 'replace')[:200]}")


def _tree_signature(d):
    """目录内容指纹：相对路径 → (size, md5)。跳过 __pycache__。"""
    import hashlib
    sig = {}
    d = Path(d)
    for root, dirs, files in os.walk(d):
        dirs[:] = sorted(x for x in dirs if x != "__pycache__")
        for f in sorted(files):
            p = Path(root) / f
            rel = str(p.relative_to(d)).replace("\\", "/")
            try:
                sig[rel] = (p.stat().st_size, hashlib.md5(p.read_bytes()).hexdigest())
            except OSError:
                sig[rel] = (0, "ERR")
    return sig


def adopt_real_dir(link, target):
    """收编联接位上的实体目录：内容与本体完全一致 → 先备份再改联接；有差异 → 拒绝（防覆盖丢改动）。"""
    import time
    link, target = Path(link), Path(target)
    if not (link.is_dir() and not is_junction(link)):
        raise RuntimeError(f"不是可收编的实体目录：{link}")
    if not target.is_dir():
        raise RuntimeError(f"联接目标不存在：{target}")
    try:
        if os.path.samefile(link, target):
            raise RuntimeError(
                f"link 与 target 是同一目录（上层目录本身已是指向本体的联接），拒绝收编：{link}\n"
                f"  处置：先拆上层目录级联接再按技能逐个建联接（rewire 标准模型）")
    except OSError:
        pass
    a, b = _tree_signature(link), _tree_signature(target)
    only_a = sorted(set(a) - set(b))
    only_b = sorted(set(b) - set(a))
    changed = sorted(k for k in set(a) & set(b) if a[k] != b[k])
    if only_a or only_b or changed:
        raise RuntimeError(
            f"实体目录与本体不一致，拒绝收编（防丢改动）：{link}\n"
            f"  实体独有 {len(only_a)} / 本体独有 {len(only_b)} / 内容不同 {len(changed)}；"
            f"请先人工合并，或删除该目录后重试")
    bak_root = link.parent / ("_adopted_backup_" + time.strftime("%Y%m%d_%H%M%S"))
    bak_root.mkdir(parents=True, exist_ok=True)
    dst = bak_root / link.name
    os.rename(link, dst)
    make_junction(link, target)
    return dst


def detected_hosts():
    """宿主自检（--auto 用）：按宿主配置目录是否存在判定装了哪些。

    2026-12-03：补 .zcode / .dsh（原来只认 4 个，`--auto` 永远纳不全）；路径一律走环境变量优先，
    不再只认 `Path.home()` 下的固定名（L-4 残余）。
    2026-12-15：补 opencode（配置目录 OPENCODE_CONFIG_DIR / XDG_CONFIG_HOME）。
    """
    home = Path(os.path.expanduser("~"))

    def _dir(env: str, default: str) -> bool:
        return Path(os.environ.get(env) or (home / default)).expanduser().is_dir()

    claude = Path(os.environ.get("CLAUDE_CONFIG_DIR")
                  or os.environ.get("CLAUDE_HOME")
                  or (home / ".claude")).expanduser()
    return {"workbuddy": _dir("WORKBUDDY_HOME", ".workbuddy"),
            "claude": claude.is_dir(),
            "codex": _dir("CODEX_HOME", ".codex"),
            "codebuddy": _dir("CODEBUDDY_HOME", ".codebuddy"),
            "zcode": _dir("ZCODE_HOME", ".zcode"),
            "dsh": _dir("DSH_HOME", ".dsh"),
            "opencode": opencode_home().is_dir()}


def print_host_capabilities():
    """--auto 时列出 7 个宿主与能力档；数量不足 7 即红（验收要求：少一个就算红）。"""
    body = Path(__file__).resolve().parents[1]
    try:
        sys.path.insert(0, str(body))
        from hosts import all_adapters  # type: ignore
        ads = all_adapters()
    except Exception as e:  # noqa: BLE001
        print(f"[auto] 宿主能力表不可用：{type(e).__name__}: {e}")
        return False
    finally:
        try:
            sys.path.remove(str(body))
        except ValueError:
            pass
    print("[auto] 宿主能力（检测/技能/自动闸/档位）：")
    for ad in ads:
        cap = ad.capabilities()
        print(f"  {ad.name:10} {'有' if ad.detect() else '无':2} "
              f"{'有' if cap.skills else '无':2} {'有' if cap.hooks else '无':2} {cap.kind}")
    if len(ads) != 7:
        print(f"[auto] RED：宿主适配器只有 {len(ads)} 个（应 7 个）")
        return False
    return True


def hook_paths():
    if not CLI_CONFIG.exists():
        return []
    cfg = json.loads(io.open(CLI_CONFIG, encoding="utf-8").read())
    out = []
    for arr in (cfg.get("hooks", {}).get("events", {}) or {}).values():
        for e in arr:
            for h in e.get("hooks", []):
                out += [a for a in h.get("args", []) if a.lower().endswith(".py")]
    return out


def hook_templates(agent):
    """hooks 八件接线表：(事件, matcher, 脚本名, 状态文案)；路径按当前本体解析，不写死。
    memory_guard（2026-11-15 立）：MEMORY.md 写后自动体检，防多会话并发写坏记忆索引。
    activity_trace（2026-11-16 立，计时与时间线规范§十一第二批）：全部工具调用时刻落
    workspace\\.zcode\\agent_activity.jsonl（净耗时底账）；只挂 PostToolUse 单边=每调用一次开销。
    turn_in_trace / turn_out_trace（2026-11-25 立，规范 v1.2"每个步骤都计时"）：回合开始/结束时刻落同一底账，
    配对出"agent 正在操作的回合区间"，用户思考答复的时间不计；只记不输出不阻断，Stop 钩子严禁回内容。
    session_memory_context（2026-11-26 立）：会话启动/恢复/清空/上下文压缩后，提示记忆总索引之外的分册索引要先读；
    总索引超过客户端上限（200 行／25000 字符）时把不会加载的尾部补注入（兜底）。用户给的规则靠这条通道保证在上下文里。"""
    return [("PostToolUse", "Write|Edit", "reread_reminder.py", "正本改动检查"),
            ("PostToolUse", "Write|Edit|ApplyPatch", "paiban_ledger_reminder.py", "拍板对账提醒"),
            ("PreToolUse", "Edit|Write|ApplyPatch", "block_master_edit.py", "正本直改拦截检查"),
            ("PostToolUse", "Write|Edit|ApplyPatch", "memory_guard.py", "记忆索引守卫"),
            ("PostToolUse", ".*", "activity_trace.py", "计时底账（工具时刻）"),
            ("UserPromptSubmit", ".*", "turn_in_trace.py", "计时底账（回合开始）"),
            ("Stop", ".*", "turn_out_trace.py", "计时底账（回合结束）"),
            ("SessionStart", ".*", "session_memory_context.py", "记忆分册提示与截断兜底")]


def ensure_hooks(agent):
    """把 hooks 八件幂等写进 cli\\config.json：按脚本文件名识别，缺则补、路径旧则改；写前备份。
    （新机器部署缺口：--repair 原先只管联接，同事的 config.json 里没有 hook 条目则五道机器闸全不生效）"""
    events = {}
    if CLI_CONFIG.exists():
        cfg = json.loads(io.open(CLI_CONFIG, encoding="utf-8").read())
        events = (cfg.get("hooks", {}) or {}).get("events", {})
    else:
        cfg, events = {}, {}
    changed = []
    for event, matcher, script, msg in hook_templates(agent):
        path = str(agent / "hooks" / script)
        arr = events.setdefault(event, [])
        hit = None
        for e in arr:
            for h in e.get("hooks", []):
                if any(isinstance(a, str) and a.replace("\\", "/").endswith("/" + script) for a in h.get("args", [])):
                    hit = h
        if hit is None:
            arr.append({"matcher": matcher, "hooks": [{"type": "process", "command": sys.executable,
                        "args": [path], "timeoutMs": 8000, "statusMessage": msg}]})
            changed.append(f"补 {event} += {script}")
        elif hit["args"][0].replace("\\", "/") != path.replace("\\", "/"):
            hit["args"][0] = path
            changed.append(f"改路径 {script}")
    if not (cfg.get("hooks") or {}).get("enabled"):
        changed.append("启用 hooks.enabled")
    if changed:
        cfg.setdefault("hooks", {})["enabled"] = True
        cfg["hooks"]["events"] = events
        if CLI_CONFIG.exists():
            import time
            bak = CLI_CONFIG.with_suffix(".json.bak_rewire_" + time.strftime("%Y%m%d_%H%M%S"))
            io.open(bak, "wb").write(io.open(CLI_CONFIG, "rb").read())
        else:
            CLI_CONFIG.parent.mkdir(parents=True, exist_ok=True)
        io.open(CLI_CONFIG, "w", encoding="utf-8", newline="").write(
            json.dumps(cfg, ensure_ascii=False, indent=2) + "\n")
        for c in changed:
            print(f"  [hook] {c}")
        print("  ⚠ 已写 cli\\config.json（先备份）——重启级配置，须重开会话生效（硬规则 8）")
    else:
        print("  hooks 配置已齐，无改动")


CLAUDE_HOME = Path(os.environ.get("CLAUDE_CONFIG_DIR") or os.environ.get("CLAUDE_HOME") or (Path(os.path.expanduser("~")) / ".claude")).expanduser()
CLAUDE_SETTINGS = CLAUDE_HOME / "settings.json"


def opencode_home() -> Path:
    """OpenCode 配置目录：OPENCODE_CONFIG_DIR > XDG_CONFIG_HOME > ~/.config。"""
    xdg = os.environ.get("XDG_CONFIG_HOME")
    base = Path(xdg).expanduser() if xdg else (Path(os.path.expanduser("~")) / ".config")
    return Path(os.environ.get("OPENCODE_CONFIG_DIR") or (base / "opencode")).expanduser()


def ensure_claude_hooks(agent):
    """Claude Code 档：把 hooks 七件按 Claude settings.json 格式幂等写入（备份先行）。
    格式已对齐官方（PreToolUse/PostToolUse + matcher 正则 + command）；脚本 stdin 协议与 ZCode 同构度高，
    但**运行时行为属真机首验项**（2026-11-16 立档，部署验证报告边界节）。"""
    if not CLAUDE_SETTINGS.parent.is_dir():
        print("  [claude] 未装 Claude Code（~/.claude 不存在），跳过")
        return
    cfg = {}
    if CLAUDE_SETTINGS.exists():
        cfg = json.loads(io.open(CLAUDE_SETTINGS, encoding="utf-8").read())
    hooks = cfg.setdefault("hooks", {})
    changed = []
    for event, matcher, script, msg in hook_templates(agent):
        cmd = f'"{sys.executable}" "{agent / "hooks" / script}"'
        arr = hooks.setdefault(event, [])
        hit = None
        for e in arr:
            for h in e.get("hooks", []):
                if script in str(h.get("command", "")):
                    hit = h
        m = matcher.replace("ApplyPatch", "") .strip("|")     # Claude 无 ApplyPatch 工具名，正则里去掉
        if hit is None:
            arr.append({"matcher": m, "hooks": [{"type": "command", "command": cmd}]})
            changed.append(f"补 {event} += {script}")
        elif hit["command"] != cmd:
            hit["command"] = cmd
            changed.append(f"改路径 {script}")
    if changed:
        import time
        bak = CLAUDE_SETTINGS.with_suffix(".json.bak_rewire_" + time.strftime("%Y%m%d_%H%M%S"))
        io.open(bak, "wb").write(io.open(CLAUDE_SETTINGS, "rb").read()) if CLAUDE_SETTINGS.exists() else None
        io.open(CLAUDE_SETTINGS, "w", encoding="utf-8", newline="").write(
            json.dumps(cfg, ensure_ascii=False, indent=2) + "\n")
        for c in changed:
            print(f"  [claude-hook] {c}")
        print("  ⚠ 已写 ~/.claude/settings.json（先备份）——重启级配置；运行时行为属真机首验项")
    else:
        print("  [claude] hooks 配置已齐，无改动")


def status(workbuddy=False, claude=False, codex=False, codebuddy=False, zcode=True, opencode=False):
    agent, company, craft = locate()
    print(f"workspace：{WORKSPACE}\n  agentqa_test = {AGENT_ROOT}")
    print(f"  Agent本体 = {agent}\n  公司包    = {company}\n  手艺包    = {craft}")
    red = 0
    if not (agent and company and craft):
        print("[RED] 三包定位不全")
        return 1
    print("── 接线 ──")
    for link, target, note in wiring(agent, company, workbuddy, claude, codex, codebuddy, zcode, opencode):
        try:
            ok = is_junction(link) and Path(link).exists() and os.path.samefile(link, target)
        except OSError:
            ok = False
        red += 0 if ok else 1
        print(f"  [{'OK ' if ok else 'RED'}] {link}  →  {target}   （{note}）")
    if zcode:
        print("── ZCode hooks ──")
        cfg = json.loads(io.open(CLI_CONFIG, encoding="utf-8").read()) if CLI_CONFIG.exists() else {}
        enabled = bool((cfg.get("hooks") or {}).get("enabled"))
        red += 0 if enabled else 1
        print(f"  [{'OK ' if enabled else 'RED'}] hooks.enabled = {enabled}")
        found = {Path(a).name: Path(a).exists() for a in hook_paths()}
        for _event, _matcher, script, _msg in hook_templates(agent):
            good = found.get(script, False)
            red += 0 if good else 1
            print(f"  [{'OK ' if good else 'RED'}] {script}")
    print("── 公司配置路径可达 ──")
    cfg = json.loads(io.open(company / "agent-company.json", encoding="utf-8").read())
    alias = {k.replace("\\", "/"): v.replace("\\", "/") for k, v in (cfg.get("路径迁移别名", {}) or {}).items()}
    for k, v in cfg.get("paths", {}).items():
        if isinstance(v, str) and (v.startswith("/") or (len(v) > 2 and v[1] == ":")):
            ok = Path(v).exists() or v.replace("\\", "/") in alias
            red += 0 if ok else 1
            print(f"  [{'OK ' if ok else 'RED'}] paths.{k} = {v}")
    print(f"结论：{'全绿' if red == 0 else f'红 {red} 项'}")
    return 1 if red else 0


def repair(workbuddy=False, claude=False, codex=False, codebuddy=False, zcode=True, adopt_existing=False,
           claude_hooks=False, opencode=False):
    agent, company, _ = locate()
    for link, target, _n in wiring(agent, company, workbuddy, claude, codex, codebuddy, zcode, opencode):
        try:
            ok = is_junction(link) and Path(link).exists() and os.path.samefile(link, target)
        except OSError:
            ok = False
        if not ok:
            try:
                make_junction(link, target)
                print(f"  [修] {link} → {target}")
            except RuntimeError:
                if adopt_existing and Path(link).is_dir() and not is_junction(link):
                    bak = adopt_real_dir(link, target)
                    print(f"  [收编] {link} 实体目录与本体重合 → 备份 {bak} 后改联接")
                else:
                    raise
    if zcode:
        ensure_hooks(agent)
    if claude:
        if claude_hooks:
            # 2026-12-03：改为显式 opt-in（--claude-hooks）。默认仍不注入，因为 Claude 的事件
            # 载荷/退出码语义与 ZCode 只是"同构度高"，未做真机逐项 parity。
            ensure_claude_hooks(agent)
        else:
            # Claude hooks 协议尚未完成真机兼容验收；仅接技能，使用软闸，不自动改其 settings.json。
            print("  [claude] 仅接 skills；hooks 未注入（要接加 --claude-hooks，属真机首验项）")
    return status(workbuddy, claude, codex, codebuddy, zcode, opencode)


def _backup(path):
    import time
    bak = path.with_name(path.name + ".bak_rewire_" + time.strftime("%Y%m%d_%H%M%S"))
    io.open(bak, "wb").write(io.open(path, "rb").read())
    return bak


def rename(old, new, dry_run=False):
    src, dst = AGENT_ROOT / old, AGENT_ROOT / new
    if not src.is_dir() or is_junction(src):
        print(f"[RED] 不是 {AGENT_ROOT} 下的实体目录：{src}")
        return 1
    if dst.exists():
        print(f"[RED] 目标名已存在：{dst}")
        return 1
    old_s, new_s = str(src).replace("\\", "/"), str(dst).replace("\\", "/")
    agent0, company0, _ = locate()
    removed = [(link, target) for link, target, _n in wiring(agent0, company0)
               if is_junction(link) and str(target).replace("\\", "/").startswith(old_s)]
    if dry_run:
        print(f"[DRY-RUN] 将改名 {src} → {dst}")
        for link, target in removed:
            print(f"[DRY-RUN] 摘联接 {link} → {target}")
        cp0 = company0 / "agent-company.json"
        print(f"[DRY-RUN] 备份并改写 {cp0}（{old_s} → {new_s}＋登记路径迁移别名）")
        if CLI_CONFIG.exists():
            print(f"[DRY-RUN] 备份并按需改写 {CLI_CONFIG} 的 hook 路径")
        print(f"[DRY-RUN] 按接线表重建受影响联接，并留旧名兼容联接 {src} → {dst}")
        return 0
    baks, made = {}, []
    try:
        cp = company0 / "agent-company.json"
        baks[cp] = _backup(cp)
        if CLI_CONFIG.exists():
            baks[CLI_CONFIG] = _backup(CLI_CONFIG)
        for link, _target in removed:
            (Path(link).unlink() if IS_MAC and Path(link).is_symlink() else os.rmdir(link))
        os.rename(src, dst)
        agent, company, _ = locate()
        text = io.open(cp, encoding="utf-8").read().replace(old_s, new_s)
        cfg = json.loads(text)
        cfg.setdefault("路径迁移别名", {})[old_s] = new_s
        io.open(cp, "w", encoding="utf-8", newline="").write(json.dumps(cfg, ensure_ascii=False, indent=2) + "\n")
        if CLI_CONFIG.exists():
            raw = io.open(CLI_CONFIG, encoding="utf-8").read()
            o_esc, n_esc = str(src).replace("\\", "\\\\"), str(dst).replace("\\", "\\\\")
            if o_esc in raw:
                io.open(CLI_CONFIG, "w", encoding="utf-8", newline="").write(raw.replace(o_esc, n_esc))
                print("  ⚠ 已改 cli\\config.json 的 hook 路径 —— 需重开会话生效")
        for link, target, _n in wiring(agent, company):
            try:
                ok = is_junction(link) and Path(link).exists() and os.path.samefile(link, target)
            except OSError:
                ok = False
            if not ok:
                make_junction(link, target)
                made.append(link)
        make_junction(src, dst)
    except Exception as e:
        print(f"[RED] 改名中途失败，开始逆序回滚：{e}")
        try:
            for link in made:
                if is_junction(link):
                    (Path(link).unlink() if IS_MAC and Path(link).is_symlink() else os.rmdir(link))
            if dst.is_dir() and not is_junction(dst):
                os.rename(dst, src)
            for path, bak in baks.items():
                if bak.exists():
                    io.open(path, "wb").write(io.open(bak, "rb").read())
            for link, target in removed:
                if not (link.exists() or is_junction(link)):
                    make_junction(link, target)
            print("[RED] 已回滚到改名前状态；改前备份保留：")
            for bak in baks.values():
                print(f"  {bak}")
        except Exception as e2:
            print(f"[RED] 回滚不完整，请按下列备份手工恢复：{e2}")
            for path, bak in baks.items():
                print(f"  原文件 {path} ← 备份 {bak}")
        return 1
    print(f"  已改名 {old} → {new}；旧名保留为兼容联接；别名已登记；改前备份：")
    for bak in baks.values():
        print(f"  {bak}")
    print("  后续人工清扫（可选，旧路径经兼容联接仍可达）：技能/记忆/文档里的旧名文字引用")
    return status()


def main():
    ap = argparse.ArgumentParser(description="agentqa_test 三包接线体检与改名")
    ap.add_argument("--status", action="store_true")
    ap.add_argument("--repair", action="store_true")
    ap.add_argument("--workbuddy", action="store_true",
                    help="同时接入 WorkBuddy 宿主（.workbuddy\\skills 联接全部技能；WorkBuddy 重启后生效）")
    ap.add_argument("--codebuddy", action="store_true",
                    help="同时接入 CodeBuddy 宿主（.codebuddy\\skills 技能联接；CLI 版适用——hooks 兼容性属首验项，IDE 插件版请走手艺包三步）")
    ap.add_argument("--codex", action="store_true",
                    help="同时接入 Codex 宿主（.codex\\skills 联接技能；无工具级 hooks→软闸档）")
    ap.add_argument("--claude", action="store_true",
                    help="接入 Claude Code 宿主：.claude\\skills 联接技能；hooks 需另加 --claude-hooks（运行时行为属真机首验项）")
    ap.add_argument("--claude-hooks", action="store_true",
                    help="配合 --claude：把 8 个 hook 写入 Claude settings.json（备份先行）。属真机首验项，默认不注入")
    ap.add_argument("--no-zcode", action="store_true",
                    help="不改 ZCode 运行位/hooks（非 ZCode 宿主选择时使用；仅接宿主参数指定的技能位）")
    ap.add_argument("--opencode", action="store_true",
                    help="接入 OpenCode 宿主：建 ~/.config/opencode/plugins/agentqa-gate 联接（技能走 ~/.claude/skills 兼容源，无需另接）")
    ap.add_argument("--auto", action="store_true",
                    help="宿主自检：按 ~/.workbuddy ~/.claude ~/.codex ~/.codebuddy 等是否存在自动启用对应接线档")
    ap.add_argument("--adopt-existing", action="store_true",
                    help="--repair 时收编联接位上的实体目录（内容与本体重合才收编：先备份再改联接；有差异拒绝）")
    ap.add_argument("--rename", nargs=2, metavar=("旧名", "新名"))
    ap.add_argument("--dry-run", action="store_true",
                    help="配合 --rename：仅打印改名计划（摘/建联接、改写配置），不落盘")
    a = ap.parse_args()
    if a.rename:
        sys.exit(rename(*a.rename, dry_run=a.dry_run))
    if a.auto:
        hosts = detected_hosts()
        print("[auto] 宿主自检：" + ("、".join(k for k, v in hosts.items() if v) or "未发现已知宿主"))
        print_host_capabilities()
        a.workbuddy = a.workbuddy or hosts["workbuddy"]
        a.claude = a.claude or hosts["claude"]
        a.codex = a.codex or hosts["codex"]
        a.codebuddy = a.codebuddy or hosts["codebuddy"]
        a.opencode = a.opencode or hosts.get("opencode", False)
    zcode = not a.no_zcode
    if a.repair:
        sys.exit(repair(a.workbuddy, a.claude, a.codex, a.codebuddy, zcode, a.adopt_existing, a.claude_hooks,
                        a.opencode))
    sys.exit(status(a.workbuddy, a.claude, a.codex, a.codebuddy, zcode, a.opencode))


if __name__ == "__main__":
    main()

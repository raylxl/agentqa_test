# -*- coding: utf-8 -*-
"""agent_paths.py — 唯一路径解析入口（2026-12-02 立 · 路径写死/配置发现统一）

解析顺序（所有脚本/技能一律按此，禁各自另设）：
  1. 环境变量 AGENT_COMPANY_CONFIG 指定的配置文件
  2. 从调用点逐级上溯：<dir>/公司包/agent-company.json → <dir>/agent-company.json → <dir>/.zcode/agent-company.json
  3. 包根同级的 */agent-company.json（目录改名免疫）
  4. 找不到 → 返回空配置（技能按通用模式降级，脚本须明确报错，禁静默猜）

机器级覆盖：与配置文件同目录的 agent-company.local.json（或 AGENT_COMPANY_LOCAL 指定）——
只覆盖 paths / 路径迁移别名 等字典键，用于"同一份正本、不同机器不同目录"，不改共享配置。

路径取值：paths.<键> → 路径迁移别名换算 → 展开 {paths.X} 占位符与 ~/$ENV。

用法：
  python agent_paths.py --doctor [--strict] [--json]   # 逐项打印解析值/来源/可达性
  python agent_paths.py --get 用例文件                  # 打印单个路径
  python agent_paths.py --config                        # 打印实际使用的配置路径
"""
import argparse
import json
import os
import sys
from pathlib import Path

TOOLS_DIR = Path(__file__).resolve().parent
PACK_ROOT = TOOLS_DIR.parents[1]          # tools → Agent本体 → agentqa_test
CONFIG_NAME = "agent-company.json"
LOCAL_NAME = "agent-company.local.json"

_CACHE = None


def _norm(p):
    return str(p).replace("\\", "/").rstrip("/")


def _registry_root():
    try:
        reg = json.loads((Path.home() / ".testagent_deploy.json").read_text(encoding="utf-8"))
        r = Path(str(reg.get("root", ""))).expanduser()
        if str(r) and r.is_dir():
            return r.resolve()
    except Exception:
        pass
    return None


def workspace_root():
    """工作区根：AGENT_WORKSPACE → 包根父目录（agentqa_test 布局）→ 上溯 marker → 部署登记。"""
    env = os.environ.get("AGENT_WORKSPACE")
    if env:
        p = Path(env).expanduser()
        if p.is_dir():
            return p.resolve()
    if PACK_ROOT.name == "agentqa_test":
        return PACK_ROOT.parent
    for p in [PACK_ROOT, *PACK_ROOT.parents]:
        if (p / "agentqa_test").is_dir() or (p / ".zcode").is_dir():
            return p
    reg = _registry_root()
    return reg if reg else PACK_ROOT.parent


def _candidate_configs(start=None):
    out = []
    env = os.environ.get("AGENT_COMPANY_CONFIG")
    if env:
        out.append(Path(env).expanduser())
    d = Path(start).resolve() if start else TOOLS_DIR
    for p in [d, *d.parents]:
        for rel in (f"公司包/{CONFIG_NAME}", CONFIG_NAME, f".zcode/{CONFIG_NAME}"):
            c = p / rel
            if c.is_file():
                out.append(c)
        if p == PACK_ROOT.parent:
            break
    try:
        out.extend(sorted(PACK_ROOT.glob(f"*/{CONFIG_NAME}")))
    except OSError:
        pass
    seen, uniq = set(), []
    for c in out:
        try:
            k = str(c.resolve())
        except OSError:
            k = str(c)
        if k not in seen:
            seen.add(k)
            uniq.append(c)
    return uniq


def _merge(base, override):
    for k, v in (override or {}).items():
        if isinstance(v, dict) and isinstance(base.get(k), dict):
            m = dict(base[k])
            m.update(v)
            base[k] = m
        else:
            base[k] = v
    return base


def load_config(path=None):
    """返回 (config_dict, config_path, local_path)；找不到配置返回 ({}, None, None)。"""
    cfg_path = Path(path).expanduser() if path else next(
        (c for c in _candidate_configs() if c.is_file()), None)
    if not cfg_path or not cfg_path.is_file():
        return {}, None, None
    try:
        cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
    except Exception:
        return {}, cfg_path, None
    local = os.environ.get("AGENT_COMPANY_LOCAL")
    local_path = Path(local).expanduser() if local else cfg_path.with_name(LOCAL_NAME)
    if local_path.is_file():
        try:
            cfg = _merge(cfg, json.loads(local_path.read_text(encoding="utf-8")))
        except Exception:
            pass
    return cfg, cfg_path, (local_path if local_path.is_file() else None)


def config(force=False):
    global _CACHE
    if force or _CACHE is None:
        _CACHE = load_config()
    return _CACHE[0]


def config_path():
    global _CACHE
    if _CACHE is None:
        _CACHE = load_config()
    return _CACHE[1]


def local_path():
    global _CACHE
    if _CACHE is None:
        _CACHE = load_config()
    return _CACHE[2]


def _expand(value, depth=0):
    """展开路径值里的 {paths.X} 与 ~/$ENV（最多 5 层，防循环）。"""
    if not isinstance(value, str):
        return value
    s = os.path.expandvars(os.path.expanduser(value))
    if depth < 5:
        cfg = config()
        paths = cfg.get("paths") or {}
        for k, v in paths.items():
            if isinstance(v, str):
                s = s.replace("{paths.%s}" % k, v)
        if "{" in s and "}" in s:
            return _expand(s, depth + 1)
    return s


def resolve(name, must_exist=False):
    """解析 paths.<name>：配置值 → 迁移别名 → 占位符/环境变量 → Path。"""
    cfg = config()
    raw = (cfg.get("paths") or {}).get(name)
    if raw is None:
        raise KeyError(f"agent-company.json 缺 paths.{name}（配置={config_path()}）")
    alias = {_norm(k): v for k, v in (cfg.get("路径迁移别名") or {}).items()}
    val = alias.get(_norm(raw), raw)
    s = _expand(val)
    p = Path(s)
    if not p.is_absolute():
        p = (PACK_ROOT / p).resolve()
    if must_exist and not p.exists():
        raise FileNotFoundError(f"paths.{name} 不可达：{p}（配置={config_path()}）")
    return p


def resolve_str(name, must_exist=False):
    return str(resolve(name, must_exist=must_exist))


def doctor(strict=False, as_json=False):
    cfg, cp, lp = load_config()
    ws = workspace_root()
    reg = _registry_root()
    rows = []
    missing = 0
    local_keys = set()
    if lp:
        try:
            local_keys = set(json.loads(lp.read_text(encoding="utf-8")).get("paths", {}).keys())
        except Exception:
            pass
    for k, raw in (cfg.get("paths") or {}).items():
        try:
            p = resolve(k)
            ok = p.exists()
            shown = str(p)
        except Exception as e:
            shown, ok = f"<解析失败: {e}>", False
        if not ok:
            missing += 1
        rows.append({"key": k, "raw": raw, "resolved": shown, "exists": ok,
                     "source": "local" if k in local_keys else "config"})
    info = {
        "pack_root": str(PACK_ROOT),
        "workspace": str(ws),
        "config": str(cp) if cp else None,
        "local_override": str(lp) if lp else None,
        "deploy_registry": str(Path.home() / ".testagent_deploy.json") if reg else None,
        "paths": rows,
        "missing": missing,
    }
    if as_json:
        print(json.dumps(info, ensure_ascii=False, indent=2))
    else:
        print("=== agent_paths doctor ===")
        print(f"  包根：{info['pack_root']}")
        print(f"  工作区：{info['workspace']}")
        print(f"  配置：{info['config'] or '（未找到，技能将降级通用模式）'}")
        print(f"  机器覆盖：{info['local_override'] or '（无）'}")
        print(f"  部署登记：{info['deploy_registry'] or '（无；发起机正本布局=正常）'}")
        for r in rows:
            mark = "OK " if r["exists"] else "红 "
            print(f"  [{mark}] {r['key']:<10} {r['resolved']}  ({r['source']})")
        print(f"  共 {len(rows)} 项，不可达 {missing} 项")
    if strict and (missing or not cp):
        return 1
    return 0


def main():
    ap = argparse.ArgumentParser(description="统一路径解析（配置发现/覆盖/doctor）")
    ap.add_argument("--doctor", action="store_true", help="打印全部路径解析结果")
    ap.add_argument("--strict", action="store_true", help="与 --doctor 连用：有不可达项/无配置则 exit 1")
    ap.add_argument("--json", action="store_true", help="与 --doctor 连用：JSON 输出")
    ap.add_argument("--get", metavar="KEY", help="打印 paths.<KEY>")
    ap.add_argument("--config", action="store_true", help="打印实际使用的配置文件路径")
    a = ap.parse_args()
    if a.get:
        try:
            print(resolve_str(a.get, must_exist=True))
        except Exception as e:
            print(f"[红] {e}", file=sys.stderr)
            return 1
        return 0
    if a.config:
        print(config_path() or "")
        return 0 if config_path() else 1
    return doctor(strict=a.strict, as_json=a.json)


if __name__ == "__main__":
    sys.exit(main())

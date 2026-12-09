# -*- coding: utf-8 -*-
"""secrets_audit.py — 源码树凭证明文审计（2026-12-08 立）

背景：2026-12-08 体检发现 `dist/_禁发归档`、`_backup_20261202_cred` 与若干一次性脚本仍有明文口令；
此前只有 `package_audit.py` 审最终 ZIP，源码树没有常设闸。本工具补上：
- 真实凭证值：从 `公司包/agent-secrets.json` 的敏感字段（pass/token/secret/key/credential/session）提取；
- 通用密钥形态：API key / PEM 私钥 / JWT / 带密 DB URL / AWS / GitHub token / 硬编码 password；
- 公司模式：`公司包/secret_patterns.json`（只放正则，不放真值）可选加载。

用法：
  python secrets_audit.py                 # 扫默认根（agentqa_test / jt_chrome / _归档区）
  python secrets_audit.py --check         # 红即 exit 1
  python secrets_audit.py --root <绝对路径>   # 覆盖根（可多次）
  python secrets_audit.py --json
  python secrets_audit.py --selftest
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import agent_paths  # noqa: E402

TEXT_EXT = {
    ".py", ".js", ".cjs", ".mjs", ".json", ".jsonl", ".md", ".txt", ".ps1", ".sh",
    ".bat", ".command", ".toml", ".yaml", ".yml", ".ini", ".env", ".properties",
    ".log", ".out", ".cfg", ".conf",
}
TEXT_NAMES = {".env", "Dockerfile", "Makefile", "Procfile"}
SKIP_DIRS = {
    ".git", "node_modules", "__pycache__", ".playwright-cli", ".headless_profile",
    ".headless_r7", ".pytest_cache", ".mypy_cache",
}
# 执行产物/业务资产不是分发件：避免 2000+ 条日志 JWT 淹没有效告警
SKIP_PARTS = {
    "netlog", "apicap", "shots", "ego_shots", "run-results", "log", "logs",
    "tmp", "temp", "_exec_artifacts", "_git归档", "用例目录", "需求目录", "计时",
}
SKIP_SUFFIX = {".log", ".out", ".jsonl"}
# jt_chrome 只审登录/鉴权/配置类文件；run_*.js 等一次性执行脚本不当作分发件
AUTH_FILE = re.compile(r"(login|auth|secret|credential|config|env|sso)", re.I)
SKIP_PREFIX = (".chrome-cdp", "profile9336", "profile9335", "profile9334")
MAX_SIZE = 20 * 1024 * 1024

# 通用密钥形态（与 package_audit 的 SECRET_PATTERNS 同源，另补 JWT/DB URL/AWS/GitHub）
GENERIC = [
    ("api-key", re.compile(r"sk-[A-Za-z0-9]{16,}")),
    ("pem-private-key", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----")),
    ("jwt", re.compile(r"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}")),
    ("db-url", re.compile(r"(?i)\b(?:mysql|postgres(?:ql)?|mongodb(?:\+srv)?|redis)://[^:\s/@]+:[^@\s/]+@")),
    ("aws-access-key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("github-token", re.compile(r"\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b")),
    ("hard-token", re.compile(r"(?i)(?:token|session(?:id)?)[\"']?\s*[:=]\s*[\"'][A-Za-z0-9._-]{24,}[\"']")),
    ("hard-password", re.compile(r"(?i)(?:password|passwd|pwd|pass)[\"']?\s*[:=]\s*[\"'][^\"'${}\s]{6,}[\"']")),
]
PLACEHOLDER = re.compile(
    r"(?i)(?:\*{3,}|x{4,}|your[-_]|<[^>]+>|\$\{[^}]+\}|\.\.\.|REDACTED|example|placeholder|changeme)"
)
# `pass ? 'PASS' : 'BLOCKED'` / `const PASS = 'TEST_PASS_...'` 这类状态/测试常量不是密码
STATUS_VALUE = re.compile(
    r"['\"](?:PASS|FAIL|BLOCKED|NOT_EXECUTED|SKIP|OBSERVE|PARTIAL|UNCERTAIN|ERROR|INVESTIGATE|TEST_[A-Z0-9_]+)(?:[-(][^'\"]*)?['\"]\s*$"
)
SENSITIVE_KEY = re.compile(r"(?i)(pass|pwd|secret|token|key|credential|session)")


def _company_root() -> Path | None:
    cp = agent_paths.config_path()
    return cp.parent if cp else None


def _company_patterns() -> list[tuple[str, re.Pattern]]:
    """公司层模式：只放正则，不放真值；文件不存在则跳过。"""
    root = _company_root()
    if not root:
        return []
    p = root / "secret_patterns.json"
    if not p.is_file():
        return []
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
    except Exception as exc:  # noqa: BLE001
        print(f"[WARN] 公司模式文件解析失败：{p}：{exc}", file=sys.stderr)
        return []
    out = []
    for item in data.get("patterns", []):
        try:
            out.append((str(item["rule"]), re.compile(str(item["regex"]))))
        except Exception as exc:  # noqa: BLE001
            print(f"[WARN] 公司模式无效：{item}：{exc}", file=sys.stderr)
    return out


def _allow_entries() -> list[dict]:
    root = _company_root()
    if not root:
        return []
    p = root / "secret_patterns.json"
    if not p.is_file():
        return []
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return []
    return [x for x in data.get("allow", []) if isinstance(x, dict) and x.get("path")]


def _secret_values() -> list[str]:
    """从 agent-secrets.json 提取真正敏感的值（排除 user/host/display/database/note）。"""
    p = Path(str(agent_paths.resolve("凭证文件")))
    if not p.is_file():
        return []
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return []
    vals: list[str] = []

    def walk(x, key=""):
        if isinstance(x, dict):
            for k, v in x.items():
                if not str(k).startswith("_"):
                    walk(v, str(k))
        elif isinstance(x, list):
            for v in x:
                walk(v, key)
        elif isinstance(x, str) and SENSITIVE_KEY.search(key) and len(x) >= 6:
            vals.append(x)

    walk(data)
    return sorted(set(vals), key=len, reverse=True)


def _norm(path: Path, base: Path) -> str:
    try:
        return str(path.relative_to(base)).replace("\\", "/")
    except ValueError:
        return str(path).replace("\\", "/")


def _allowed(rel: str, rule: str, allow: list[dict]) -> bool:
    for item in allow:
        p = str(item.get("path", "")).replace("\\", "/")
        if rel == p or rel.endswith("/" + p):
            if not item.get("rule") or item.get("rule") == rule:
                return True
    return False


def _iter_files(root: Path, skip: set[str]):
    for dp, dn, fn in os.walk(root):
        dn[:] = [d for d in dn if d not in SKIP_DIRS and d not in SKIP_PARTS and not d.startswith(SKIP_PREFIX)]
        for name in fn:
            p = Path(dp) / name
            ext = p.suffix.lower()
            if ext not in TEXT_EXT and name not in TEXT_NAMES:
                continue
            if ext in SKIP_SUFFIX:
                continue
            if root.name == "jt_chrome" and not AUTH_FILE.search(name):
                continue
            try:
                if p.stat().st_size > MAX_SIZE:
                    continue
            except OSError:
                continue
            try:
                raw = p.read_bytes()
            except OSError:
                continue
            if b"\x00" in raw[:4096]:
                continue
            try:
                text = raw.decode("utf-8")
            except UnicodeDecodeError:
                try:
                    text = raw.decode("gbk")
                except UnicodeDecodeError:
                    continue
            yield p, text


def _preview(s: str) -> str:
    s = s.replace("\r", "").replace("\n", " ")
    return (s[:2] + "***") if len(s) > 2 else "***"


def scan(roots: list[Path], allow_extra: list[dict] | None = None) -> list[dict]:
    secrets = _secret_values()
    patterns = GENERIC + _company_patterns()
    allow = _allow_entries() + (allow_extra or [])
    reds: list[dict] = []
    seen: set[tuple[str, str, int]] = set()
    for root in roots:
        if not root.is_dir():
            continue
        for p, text in _iter_files(root, set()):
            rel = _norm(p, agent_paths.workspace_root())
            if rel.endswith(("agent-secrets.json", "secret_patterns.json", "secrets_audit.py")):
                continue
            lines = text.splitlines()
            # 1) 真实凭证值
            for val in secrets:
                if val not in text:
                    continue
                for i, line in enumerate(lines, 1):
                    if val in line:
                        key = ("known-secret", rel, i)
                        if key in seen or _allowed(rel, "known-secret", allow):
                            continue
                        seen.add(key)
                        reds.append({"rule": "known-secret", "file": rel, "line": i, "preview": _preview(val)})
                        break
            # 2) 通用/公司形态
            for rule, pat in patterns:
                if _allowed(rel, rule, allow):
                    continue
                for m in pat.finditer(text):
                    token = m.group(0)
                    if PLACEHOLDER.search(token) or STATUS_VALUE.search(token):
                        continue
                    line_no = text.count("\n", 0, m.start()) + 1
                    key = (rule, rel, line_no)
                    if key in seen:
                        continue
                    seen.add(key)
                    reds.append({"rule": rule, "file": rel, "line": line_no, "preview": _preview(token)})
    return sorted(reds, key=lambda x: (x["file"], x["line"], x["rule"]))


def _selftest() -> int:
    cases = [
        ("hard-password", "pass" + "word='S3cr3t!Value'"),
        ("jwt", "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop"),
        ("db-url", "mysql://user:Pa55w0rd@10.0.0.8:3306/db"),
    ]
    ok = 0
    for rule, text in cases:
        hit = any(r == rule and p.search(text) and not PLACEHOLDER.search(text) for r, p in GENERIC)
        print(f"{'PASS' if hit else 'FAIL'}  {rule}")
        ok += int(hit)
    # 占位符必须放过
    placeholder = "password='your-password'"
    if not any(p.search(placeholder) and not PLACEHOLDER.search(placeholder) for _, p in GENERIC):
        print("PASS  placeholder-skip")
        ok += 1
    else:
        print("FAIL  placeholder-skip")
    print(f"SELFTEST {ok}/{len(cases) + 1}")
    return 0 if ok == len(cases) + 1 else 1


def main(argv=None) -> int:
    global MAX_SIZE
    ap = argparse.ArgumentParser(prog="secrets_audit", description="源码树凭证明文审计")
    ap.add_argument("--check", action="store_true", help="红即 exit 1")
    ap.add_argument("--root", action="append", default=[], help="扫描根（可多次）")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    ap.add_argument("--distribution", action="store_true", help="只扫可分发源（agentqa_test），不扫 jt_chrome/_归档区")
    ap.add_argument("--max-size", type=int, default=MAX_SIZE)
    a = ap.parse_args(argv)
    if a.selftest:
        return _selftest()
    MAX_SIZE = a.max_size
    if a.distribution:
        roots = [agent_paths.workspace_root() / "agentqa_test"]
    elif a.root:
        roots = [Path(x) for x in a.root]
    else:
        roots = [
            agent_paths.workspace_root() / "agentqa_test",
            agent_paths.workspace_root() / "jt_chrome",
            agent_paths.workspace_root() / "_归档区",
        ]
    reds = scan([r for r in roots if r.is_dir()])
    if a.json:
        print(json.dumps({"red": reds, "count": len(reds)}, ensure_ascii=False, indent=2))
    else:
        print("源码树凭证明文审计")
        for r in reds:
            print(f"  RED  [{r['rule']}] {r['file']}:{r['line']}  {r['preview']}")
        print(f"  结论：{len(reds)} 处明文" if reds else "  结论：未发现明文凭证")
    return 1 if (a.check and reds) else 0


if __name__ == "__main__":
    sys.exit(main())

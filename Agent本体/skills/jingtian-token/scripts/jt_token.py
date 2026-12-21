# -*- coding: utf-8 -*-
"""鲸天测试环境 token 获取器（纯 HTTP 优先 · 无头兜底 · 绝不启动本地浏览器）

设计铁律（用户 2026-12-10 拍板）：
  1. 访问测试环境默认用【登录接口】拿 token，不启动本地 Chrome 实例。
  2. 只有用户明确要求时才用有头浏览器；本脚本所有浏览器路径一律 headless=True。

token 四级来源（按序降级）：
  L1 缓存  .jt_token.txt 未过期（预留 2h 余量）→ 直接用
  L0 登录  POST /uas/auth/loginWithAccount（纯 HTTP 账密直换 JWT）→ 落缓存
          ★ 2026-12-11 新增：这是**唯一不依赖任何种子 token** 的通道。
             L2 changeTenant 必须先有一个没过期的旧 token 当种子，种子过期就死锁；
             L0 用固定测试账号账密直换，永远可用。**首选续期通道**。
  L2 续期  POST /uas/auth/changeTenant（纯 HTTP，重新签发 7 天 JWT）→ 落缓存
          ※ 前置：需要一个还没过期的旧 token 作种子（种子来源见 L0/L3）
  L3 引导  Playwright launchPersistentContext(headless=True) 复用登录态 profile
          → 读 localStorage['MICRO_APP_MAIN_TOKEN_KEY'] → 落缓存

SSO 冷登录接口（凭证已备，待 SSO 放开静态密码后即可启用，不必再走浏览器）：
  POST http://gateway-ll.test.ztoeco.com/uas/auth/loginWithBox
       body {"platformCode":"ZTOCC_PLATFORM_001","code":"<SSO授权code>"}  → data.token
  （code 由 https://sso.test.ztoeco.com/oauth2/authorize?appid=ztflTlzLmlXIGT4tbWpzO6Bw
    &redirect_uri=...&response_type=code&scope=userinfo,userprofile,user_id,usercontact 回调带回）

用法：
  python jt_token.py                    # 取 token（自动降级），打印到 stdout
  python jt_token.py --json             # 输出 JSON {token, exp_ms, days_left, source, uid, mobile}
  python jt_token.py --refresh          # 强制走 changeTenant 续期
  python jt_token.py --bootstrap        # 强制走无头浏览器引导
  python jt_token.py --selftest         # 解码缓存 token 并校验有效期，不联网
模块：
  from jt_token import get_token
  tk = get_token()                      # str
  st = get_token_status()               # dict
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))

# ── 环境常量（测试环境，全程 http；出现 https 即异常） ─────────────────────
GW = "http://gateway-ll.test.ztoeco.com"
JT = "http://jt-ll.test.ztoeco.com"
PLATFORM_CODE = "ZTOCC_PLATFORM_001"
TOKEN_KEY = "MICRO_APP_MAIN_TOKEN_KEY"

DEFAULT_TENANT_ID = 1  # 冷链快运（总部），回切首选

# ── L0 账密直换（2026-12-11 立）：唯一不依赖种子 token 的通道 ──────────────
# 400 接口二期造数时实证：changeTenant 必须有未过期种子，种子过期即 L2 全废；
# 而 loginWithAccount 只需固定测试账号账密即可换出完整 7 天 JWT，全程零浏览器。
# 注意 platformCode 用的是 **PL1000033**（登录接口口径），不是业务头的 ZTOCC_PLATFORM_001；
# appId 固定 90020。
#
# 【凭证外置 2026-12-11】账号口令不再硬编码（入 git 前必清）。
# 取值优先级：①环境变量 ②credentials.json（同目录，.gitignore 排除）
#             ③agent-company.local.json 的 jingtian_token 段
# 未配置时不猜测、不兜底，直接报错并给出配置指引。
_LOGIN_TPL = {
    "platformCode": "PL1000033",
    "appId": "90020",
    "code": "",
}
_CRED_KEYS = ("userName", "loginMobile", "password")


def _load_login_account() -> dict:
    """解析测试账号凭证。三级来源，全部缺失则返回空 dict（调用方报错）。"""
    # ① 环境变量
    env_user = os.environ.get("JT_LOGIN_MOBILE", "").strip()
    env_pwd = os.environ.get("JT_LOGIN_PASSWORD", "").strip()
    if env_user and env_pwd:
        d = dict(_LOGIN_TPL)
        d["userName"] = env_user
        d["loginMobile"] = env_user
        d["password"] = env_pwd
        return d

    # ② 同目录 credentials.json
    here = os.path.dirname(os.path.abspath(__file__))
    for cand in (os.path.join(here, "credentials.json"),
                 os.path.join(os.path.dirname(here), "credentials.json")):
        if os.path.isfile(cand):
            try:
                with open(cand, encoding="utf-8") as f:
                    raw = json.load(f)
                src = raw.get("login_account") or raw
                if all(src.get(k) for k in _CRED_KEYS):
                    d = dict(_LOGIN_TPL)
                    d.update({k: src[k] for k in _CRED_KEYS})
                    return d
            except Exception as e:
                log("credentials.json 解析失败：%s" % e)

    # ③ agent-company.local.json 的 jingtian_token 段
    for cand in (
        os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..",
                     "agent-company.local.json"),
        os.path.join(os.getcwd(), "agent-company.local.json"),
        os.path.join(os.getcwd(), ".zcode", "agent-company.local.json"),
    ):
        cand = os.path.normpath(cand)
        if os.path.isfile(cand):
            try:
                with open(cand, encoding="utf-8") as f:
                    cfg = json.load(f)
                src = cfg.get("jingtian_token") or {}
                if all(src.get(k) for k in _CRED_KEYS):
                    d = dict(_LOGIN_TPL)
                    d.update({k: src[k] for k in _CRED_KEYS})
                    return d
            except Exception:
                pass
    return {}


_CRED_HINT = """\
未找到鲸天测试账号凭证。请用以下任一方式提供（凭证不入 git）：

  ① 环境变量（推荐 CI/临时使用）
     export JT_LOGIN_MOBILE=<手机号>
     export JT_LOGIN_PASSWORD=<口令>

  ② 凭证文件（推荐本地固定使用，已被 .gitignore 排除）
     把 credentials.example.json 复制为 credentials.json 放在本脚本同目录，
     填入 userName / loginMobile / password 三项。

  ③ agent-company.local.json 加一段：
     {"jingtian_token": {"userName": "...", "loginMobile": "...", "password": "..."}}
"""

# 缓存候选路径：先技能目录，再历史可用位置（只读兜底，找到即复制到技能目录）
CACHE = os.path.join(HERE, ".jt_token.txt")
SEED_CANDIDATES = [
    os.path.join(HERE, ".jt_token.txt"),
    "D:/交付物/_tmp_pdf/.jt_token.txt",
    "D:/交付物/压测/菜鸟PDD压测_20261210/fresh_token.txt",
]

# 无头浏览器引导用的登录态 profile（persistent context，已含鲸天 SSO 登录态）
PROFILE_CANDIDATES = [
    "D:/交付物/鲸天测试工作区/.chrome-cdp",
]

MARGIN_MS = 2 * 3600 * 1000  # 过期预留 2 小时


# ── JWT 解析 ─────────────────────────────────────────────────────────────
def decode_jwt(tk: str) -> dict:
    """不验签，只读 payload（mobile/uid/expire_time）。"""
    try:
        p = tk.strip().split(".")[1]
        p += "=" * (-len(p) % 4)
        return json.loads(base64.urlsafe_b64decode(p))
    except Exception:
        return {}


def days_left(exp_ms: int) -> float:
    return round((exp_ms - time.time() * 1000) / 86400000.0, 2)


# ── 缓存读写 ─────────────────────────────────────────────────────────────
def _read_cache() -> str:
    for f in SEED_CANDIDATES:
        try:
            if os.path.isfile(f):
                tk = open(f, encoding="utf-8").read().strip()
                if tk.count(".") == 2:
                    return tk
        except Exception:
            pass
    return ""


def _write_cache(tk: str) -> None:
    try:
        os.makedirs(HERE, exist_ok=True)
        with open(CACHE, "w", encoding="utf-8") as f:
            f.write(tk)
    except Exception as e:  # noqa: BLE001
        log("WARN 缓存写入失败: %r" % (e,))


def _fresh(tk: str) -> bool:
    exp = decode_jwt(tk).get("expire_time", 0)
    return bool(exp and exp - MARGIN_MS > time.time() * 1000)


# ── HTTP 层 ─────────────────────────────────────────────────────────────
def _post(url: str, body: dict, headers: dict, timeout: int = 20):
    data = json.dumps(body, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=data, method="POST", headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")
    except Exception as e:  # noqa: BLE001
        return -1, "EXC: %r" % (e,)


def biz_headers(token: str) -> dict:
    """鲸天业务请求头四件（照抄页面现行请求）。"""
    return {
        "Content-Type": "application/json",
        "Authorization": token,
        "authtoken": token,
        "PlatformCode": PLATFORM_CODE,
        "client-Type": "pc",
    }


# ── L0：账密直换（唯一不依赖种子 token 的通道） ────────────────────────
def login_with_account() -> str:
    """用固定测试账号账密直换完整 JWT。不需要任何种子 token。

    2026-12-11 立：L2 changeTenant 必须先有一个没过期的旧 token 当种子，
    种子过期就死锁；本通道用固定账密直换，**永远可用**，应作为首选续期路径。
    """
    account = _load_login_account()
    if not account:
        log(_CRED_HINT)
        return ""
    body = dict(account)
    body["t"] = int(time.time() * 1000)
    http, raw = _post(GW + "/uas/auth/loginWithAccount", body,
                      {"Content-Type": "application/json"})
    try:
        j = json.loads(raw)
    except Exception:
        log("loginWithAccount 返回非 JSON HTTP=%s %s" % (http, raw[:160]))
        return ""
    if str(j.get("code")) != "200":
        log("loginWithAccount 失败 HTTP=%s code=%s msg=%s"
            % (http, j.get("code"), j.get("msg") or j.get("message")))
        return ""
    # 登录接口返回结构：{"data": {"token": "..."}}
    tk = (j.get("data") or {}).get("token") or ""
    if not tk:
        log("loginWithAccount 未返回 token：%s" % raw[:200])
        return ""
    # 登录拿到的 token 是「未切租户」的，再走一次 changeTenant 切到冷链快运，
    # 这样业务接口的 tenantId 才正确（否则部分接口按默认租户返回空）。
    switched = refresh_via_change_tenant(tk)
    if switched:
        log("loginWithAccount 成功 + changeTenant 切租户成功")
        return switched
    log("loginWithAccount 成功（changeTenant 未成功，直接用登录 token）")
    return tk


# ── L2：changeTenant 纯 HTTP 续期 ────────────────────────────────────────
def refresh_via_change_tenant(seed: str, tenant_id: int = DEFAULT_TENANT_ID) -> str:
    """用未过期种子 token 调 changeTenant，拿重新签发的 7 天 token。"""
    if not seed:
        log("SKIP changeTenant：无种子 token")
        return ""
    http, raw = _post(
        GW + "/uas/auth/changeTenant",
        {"platformCode": PLATFORM_CODE, "tenantId": tenant_id},
        biz_headers(seed),
    )
    try:
        j = json.loads(raw)
    except Exception:
        log("changeTenant 返回非 JSON HTTP=%s %s" % (http, raw[:160]))
        return ""
    if str(j.get("code")) != "200":
        log("changeTenant 失败 HTTP=%s code=%s msg=%s"
            % (http, j.get("code"), j.get("msg") or j.get("message")))
        return ""
    tk = (j.get("data") or {}).get("token") or ""
    if tk:
        log("changeTenant 续期成功 → %s" % json.dumps(decode_jwt(tk), ensure_ascii=False))
    return tk


# ── L3：无头浏览器引导（复用登录态 profile，绝不启动本地浏览器） ─────────
def bootstrap_via_headless_pw(timeout_s: int = 120) -> str:
    """Playwright launchPersistentContext(headless=True) 读 localStorage token。

    绝不调用有头模式；绝不 taskkill 用户 Chrome。
    """
    js = os.path.join(HERE, "_bootstrap_token.js")
    if not os.path.isfile(js):
        log("SKIP 引导：缺 _bootstrap_token.js")
        return ""
    try:
        p = subprocess.run(
            ["node", js],
            capture_output=True, text=True, timeout=timeout_s, cwd=HERE,
        )
    except Exception as e:  # noqa: BLE001
        log("引导执行异常: %r" % (e,))
        return ""
    out = (p.stdout or "").strip()
    for line in out.splitlines():
        if line.startswith("TOKEN:"):
            tk = line[6:].strip()
            log("无头引导成功 len=%d" % len(tk))
            return tk
    log("无头引导未取到 token（exit=%s）stdout=%s stderr=%s"
        % (p.returncode, out[-400:], (p.stderr or "")[-400:]))
    return ""


# ── 主入口 ──────────────────────────────────────────────────────────────
def get_token_status(force_refresh: bool = False, force_bootstrap: bool = False) -> dict:
    tk, source = "", ""

    # L1 缓存
    if not (force_refresh or force_bootstrap):
        tk = _read_cache()
        if tk and _fresh(tk):
            source = "cache"
            log("L1 缓存命中 %s" % json.dumps(decode_jwt(tk), ensure_ascii=False))

    # L2 changeTenant 续期（纯 HTTP，需种子）
    if not tk:
        seed = _read_cache()
        if seed:
            new = refresh_via_change_tenant(seed)
            if new:
                tk, source = new, "changeTenant"
                _write_cache(tk)

    # L0 账密直换（纯 HTTP，无需种子）★ 首选续期通道
    if not tk:
        new = login_with_account()
        if new:
            tk, source = new, "loginWithAccount"
            _write_cache(tk)

    # L3 无头浏览器引导
    if not tk:
        new = bootstrap_via_headless_pw()
        if new:
            tk, source = new, "headless-bootstrap"
            _write_cache(tk)

    if not tk:
        return {"ok": False, "error": "全部 token 来源失败（缓存/changeTenant/无头引导）"}

    d = decode_jwt(tk)
    return {
        "ok": True,
        "token": tk,
        "source": source,
        "uid": d.get("uid"),
        "mobile": d.get("mobile"),
        "exp_ms": d.get("expire_time"),
        "days_left": days_left(d.get("expire_time", 0)),
    }


def get_token(force_refresh: bool = False) -> str:
    st = get_token_status(force_refresh=force_refresh)
    if not st.get("ok"):
        raise RuntimeError(st.get("error"))
    return st["token"]


LOG_QUIET = False


def log(msg: str) -> None:
    if not LOG_QUIET:
        sys.stderr.write("[token] " + msg + "\n")


def main() -> int:
    ap = argparse.ArgumentParser(description="鲸天测试环境 token 获取器")
    ap.add_argument("--json", action="store_true", help="输出 JSON 状态")
    ap.add_argument("--refresh", action="store_true", help="强制 changeTenant 续期")
    ap.add_argument("--bootstrap", action="store_true", help="强制无头浏览器引导")
    ap.add_argument("--selftest", action="store_true", help="只解码缓存校验，不联网")
    ap.add_argument("--quiet", action="store_true")
    a = ap.parse_args()

    global LOG_QUIET
    LOG_QUIET = a.quiet

    if a.selftest:
        tk = _read_cache()
        if not tk:
            print("RESULT: no-cache")
            return 2
        d = decode_jwt(tk)
        print(json.dumps({
            "ok": _fresh(tk), "uid": d.get("uid"), "mobile": d.get("mobile"),
            "exp_ms": d.get("expire_time"), "days_left": days_left(d.get("expire_time", 0)),
        }, ensure_ascii=False, indent=1))
        print("RESULT: selftest-%s" % ("fresh" if _fresh(tk) else "stale"))
        return 0 if _fresh(tk) else 2

    st = get_token_status(force_refresh=a.refresh, force_bootstrap=a.bootstrap)
    if a.json:
        print(json.dumps(st, ensure_ascii=False, indent=1))
    elif st.get("ok"):
        print(st["token"])
    else:
        print("RESULT: failed " + st.get("error", ""), file=sys.stderr)
        return 1
    return 0 if st.get("ok") else 1


if __name__ == "__main__":
    sys.exit(main())

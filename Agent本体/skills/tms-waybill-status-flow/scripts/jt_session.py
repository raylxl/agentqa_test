# -*- coding: utf-8 -*-
"""鲸天会话通道：取 token + 按网点切组织（tms-waybill-status-flow 依赖）

为什么单独一个文件：造数必须「用寄件网点自己的账号」登录，
否则录单直接报 WAYBILL_ERROR_00000601「登录网点和寄件网点不一致」。
token 技能的默认账号是 总部测试账号（手机号见 credentials.json）（总部分配），没有 7890 等测试网点的组织权限。
所以本模块按「网点 → 账号」映射登录，并做 changeOrg 之后的状态校验。

账号来源（按序）：
  1. 环境变量 JT_ACCOUNTS（JSON 字符串：{"7890": {"user":"..","pass":".."}}）
  2. 同目录 accounts.json（本地文件，不入库）
  3. 内置兜底：读环境变量 JT_TEST_USER / JT_TEST_PASSWORD（测试账号，不写死在仓内）
"""
from __future__ import annotations

import json
import os

import requests

BASE = "http://gateway-ll.test.ztoeco.com"
PLATFORM = "ZTOCC_PLATFORM_001"
TENANT_ID = 1  # 冷链快运（总部），造数回切首选

HERE = os.path.dirname(os.path.abspath(__file__))
ACCOUNTS_FILE = os.path.join(HERE, "accounts.json")

# 测试账号不落仓：优先 JT_ACCOUNTS / accounts.json，兜底读环境变量（2026-12-17 脱敏）
_TEST_USER = os.environ.get("JT_TEST_USER", "")
_TEST_PASS = os.environ.get("JT_TEST_PASSWORD", "")
FALLBACK = {
    "_default": {"user": _TEST_USER, "pass": _TEST_PASS},
    "7890": {"user": _TEST_USER, "pass": _TEST_PASS},      # 阜阳一级网点（测试专用）
}


def _load_accounts():
    acc = dict(FALLBACK)
    env = os.environ.get("JT_ACCOUNTS", "").strip()
    if env:
        try:
            acc.update(json.loads(env))
            return acc
        except Exception:
            pass
    if os.path.exists(ACCOUNTS_FILE):
        try:
            acc.update(json.load(open(ACCOUNTS_FILE, encoding="utf-8")))
        except Exception:
            pass
    return acc


def account_for(org_code=None):
    """按网点取账号；没配专用账号就用 _default。"""
    acc = _load_accounts()
    key = str(org_code) if org_code else ""
    return acc.get(key) or acc.get("_default")


def login(user, password):
    """账密直换 JWT（loginWithAccount → changeTenant 拿冷链租户 token）。"""
    r = requests.post(BASE + "/uas/auth/loginWithAccount",
                      json={"userName": user, "password": password,
                            "platformCode": PLATFORM}, timeout=30)
    j = r.json()
    tk = (j.get("data") or {}).get("token")
    if not tk:
        raise RuntimeError(f"登录失败 user={user}: code={j.get('code')} msg={j.get('msg') or j.get('message')}")

    r2 = requests.post(BASE + "/uas/auth/changeTenant",
                       headers={"Content-Type": "application/json",
                                "Authorization": tk},
                       json={"tenantId": TENANT_ID, "platformCode": PLATFORM},
                       timeout=30)
    j2 = r2.json()
    tk2 = (j2.get("data") or {}).get("token")
    return tk2 or tk


def get_token_for_org(org_code=None):
    """取「有目标网点权限」的 token。"""
    a = account_for(org_code)
    return login(a["user"], a["pass"])


class Session:
    """带组织的会话：切组织失败会立刻抛错，避免后续录单报误导性错误。"""

    def __init__(self, org_code=None, token=None, operator=("315", "陆潇雷")):
        self.org_code = str(org_code) if org_code else None
        self.token = token or get_token_for_org(self.org_code)
        self.operator_no, self.operator_name = operator
        self.s = requests.Session()

    def hdr(self, data_source=False):
        h = {"Authorization": self.token, "Authtoken": self.token,
             "Content-Type": "application/json",
             "PlatformCode": PLATFORM, "client-Type": "pc"}
        if data_source:
            h["dataSource"] = "PC"
        return h

    def change_org(self, code, strict=True):
        r = self.s.post(BASE + f"/uas/auth/changeOrg/{code}",
                        headers=self.hdr(), json={}, timeout=30)
        try:
            j = r.json()
        except Exception:
            j = {"code": r.status_code, "message": r.text[:120]}
        ok = str(j.get("code")) == "200" and j.get("success") is not False
        if strict and not ok:
            raise RuntimeError(
                f"切组织失败 {code}: code={j.get('code')} "
                f"msg={j.get('message') or j.get('msg')}\n"
                f"  多半是该账号没有 {code} 网点权限，请在 accounts.json 配对应账号")
        if ok:
            self.org_code = str(code)
        return ok

    def current_org(self):
        r = self.s.post(BASE + "/uas/user/queryDetailInfo",
                        headers=self.hdr(), json={}, timeout=30)
        try:
            d = r.json().get("data") or {}
            return d.get("currentOrgName") or d.get("currentOrgCode")
        except Exception:
            return None

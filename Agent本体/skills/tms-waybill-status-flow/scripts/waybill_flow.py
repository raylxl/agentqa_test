# -*- coding: utf-8 -*-
"""鲸天运单状态流转库（tms-waybill-status-flow 核心引擎）

职责：给定运单，按路由逐节点推进扫描（收件→发件→到件→派件→签收），
      推进到任意目标状态，并回读真实状态做断言。

实测依据（jt-ll.test.ztoeco.com，2026-12-10 全链路跑通）：
  1. 路由节点不写死：从 /waybills/web/waybill/details 的
     detailRouteItem / allStaticRoutes.fullPathList 现取；
     发件扫描的「下一部门」= 当前节点在 fullPathList 中的下一个。
  2. 收件/发件/到件/派件/签收上传 五个接口**请求头必须带 dataSource: PC**，
     否则 code=30002「数据来源不能为空」。
  3. 到件扫描必须带 priorOrgCode（上一节点），缺了报错。
  4. 签收两步：signConfirmBatch（带图片对象）→ signDataUpload（带 s3 key），
     缺第二步状态不会到 600。
  5. 接口 code=200 ≠ 状态推进成功；断言必须回读
     ztocc_buss_waybill.ztocc_tms_waybill.waybill_current_status_code。

状态阶梯（实测）：
  90 已录单 → 110 已揽收(已收件) → 170 首一级发件 → 200 首中心到件
  → 260 首中心发件 → 300/1005 中转到件 → 400 末中心到件 → 460 末中心发件
  → 470 末一级到件 → 510 派件中 → 600 已签收
"""
from __future__ import annotations

import datetime
import json
import os
import re
import time

import requests

# ── 环境（测试环境，全程 http；出现 https 即异常） ──────────────────────
BASE = "http://gateway-ll.test.ztoeco.com"
PLATFORM = "ZTOCC_PLATFORM_001"

# ── 接口路径 ───────────────────────────────────────────────────────────────
P_SCAN_RECEIVE = "/operates-service/scanning/receive/uploadReceiveScan"
P_SCAN_SEND = "/operates-service/scanning/send/uploadSendScan"
P_SCAN_ARRIVE = "/operates-service/scanning/arrive/uploadArriveScan"
P_SCAN_DISPATCH = "/operates-service/scanning/dispatchScan/dispatchScanDataUpload"
P_SIGN_CONFIRM = "/operates-service/scanning/sign/signConfirmBatch"
P_SIGN_UPLOAD = "/operates-service/scanning/sign/signDataUpload"
P_DETAIL = "/waybills/web/waybill/details"
P_STATUS = "/waybills/web/waybill/common/checkWaybillStatus"
P_SAVE = "/waybills/web/waybill/save"
P_CHANGE_ORG = "/uas/auth/changeOrg/{code}"
P_DELETE = "/waybills/web/waybill/deleteByWaybillNo"

# ── 签收附图（测试环境常驻 s3 key） ─────────────────────────────────────
SIGN_PIC = "s3:M01:dfs1594621700010901505:8a3f7b8f63e4424fa38d052d008c3ab3.jpg"
SIGN_TEMP = "s3:M01:dfs1594621700010901505:2f6a3a998fbe4cfcbf90ba37d401780b.jpg"
SIGN_PIC_UI = "s3:wd01:dfs1594621700010901505:13041,2cc2214c4addfec0e6711989.jpg"
SIGN_TEMP_UI = "s3:wd01:dfs1594621700010901505:13039,2cc2214c4addfec1e383e9d5.jpg"

# ── 状态码 ─────────────────────────────────────────────────────────────────
ST_RECORD = 90
ST_RECEIVE = 110
ST_SEND1 = 170
ST_ARRIVE1 = 200
ST_SEND2 = 260
ST_TRANSIT = 300
ST_ARRIVE_LAST_CENTER = 400
ST_SEND_LAST_CENTER = 460
ST_ARRIVE_LAST = 470
ST_DISPATCH = 510
ST_SIGNED = 600

TRANSPORT_CODES = {200, 201, 210, 220, 250, 260, 300, 1005, 1015, 1030,
                   400, 401, 410, 450, 460}
STATUS_NAMES = {
    90: "已录单", 110: "已揽收", 170: "首一级发件", 180: "首一级发车",
    200: "首中心到件", 220: "首中心装车", 260: "首中心发件",
    300: "中转中心到件", 400: "末中心到件", 460: "末中心发件",
    470: "末一级到件", 500: "末二级已到件", 510: "派件中",
    600: "已签收", 601: "异常签收",
}

TARGETS = {
    "已录单": ("已录单", {ST_RECORD}),
    "已收件": ("已收件", {ST_RECEIVE}),
    "已揽收": ("已收件", {ST_RECEIVE}),
    "转运中": ("转运中", TRANSPORT_CODES),
    "派件中": ("派件中", {ST_DISPATCH}),
    "已签收": ("已签收", {ST_SIGNED}),
}


class FlowError(RuntimeError):
    """节点失败：带节点名与接口原文，便于判断是业务拒绝还是参数错。"""

    def __init__(self, step, detail):
        super().__init__(f"[{step}] {detail}")
        self.step = step
        self.detail = detail


class WaybillFlow:
    """单张运单的状态流转上下文。

    ::

        flow = WaybillFlow(token=get_token(), db=DbProbe(...))
        flow.prepare("800503xxxxxx")     # 拉路由、算节点、定位当前节点
        flow.to_status("派件中")          # 推进 + 回读断言
    """

    def __init__(self, token, db=None, operator=("315", "陆潇雷"),
                 timeout=120, verbose=True):
        self.token = token
        self.db = db
        self.operator_no, self.operator_name = operator
        self.timeout = timeout
        self.verbose = verbose
        self.session = requests.Session()
        self.waybill = None
        self.nodes = []
        self.detail = {}
        self.sub_no = 1
        self.cur_idx = 0
        self.org_code = None
        self.history = []

    # ── 基础 ──────────────────────────────────────────────────────────────
    def _hdr(self, data_source=True):
        h = {"Authorization": self.token, "Authtoken": self.token,
             "Content-Type": "application/json",
             "PlatformCode": PLATFORM, "client-Type": "pc"}
        if data_source:
            h["dataSource"] = "PC"
        return h

    def _log(self, msg):
        if self.verbose:
            print(msg)

    def _call(self, step, method, path, body=None, params=None,
              data_source=True, expect_ok=True):
        url = BASE + path
        if method == "GET":
            r = self.session.get(url, headers=self._hdr(data_source),
                                 params=params or {}, timeout=self.timeout)
        else:
            r = self.session.post(url, headers=self._hdr(data_source),
                                  json=body if body is not None else {},
                                  timeout=self.timeout)
        try:
            j = r.json()
        except Exception:
            raise FlowError(step, f"HTTP{r.status_code} 非 JSON: {r.text[:200]}")
        ok = str(j.get("code")) in ("200", "0") and j.get("success") is not False
        self.history.append({"step": step, "code": j.get("code"),
                             "msg": str(j.get("msg"))[:140]})
        self._log(f"  [{step}] code={j.get('code')} msg={str(j.get('msg'))[:120]}")
        if expect_ok and not ok:
            raise FlowError(step, f"code={j.get('code')} msg={j.get('msg')}")
        return j

    def post(self, step, path, body, data_source=True, expect_ok=True):
        return self._call(step, "POST", path, body=body,
                          data_source=data_source, expect_ok=expect_ok)

    def get(self, step, path, params, expect_ok=True):
        return self._call(step, "GET", path, params=params,
                          data_source=False, expect_ok=expect_ok)

    def change_org(self, code):
        """扫描按当前登录组织鉴权，切组织是每个扫描动作的前置。

        严格校验：切不过就直接抛错，不允许带着错组织继续录单/扫描
        （否则会得到 WAYBILL_ERROR_00000601 这类误导性报错）。
        """
        j = self.post("切换组织", P_CHANGE_ORG.format(code=code), {},
                      data_source=False, expect_ok=False)
        ok = str(j.get("code")) == "200"
        if not ok:
            # 接口偶发把错误放在 message 字段
            msg = j.get("msg") or j.get("message")
            raise FlowError(
                "切换组织",
                f"切到 {code} 失败 code={j.get('code')} msg={msg}；"
                f"通常是当前账号无该网点权限，请配对应账号")
        self.org_code = str(code)
        return code

    # ── 路由解析 ──────────────────────────────────────────────────────────
    def load_route(self, waybill_no=None):
        """从运单详情拉全链路节点，返回 [{'code','name'}]，首=寄件网点，末=派件网点。"""
        wb = waybill_no or self.waybill
        j = self.get("运单详情", P_DETAIL, {"waybillNo": wb})
        res = j.get("result") or {}
        self.detail = res

        for key in ("detailRouteItem", "allStaticRoutes"):
            node = res.get(key)
            if isinstance(node, str):
                try:
                    node = json.loads(node)
                except Exception:
                    continue
            if isinstance(node, dict):
                lst = node.get("fullPathList")
                if lst:
                    self.nodes = [{"code": x["code"], "name": x.get("name", "")}
                                  for x in lst if x.get("code")]
                    break

        if not self.nodes:
            for it in (res.get("costAndRouteList") or []):
                rm = (it or {}).get("routeMsg") or {}
                lst = rm.get("fullPathList")
                if lst:
                    self.nodes = [{"code": x["code"], "name": x.get("name", "")}
                                  for x in lst if x.get("code")]
                    break

        if not self.nodes:
            raise FlowError("路由解析", f"运单 {wb} 详情未返回 fullPathList，无法推导节点序列")

        sub = res.get("subWaybillInfo") or []
        if sub:
            m = re.search(r"(\d{4})$", str(sub[0]))
            if m:
                self.sub_no = int(m.group(1))

        self._log("  路由: " + " → ".join(f"{x['code']}({x['name']})" for x in self.nodes))
        return self.nodes

    def prepare(self, waybill_no):
        """载入运单、解析路由、定位当前节点。"""
        self.waybill = waybill_no
        self._log(f"### 运单 {waybill_no}")
        self.load_route()
        snap = self.snapshot()
        self.cur_idx = self._locate(snap.get("code"))
        self._log(f"  当前: {snap.get('status')}({snap.get('code')}) 推定节点={self.cur_idx}")
        return self

    # ── 状态回读 ──────────────────────────────────────────────────────────
    def snapshot(self):
        """回读真实状态。优先 DB（权威），无 DB 退化接口。"""
        if self.db is not None:
            s = self.db.snapshot(self.waybill)
            s.setdefault("status_name", STATUS_NAMES.get(s.get("code"), s.get("status")))
            return s
        j = self.get("状态查询", P_STATUS, {"waybillNo": self.waybill}, expect_ok=False)
        return {"status": None, "code": None, "raw": j, "status_name": j.get("msg")}

    def wait_status(self, codes, max_wait=45, poll=2):
        """轮询到命中目标码；超时返回最后一次快照（不抛错，由调用方判定）。"""
        t0 = time.time()
        snap = self.snapshot()
        while time.time() - t0 < max_wait:
            if snap.get("code") in codes:
                return snap
            time.sleep(poll)
            snap = self.snapshot()
        return snap

    def _locate(self, code):
        """按状态码推定当前停在哪个路由节点下标。"""
        if not code:
            return 0
        n = len(self.nodes)
        if code < ST_ARRIVE1:
            return 0
        if code < ST_ARRIVE_LAST_CENTER:
            return min(1, n - 1)
        if code < ST_ARRIVE_LAST:
            return max(n - 2, 0)
        return n - 1

    # ── 单步扫描 ──────────────────────────────────────────────────────────
    def scan_receive(self, idx=0):
        cur = self.nodes[idx]
        self.change_org(cur["code"])
        self.post("收件扫描", P_SCAN_RECEIVE, {
            "ewbNoList": [{"ewbNo": self.waybill, "subEwbNoNumber": self.sub_no,
                           "scanData": self.waybill}],
            "scanOperatorNo": self.operator_no, "scanOperatorName": self.operator_name,
            "receiveTemperature": 0, "currentOrgCode": cur["code"],
            "currentOrgName": cur["name"], "scanIp": ""})
        self.cur_idx = idx
        return self

    def scan_send(self, idx, next_idx=None):
        """发件扫描：下一部门 = 路由里的下一个节点。"""
        j = (idx + 1) if next_idx is None else next_idx
        if j >= len(self.nodes):
            raise FlowError("发件扫描", f"节点 {idx} 已是末节点，无下一部门")
        cur, nxt = self.nodes[idx], self.nodes[j]
        self.change_org(cur["code"])
        self.post(f"发件扫描 {cur['code']}→{nxt['code']}", P_SCAN_SEND, {
            "ewbNoList": [{
                "ewbNo": self.waybill, "scanData": self.waybill,
                "productTypeCode": "PRODUCT_JHD", "productTypeName": "鲸惠达",
                "temperatureRangeCode": "FREEZE", "temperatureRangeName": "冷冻",
                "routeNextOrgCode": nxt["code"], "routeNextOrgName": nxt["name"],
                "nextOrgCode": nxt["code"], "nextOrgName": nxt["name"],
                "orgCode": cur["code"], "orgName": cur["name"],
                "subEwbNoNumber": self.sub_no, "sendScanSwitch": 1,
                "stockCompleteFlag": True, "materialFlag": False,
                "materialsScanVO": None, "licensePlate": None, "driverName": None,
                "mobile": None, "scanOperatorName": self.operator_name,
                "scanOrgName": cur["name"], "totalActWeight": 1,
                "carrierCode": None, "carrierName": None,
                "scanOperatorNo": self.operator_no,
                "currentOrgCode": cur["code"], "currentOrgName": cur["name"],
                "scanWeight": "", "uploadStatus": "未上传"}],
            "scanOperatorNo": self.operator_no,
            "scanOperatorName": self.operator_name,
            "currentOrgCode": cur["code"], "currentOrgName": cur["name"],
            "scanIp": ""})
        self.cur_idx = j
        return self

    def scan_arrive(self, idx, prior_idx=None):
        """到件扫描：必须带上一机构 priorOrgCode。"""
        p = (idx - 1) if prior_idx is None else prior_idx
        if p < 0:
            raise FlowError("到件扫描", f"节点 {idx} 无上一机构")
        cur, prior = self.nodes[idx], self.nodes[p]
        self.change_org(cur["code"])
        self.post(f"到件扫描 @{cur['code']}", P_SCAN_ARRIVE, {
            "ewbNoList": [{"ewbNo": self.waybill, "subEwbNoNumber": self.sub_no,
                           "scanData": self.waybill,
                           "priorOrgCode": prior["code"],
                           "priorOrgName": prior["name"]}],
            "scanOperatorNo": self.operator_no,
            "scanOperatorName": self.operator_name,
            "currentOrgCode": cur["code"], "currentOrgName": cur["name"],
            "scanIp": ""})
        self.cur_idx = idx
        return self

    def scan_dispatch(self, idx=None, emp=None):
        cur = self.nodes[len(self.nodes) - 1 if idx is None else idx]
        emp = emp or ("13764213409", self.operator_name)
        self.change_org(cur["code"])
        self.post(f"派件扫描 @{cur['code']}", P_SCAN_DISPATCH, {
            "ewbNoList": [{"ewbNo": self.waybill, "subEwbNoNumber": self.sub_no,
                           "scanData": self.waybill,
                           "dispatchEmpMobile": emp[0],
                           "dispatchEmpName": emp[1]}],
            "scanOperatorNo": self.operator_no,
            "scanOperatorName": self.operator_name,
            "currentOrgCode": cur["code"], "currentOrgName": cur["name"],
            "dataSource": "PC", "scanIp": ""})
        return self

    def scan_sign(self, idx=None, signer=None):
        """签收两步：确认 + 上传。缺第二步状态停在 510。"""
        cur = self.nodes[len(self.nodes) - 1 if idx is None else idx]
        signer = signer or self.operator_name
        self.change_org(cur["code"])
        self.post("签收确认", P_SIGN_CONFIRM, {
            "ewbNos": [self.waybill], "subEwbNoNumber": self.sub_no,
            "sender": int(self.operator_no), "signName": cur["name"],
            "siteName": cur["name"], "siteCode": cur["code"],
            "signType": "0", "signAnomalyType": None, "remarks": None,
            "signImg": [{"name": "签收图.jpg", "percentage": 0, "status": "success",
                         "size": 1984616, "raw": {"uid": 1728529864801},
                         "uid": 1728529864801,
                         "url": "blob:http://operates-web-ll.test.ztoeco.com/sign",
                         "fileName": SIGN_PIC_UI}],
            "signTemperatureImg": [{"name": "温度图.jpg", "percentage": 0,
                                    "status": "success", "size": 498502,
                                    "raw": {"uid": 1728529868352},
                                    "uid": 1728529868352,
                                    "url": "blob:http://operates-web-ll.test.ztoeco.com/temp",
                                    "fileName": SIGN_TEMP_UI}],
            "footerBtnDisabled": False, "arriveScanPriorOrgList": [],
            "senderName": signer, "exceptionReasonCode": None})
        self.post("签收上传", P_SIGN_UPLOAD, {
            "ewbNo": self.waybill, "subEwbNoNumber": self.sub_no,
            "scanOperatorNo": self.operator_no,
            "scanOperatorName": self.operator_name, "signerName": signer,
            "exceptionReasonCode": None, "signType": "0",
            "returnType": "纸质/纸质", "deliveryFee": "10", "paymentType": "到付",
            "remark": None, "currentOrgName": cur["name"],
            "currentOrgCode": cur["code"],
            "productTypeName": "鲸惠达", "productTypeCode": "PRODUCT_JHD",
            "dataSource": "PC", "ewbNoType": "1", "scanIp": "",
            "signPictures": [SIGN_PIC], "signTemperatures": [SIGN_TEMP]})
        return self

    # ── 状态阶梯 ──────────────────────────────────────────────────────────
    def to_status(self, target, max_wait=45, poll=2):
        """把运单推进到目标状态。幂等：已到达直接返回快照。

        target: 已录单 / 已收件 / 转运中 / 派件中 / 已签收，或状态码 int。
        """
        if isinstance(target, int):
            name, codes = None, {target}
            for k, (_, v) in TARGETS.items():
                if target in v:
                    name = k
                    break
            if name is None:
                raise FlowError("目标状态", f"未知状态码 {target}")
        else:
            t = str(target).strip()
            if t not in TARGETS:
                raise FlowError("目标状态", f"不支持「{t}」，可选：{list(TARGETS)}")
            name, codes = TARGETS[t]

        snap = self.snapshot()
        if snap.get("code") in codes:
            self._log(f"  已在目标态 {snap.get('status_name')}({snap.get('code')})，跳过")
            return snap
        if name == "已录单":
            self._log("  已录单为起点态，无需推进")
            return snap

        # 按阶梯逐步推进：每步执行前现读状态，已过则跳
        if name in ("已收件", "转运中", "派件中", "已签收"):
            self._ensure_received()
        if name in ("转运中", "派件中", "已签收"):
            self._ensure_send_from(0, ST_SEND1)     # 寄件点发件
            self._ensure_arrive(1, ST_ARRIVE1)      # 首分拨到件
        if name in ("派件中", "已签收"):
            self._walk_middle()                     # 逐节点走到末网点到件
            self._ensure_dispatch()                 # 末网点派件
        if name == "已签收":
            self._ensure_sign()                     # 签收确认 + 上传

        snap = self.wait_status(codes, max_wait=max_wait, poll=poll)
        if snap.get("code") not in codes:
            raise FlowError("状态校验",
                            f"未达目标「{name}」，实际 "
                            f"{snap.get('status_name')}({snap.get('code')})")
        self._log(f"  ✅ 达成 {snap.get('status_name')}({snap.get('code')})")
        return snap

    # 各阶梯守卫：现读状态，未达门槛才执行
    def _code(self):
        return self.snapshot().get("code") or 0

    def _ensure_received(self):
        if self._code() < ST_RECEIVE:
            self.scan_receive(0)
            self.wait_advance(ST_RECORD)

    def _ensure_send_from(self, idx, threshold):
        if self._code() < threshold:
            before = self._code()
            self.scan_send(idx)
            self.wait_advance(before)

    def _ensure_arrive(self, idx, threshold):
        if self._code() < threshold:
            before = self._code()
            self.scan_arrive(idx)
            self.wait_advance(before)

    def wait_advance(self, base_code, max_wait=20, poll=1.5):
        """等状态「离开」base_code。用于扫描后确认状态确实前进，再决定是否下一步。

        为什么需要：扫描接口返回 200 后，DB 状态写入有 1~3s 延迟；
        若立刻按旧状态判断，会重复发同一个扫描，触发
        code=30002「操作过于频繁」。
        """
        t0 = time.time()
        snap = self.snapshot()
        while time.time() - t0 < max_wait:
            if snap.get("code") is not None and snap.get("code") != base_code:
                return snap
            time.sleep(poll)
            snap = self.snapshot()
        return snap

    def _step(self, name, code, fn, *a, **kw):
        """执行一步扫描，并等状态离开 code；返回最新快照。幂等保护在此统一做。"""
        if self._code() != code:
            # 状态已不是预期起点，说明前一步已推进，跳过本步
            self._log(f"  (跳过 {name}：当前状态 {self._code()} 已过 {code})")
            return self.snapshot()
        fn(*a, **kw)
        snap = self.wait_advance(code)
        if snap.get("code") == code:
            raise FlowError(name, f"扫描返回成功但状态仍为 {code}，未推进")
        return snap

    def _walk_middle(self):
        """首分拨之后一路走到末网点『末一级到件』。

        节点序列 n0 寄件点 → n1 首分拨 → … → n_last 派件点。
        每步都先现读状态，用「状态码是否已越过该步门槛」判定是否跳过，
        避免重复扫描触发 30002。
        """
        n = len(self.nodes)
        if n < 2:
            return
        # 逐个中间节点：发件离开 → 下一节点到件
        for i in range(1, n - 1):
            # 发件离开节点 i（门槛：未超过该节点出港后的状态）
            send_threshold = ST_SEND_LAST_CENTER if i == n - 2 else ST_SEND2
            if self._code() < send_threshold:
                self.scan_send(i)
                self.wait_advance(self._code())
            # 下一节点到件
            if i + 1 == n - 1:
                if self._code() < ST_ARRIVE_LAST:
                    self.scan_arrive(i + 1)
                    self.wait_advance(self._code())
            else:
                if self._code() < ST_TRANSIT:
                    self.scan_arrive(i + 1)
                    self.wait_advance(self._code())

    def _ensure_dispatch(self):
        if self._code() < ST_DISPATCH:
            before = self._code()
            self.scan_dispatch()
            self.wait_advance(before)

    def _ensure_sign(self):
        if self._code() < ST_DISPATCH:
            self._ensure_dispatch()
        if self._code() < ST_SIGNED:
            before = self._code()
            self.scan_sign()
            self.wait_advance(before)

    # ── 工具 ──────────────────────────────────────────────────────────────
    def delete(self, org_code=None):
        """删单（作废试跑单）。仅测试环境允许。"""
        org = org_code or (self.nodes[0]["code"] if self.nodes else None)
        if org:
            self.change_org(org)
        j = self.get("删单", P_DELETE, {"waybillNo": self.waybill}, expect_ok=False)
        return str(j.get("code")) in ("200", "0")


class DbProbe:
    """只读状态回读。仅 SELECT，符合数据库只读红线。"""

    SQL = """SELECT waybill_current_status, waybill_current_status_code,
                    transport_status, sign_status, sign_time, sender_mobile,
                    send_org_code, dispatch_org_code
             FROM ztocc_tms_waybill WHERE waybill_no=%s"""

    def __init__(self, host, port, user, password, database="ztocc_buss_waybill"):
        self.cfg = dict(host=host, port=int(port), user=user, password=password,
                        database=database, charset="utf8mb4",
                        connect_timeout=10)

    def snapshot(self, waybill_no):
        import pymysql
        c = pymysql.connect(**self.cfg)
        try:
            cur = c.cursor()
            cur.execute(self.SQL, (waybill_no,))
            r = cur.fetchone()
        finally:
            c.close()
        if not r:
            return {"status": None, "code": None, "exists": False}
        return {"status": r[0], "code": r[1], "transport": r[2], "sign": r[3],
                "sign_time": str(r[4]) if r[4] else None,
                "sender_mobile": r[5], "send_org": r[6],
                "dispatch_org": r[7], "exists": True}

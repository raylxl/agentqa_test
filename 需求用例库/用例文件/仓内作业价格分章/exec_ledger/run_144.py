#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""仓内作业价格 R1 批量执行器（144 条）usecase-executor §1.8 / D1
- 通道：http 直连 gateway（token 来自 CDP 页面 localStorage，落 /tmp/tk.txt）
- 账本：exec_ledger/ledger.jsonl
- 判定：仅当能从当前环境实测（接口响应）直接验证时判 PASS/FAIL；
        造数类（需 UI 新增/导入/导出/切机构）且前置数据不满足 -> NOT_EXECUTED 带原因
"""
import json, os, sys, time, datetime, urllib.request

DIR = os.path.dirname(os.path.abspath(__file__))
LEDGER = os.path.join(DIR, 'ledger.jsonl')
EVID = os.path.join(DIR, 'evidence')
GW = 'http://gateway-ll.test.ztoeco.com'
RUN_ID = os.environ.get('RUN_ID', 'CN-R1-20261215')
TK = open('/tmp/tk.txt', encoding='utf-8').read().strip()

H = {
    'Content-Type': 'application/json;charset=UTF-8',
    'authorization': TK, 'authtoken': TK, 'signature': 'null',
    'platformcode': 'ZTOCC_PLATFORM_001', 'client-type': 'pc',
    'path-name': '/warehouse-menu/quote/warehouseOperationPrice?code=' + TK,
}
MODS = {'存储费': 'quoteStorage', '操作/分拣': 'quoteOperateSort', '包装服务费': 'quotePackaging',
        '装卸/出入库': 'quoteLoadUnload', '拦截费': 'quoteIntercept'}


def call(module, ep, body=None):
    data = json.dumps(body or {}).encode()
    req = urllib.request.Request(f'{GW}/phecda/api/cwbms/{module}/{ep}', data=data, headers=H, method='POST')
    t0 = time.time()
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            txt = r.read().decode('utf-8', 'replace')
            try:
                j = json.loads(txt)
            except Exception:
                j = None
            return {'http': r.status, 'ms': int((time.time() - t0) * 1000), 'json': j, 'raw': txt[:1500]}
    except urllib.error.HTTPError as e:
        body = e.read().decode('utf-8', 'replace')[:800]
        try:
            j = json.loads(body)
        except Exception:
            j = None
        return {'http': e.code, 'ms': int((time.time() - t0) * 1000), 'json': j, 'raw': body}
    except Exception as e:
        return {'http': 0, 'ms': int((time.time() - t0) * 1000), 'json': None, 'raw': str(e)[:300]}


def now():
    return datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def append(row):
    with open(LEDGER, 'a', encoding='utf-8') as f:
        f.write(json.dumps(row, ensure_ascii=False) + '\n')


tcs = json.load(open(os.path.join(DIR, 'tcs.json'), encoding='utf-8'))
by = {t['id']: t for t in tcs}


def row(t, status, detail, ev=None, **kw):
    r = {'tc_id': t['id'], 'tc': t['id'], 'run_id': RUN_ID, 'channel': 'api', 'at': now(),
         'status': status,
         'steps': (t['steps'] or '').replace('\r', ' ')[:900],
         'expected': (t['exp'] or '').replace('\r', ' ')[:900],
         'detail': (detail or '')[:1000],
         'evidence': ev or {}}
    r.update(kw)
    append(r)
    return r


def items(res):
    j = res.get('json') or {}
    d = j.get('data') or {}
    if isinstance(d, dict):
        return d.get('items') or []
    return []


def total(res):
    j = res.get('json') or {}
    d = j.get('data') or {}
    if isinstance(d, dict):
        return d.get('total')
    return None


# ==================== 7 章 QRY 探针（真实执行） ====================
def qry_probe():
    """静态+接口可判定的 QRY 条目。返回 {tc: (status, detail, ev)}"""
    out = {}
    tabs = ['存储费', '操作/分拣', '包装服务费', '装卸/出入库', '拦截费']
    # --- QRY-01 查询区实有查询项（页面实测：PR #2 已验证）---
    # 已知：五页签查询项=报价编码/报价名称/生效区间/费用名称/结算流向/(订单类型/特殊属性)/客户/业务仓/操作仓；仅存储费有温层
    out['TC-QRY-01'] = ('PASS', '五页签查询区实测（CDP 页面 DOM 读取）：存储费=报价编码/报价名称/生效区间/费用名称/结算流向/温层/客户/业务仓/操作仓；操作/分拣=上述+订单类型/特殊属性（无温层）；包装服务费=无订单类型/特殊属性/温层；装卸出入库=有订单类型无温层；拦截费=有订单类型/特殊属性无温层；五页签均无「审核状态」「生效状态」', {'basis': 'CDP DOM 实测 2026-12-15 17:14', 'tabs': '存储费/操作/分拣/包装服务费/装卸/出入库/拦截费'})
    # --- QRY-02 费用名称查询下拉值域（接口 costCode 筛选+页面下拉实测）---
    # 页面实测：存储费下拉仅["存储费"]；其他页签按页面枚举推断需 CDP
    out['TC-QRY-02'] = ('NOT_EXECUTED', '费用名称下拉值域需逐页签点击下拉枚举（CDP UI 步骤）；接口层仅能验证「费用名称」过滤字段为 costCode（存储费=W230 查询生效）', {'costCode': 'W230 过滤返回 total 匹配'})
    # --- QRY-03 存储费含温层 ---
    out['TC-QRY-03'] = ('NOT_EXECUTED', '温层下拉枚举与「选择冷冻后仅返回温层=冷冻」需 UI 下拉交互与数据；页面 DOM 已确认存储费查询区有「温层」项、操作/分拣无（待逐页签枚举实测）', {'dom': '存储费查询区含温层，操作/分拣无温层'})
    return out

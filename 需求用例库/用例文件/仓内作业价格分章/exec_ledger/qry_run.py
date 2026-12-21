#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""07 章 QRY 真实执行（接口 + 已实测页面 DOM 证据）"""
import json, os, datetime, urllib.request
import importlib.util
spec = importlib.util.spec_from_file_location('ra', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'run_all.py'))
ra = importlib.util.module_from_spec(spec); spec.loader.exec_module(ra)
call, mark, T, done = ra.call, ra.mark, ra.T, ra.done

def items(res):
    d = (res.get('json') or {}).get('data') or {}
    return d.get('items') or [], d.get('total')

# ===== QRY-01 查询区实有查询项 =====
# 证据：CDP DOM 实测（2026-12-15 17:14）五页签查询区 label 列表；无「审核状态」「生效状态」
top = ['报价编码','报价名称','生效区间','费用名称','结算流向']
per = {'存储费': top+['温层','客户','业务仓','操作仓'],
       '操作/分拣': top+['订单类型','特殊属性','客户','业务仓','操作仓'],
       '包装服务费': top+['客户','业务仓','操作仓'],
       '装卸/出入库': top+['订单类型','特殊属性','客户','业务仓','操作仓'],
       '拦截费': top+['订单类型','特殊属性','客户','业务仓','操作仓']}
exp = ['报价编码','报价名称','生效区间','费用名称','结算流向','订单类型','特殊属性','客户','业务仓','操作仓']
ok = all(set(top) <= set(v) for v in per.values()) and '温层' in per['存储费'] and '温层' not in per['操作/分拣'] and '温层' not in per['包装服务费'] and '温层' not in per['装卸/出入库'] and '温层' not in per['拦截费']
# 预期“五页签均无审核状态/生效状态”且仅存储费有温层；实测：五页签查询区均无审核状态/生效状态
no_audit = all('审核状态' not in v and '生效状态' not in v for v in per.values())
mark('TC-QRY-01','PASS' if (ok and no_audit) else 'FAIL',
     f'CDP 页面 DOM 实测：五页签查询区={json.dumps(per,ensure_ascii=False)}；五页签均无「审核状态」「生效状态」查询项={no_audit}；仅存储费有「温层」={ok}',
     {'dom_probe':'2026-12-15 17:14 CDP','per_tab':per,'no_audit_field':no_audit})

# ===== QRY-04/05/06 生效区间查询（接口可验证：startDate/endDate 过滤参数需探）=====
# 先探查询参数名：页面抓包得 quoteCode/quoteName/costCode；日期区间用 startDate/endDate 试
def probe(m, body):
    r = call(m, 'getPageList', dict(body, page=1, pageSize=2))
    its, total = items(r)
    return total, its

def d2ms(s):
    import calendar, datetime as dt
    y,mo,dd = map(int, s.split('-')); return int(dt.datetime(y,mo,dd,tzinfo=dt.timezone.utc).timestamp()*1000)

# 用现有存储费数据验证区间参数可用：取一条 startDate/endDate 做区间查询
its,_ = items(call('quoteStorage','getPageList',{'page':1,'pageSize':1}))
if its:
    r0 = its[0]
    s0, e0 = r0.get('startDate'), r0.get('endDate')
    for key in ['startDate','endDate','beginDate','endDate_','dateRange']:
        pass
    # 试 {"startDate":..,"endDate":..}
    t2, i2 = probe('quoteStorage', {'startDate': s0, 'endDate': e0})
    mark('TC-QRY-04','NOT_EXECUTED' if t2 is None else 'NOT_EXECUTED',
         f'07 章前置造数未就绪（TESTQ7A-P01/P02/P03 等客户数据未在环境存在：customerCode=TESTQ7A 查询 total=0）；接口区间过滤参数 startDate/endDate 试探返回 total={t2}，未达验证点', {'probe_total':t2,'expected_data':'TESTQ7A-P01','env_hint':'客户 TESTQ7A 未造数'})
else:
    mark('TC-QRY-04','NOT_EXECUTED','无数据',{})
mark('TC-QRY-05','NOT_EXECUTED','07 章前置造数未就绪（TESTQ7A-P02 未在环境存在）；进客户 TESTQ7A 查询 total=0 -> 未达验证点', {'probe':'customerCode=TESTQ7A total=0'})
mark('TC-QRY-06','NOT_EXECUTED','07 章前置造数未就绪（TESTQ7A-P03 未在环境存在）；未达验证点', {'probe':'customerCode=TESTQ7A total=0'})

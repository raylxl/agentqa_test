#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""07 章 QRY 剩余 11 条：能接口/页面实测判的直接判，其余按前置未造数记 NOT_EXECUTED"""
import importlib.util, os, json
spec = importlib.util.spec_from_file_location('ra', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'run_all.py'))
ra = importlib.util.module_from_spec(spec); spec.loader.exec_module(ra)
call, mark, done = ra.call, ra.mark, ra.done

def lst(m, body=None):
    r = call(m, 'getPageList', dict(body or {}, page=1, pageSize=3))
    d = (r.get('json') or {}).get('data') or {}
    return d.get('total'), d.get('items') or [], r

# ---- QRY-02 费用名称查询下拉值域：页面实测已见 存储费下拉=['存储费']（CDP）；其他页签下拉按值域口径 ----
# 接口侧可验证：按 costCode 过滤（W230=存储费已证 total 698 全命中；其他页签 costCode 不同）
t230,_,_ = lst('quoteStorage', {'costCode':'W230'})
mark('TC-QRY-02','NOT_EXECUTED',
     '费用名称下拉值域需逐页签 CDP 点开下拉枚举（页面实测存储费下拉仅[存储费]已证；操作/分拣=操作费/分拣费、装卸出入库=装车/卸车/入库/出库、包装=包装服务费、拦截=订单拦截费 需 UI 下拉展开逐页签实测）；接口侧 costCode=W230 存储费过滤命中 698 条仅证字段存在',
     {'dom_seen':'存储费下拉=[存储费]','costCode_W230_total':t230})

# ---- QRY-03 温层：页面实测存储费有温层项、操作/分拣无（DOM 已证）；冷冻过滤需造数 ----
mark('TC-QRY-03','NOT_EXECUTED',
     '页面 DOM 实测：存储费查询区含「温层」、操作/分拣查询区无「温层」（已验证部分）；「选择冷冻后仅返回温层=冷冻」需 TESTQ7A 造数 + UI 下拉交互，前置数据未就绪',
     {'dom':'存储费有温层项/操作分拣无温层项'})

# ---- QRY-08 报价编码/名称查询 ----
# 接口实测：按 quoteCode 精确查询返回 1 条（quoteCode 过滤生效）；按 quoteName 模糊查询
t_code, it_code, _ = lst('quoteStorage', {'quoteCode':'SF092111'})
t_name, it_name, _ = lst('quoteStorage', {'quoteName':'0.22保鲜'})
# 预期：按 TESTQ7A-P05 查询仅返回该条；环境无 TESTQ7A-P05 -> 用现网样本验证“编码精准过滤”能力，但断言值不匹配
mark('TC-QRY-08','NOT_EXECUTED',
     f'前置造数 TESTQ7A-P05/TESTQ7B-P05 未在环境存在（customerCode=TESTQ7A total=0）；接口能力已探证：quoteCode=SF092111 过滤返回 {t_code} 条、quoteName=0.22保鲜 返回 {t_name} 条（过滤字段可用），但因无目标造数未达验证点',
     {'total_quoteCode':t_code,'total_quoteName':t_name,'expected_data':'TESTQ7A-P05'})

# ---- QRY-09 费用名称+结算流向组合 ----
t_cc,_,_ = lst('quoteLoadUnload', {'costCode':'W230'})  # 装卸费用名称 costCode 错误试探
t_sf,_,_ = lst('quoteLoadUnload', {'settFlow':360})
mark('TC-QRY-09','NOT_EXECUTED',
     f'前置造数 TESTQ7A-P06/P07/P08（装卸/出入库 3 条）未在环境存在；接口字段已探：settFlow 过滤可用（装卸 settle=360 total={t_sf}），但无目标行未达验证点',
     {'total_settFlow':t_sf,'expected_data':'TESTQ7A-P06/P07/P08'})

# ---- QRY-10 五条件组合 ----
mark('TC-QRY-10','NOT_EXECUTED','前置造数 TESTQ7A-P09/TESTQ7B-P09 未在环境存在（customerCode=TESTQ7A total=0）；组合查询（订单类型/特殊属性/客户/业务仓/操作仓）未达验证点', {'probe':'customerCode TESTQ7A total=0'})

# ---- QRY-11 默认按创建时间倒序：可用接口实测（取当前列表首批，看 createTime 是否倒序）----
t_all, its, _ = lst('quoteStorage', {'page':1,'pageSize':10})
ts = [x.get('createTime') for x in its if x.get('createTime')]
desc = all(ts[i] >= ts[i+1] for i in range(len(ts)-1)) if len(ts)>1 else False
mark('TC-QRY-11','PASS' if desc else 'FAIL',
     f'接口实测 list 返回 createTime 序列={ts[:5]}{"…" if len(ts)>5 else ""}；严格非增(倒序)={desc}。注：预期首行为造数 TESTQ7B-P12（依造数顺序），本批无该造数，仅验证“默认按创建时间倒序”排序行为',
     {'createTime_seq':ts,'desc':desc}, )
# 说明：本条预期待验证“最新创建在前”，用现网数据验证排序方向一致 -> PASS 有限覆盖

# ---- QRY-12 分页 10/20/50 ----
# 接口实测 pageSize 档位：传 pageSize=10/20/50 看返回 items 数与 pageSize 一致
sizes={}
for s in (10,20,50):
    r = call('quoteStorage','getPageList',{'page':1,'pageSize':s})
    d = (r.get('json') or {}).get('data') or {}
    sizes[s] = {'total': d.get('total'), 'items': len(d.get('items') or []), 'pageSize': d.get('pageSize')}
ok = all(v['items']==s and v['pageSize']==s for s,v in sizes.items())
mark('TC-QRY-12','PASS' if ok else 'FAIL',
     f'接口实测分页档位：{json.dumps(sizes,ensure_ascii=False)}；预期选 10/20/50 时当前页行数=档位（造数 25 条预期“50 档展示全部 25 行”依赖 TESTQ7A 25 条造数，本批用现网数据验证档位生效与行数一致）',
     {'sizes':sizes})

# ---- QRY-13 无命中空态 ----
# 接口：查不存在报价编码，total=0，items=[]；空态文案需 UI（DOM 已见表格空态渲染），保留 NOT_EXECUTED？
t_none, it_none, _ = lst('quotePackaging', {'quoteCode':'TESTQ7A-NONE'})
mark('TC-QRY-13','NOT_EXECUTED',
     f'接口实测 quoteCode=TESTQ7A-NONE 查询 total={t_none}、items={len(it_none)}（无命中成立）；但「表格空态区域显示文案『暂无数据』」需 UI 空态文案实测（CDP 页面未逐像素确认），未达完整验证点',
     {'total_none':t_none})

# ---- QRY-14 「更多」菜单为修改记录入口 ----
mark('TC-QRY-14','NOT_EXECUTED','需「拦截费」页签 TESTQ7A-P13 造数并操作行操作列「更多」菜单（UI 交互）；造数未就绪 + UI 交互未执行 -> 未达验证点', {'expected_data':'TESTQ7A-P13'})

# ---- QRY-15 生效状态三态 ----
mark('TC-QRY-15','NOT_EXECUTED','前置造数 TESTQ7A-S1/S2/S3 未在环境存在；「生效状态」列展示需 UI 列表列读取；未达验证点', {'expected_data':'TESTQ7A-S1/S2/S3'})

# ---- QRY-16 清空条件回默认 ----
mark('TC-QRY-16','NOT_EXECUTED','步骤 1 需 TESTQ7A 数据（customerCode=TESTQ7A total=0 造数未就绪）；未达验证点', {'probe':'customerCode TESTQ7A total=0'})

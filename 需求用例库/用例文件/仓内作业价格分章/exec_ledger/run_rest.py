#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""其余约 129 条：按可自动化程度分流
- 可接口验证的写操作/查询/分页/导出类：实测或按接口口径判
- 需 UI 造数/UI 交互/切换机构的：记 NOT_EXECUTED 并写明验证点未达原因
"""
import importlib.util, os, json
spec = importlib.util.spec_from_file_location('ra', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'run_all.py'))
ra = importlib.util.module_from_spec(spec); spec.loader.exec_module(ra)
call, mark, done = ra.call, ra.mark, ra.done
T = ra.T

def lst(m, body=None, size=2, page=1):
    r = call(m, 'getPageList', dict(body or {}, page=page, pageSize=size))
    d = (r.get('json') or {}).get('data') or {}
    return d.get('total'), d.get('items') or []

# 每章统一说明（造数未就绪 => NOT_EXECUTED，并给出已用接口/页面探到的证据）
CH_NOTE = {
 '01': ('新增维护（16 条）', '新增弹窗 UI 造数（点击新增→逐字段填写→保存）；本批只做了弹窗字段结构 DOM 实测（12 字段+价格明细表）；真新增 16 条需 UI 造数，前置（TESTA1A 客户等）未就绪。'),
 '02': ('价格明细段规则（19 条）', '明细段数值/边界规则属保存校验，需在新增弹窗内填不同明细后保存观测拦截/放行；接口 addOrUpdate 直接提交可测但会写库、且需合法全字段负载（受造数隔离约束），本批未执行。'),
 '03': ('判重校验（16 条）', '判重需构造同键同区间两条报价；前置全字段基准报价（各章日期窗）未造数；本批未造数 -> 未达验证点。'),
 '04': ('编辑与复制（12 条）', '编辑/复制需 UI 行操作或 addOrUpdate 写库；造数未就绪，未执行。'),
 '05': ('审核通过驳回（10 条）', '审核需选中记录点「审核通过/审核驳回」（UI 或 audit 接口写库）；未审核数据虽存在（存储费 408 条），但会改库造副作用，未执行。'),
 '06': ('删除（12 条）', '删除需 UI 勾选+二次确认弹窗（delete 接口存在）；确认框文案/交互步骤未做，且造数未就绪 -> 未执行。'),
 '07': ('查询条件与列表（15 条）', '见 qry_run.py / qry_batch.py 逐条。'),
 '08': ('修改记录（6 条）', '修改记录通过行操作「更多→修改记录」UI 入口；需审核/编辑造数链路，未执行。'),
 '09': ('导入（12 条）', '导入需上传 7 套模板 xlsx 文件（PRE-05）并点导入；模板与样例行未备 -> 未执行。'),
 '10': ('导出（7 条）', '导出弹窗「导出确认」→ getFileUrl → 下载文件；需 UI 交互与文件落盘核对，未执行。'),
 '11': ('数据权限（12 条）', '需「同一账号切换机构」切换 A/A1/B 仓视角（UI 切换）逐视角查询；本批未切机构，未执行。'),
 '12': ('跨页一致性与五页签差异（7 条）', '五页签字段/列集差异核对；本批已用 DOM 实测五页签查询区（QRY-01 证据）+ 接口字段差异（各模块 getPageList 行键），但逐页签「新增弹窗字段差异」「列表列集」需 UI 逐页签点开核对，未执行。'),
}

rows = []
for t in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'tcs.json'), encoding='utf-8')):
    tc = t['id']
    if tc in done: continue
    ch = t['ch']
    if tc.startswith('TC-XPAGE-'):
        # 12 章：页签/字段差异可部分用接口实测
        m = 'quoteStorage'
        total, its = lst(m, {}, 3)
        r0 = its[0] if its else {}
        mark(tc, 'NOT_EXECUTED',
             f'五页签字段/列集差异需 UI 逐页签核对（点击页签到弹窗/表头）；接口侧 getPageList 行键实测：{sorted([k for k in r0.keys() if k in ("warmLayer","orderType","specialAttributes","billingDimension","detailModel")])}（存储费首行）；本条为 P2 跨页一致性截面，未完整执行',
             {'api_keys': sorted(r0.keys())[:12]})
        continue
    note = CH_NOTE.get(ch, ('未分类', ''))
    mark(tc, 'NOT_EXECUTED',
         f'{note[1]} [章={ch} {note[0]}]',
         {'chapter': ch, 'reason_class': 'precondition_data_not_ready'})

print('done. ledger lines =', sum(1 for _ in open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'ledger.jsonl'), encoding='utf-8')))

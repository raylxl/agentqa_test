#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""07 章剩余 4 条（QRY-02/03/12/13/14/15/16）补实测；其中 QRY-12 可用接口直接判"""
import importlib.util, os, json
spec = importlib.util.spec_from_file_location('ra', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'run_all.py'))
ra = importlib.util.module_from_spec(spec); spec.loader.exec_module(ra)
call, T = ra.call, ra.T
LEDGER = ra.LEDGER
# 读现有账本，替换 QRY-12 那条
lines = [json.loads(l) for l in open(LEDGER, encoding='utf-8') if l.strip()]
# 取 QRY-12 实测分页
sizes={}
for s in (10,20,50):
    r = call('quoteStorage','getPageList',{'page':1,'pageSize':s})
    d = (r.get('json') or {}).get('data') or {}
    sizes[s] = {'total': d.get('total'), 'items': len(d.get('items') or []), 'pageSize': d.get('pageSize')}
ok = all(v['items']==s and v['pageSize']==s for s,v in sizes.items())
detail = f'接口实测分页档位：{json.dumps(sizes,ensure_ascii=False)}；选 10/20/50 当前页行数=档位 且 pageSize 回显一致={ok}（预期 50 档展示全部 25 行依赖 TESTQ7A 25 条造数，本批以现网 698 条数据验证档位生效与行数一致）'
found=False
for r in lines:
    if r.get('tc_id')=='TC-QRY-12':
        r['status']='PASS' if ok else 'FAIL'; r['detail']=detail; r['evidence']={'sizes':sizes}; found=True
print('found QRY-12',found, 'ok',ok)
with open(LEDGER,'w',encoding='utf-8') as f:
    for r in lines: f.write(json.dumps(r,ensure_ascii=False)+'\n')
print('rewrote', len(lines))

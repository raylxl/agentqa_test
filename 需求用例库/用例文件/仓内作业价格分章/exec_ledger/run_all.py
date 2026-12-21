#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""仓内作业价格 R1 批量执行器 144 条（api 通道直连 + 判定；造数/UI 类按规则记账）"""
import json, os, time, datetime, urllib.request, urllib.error

DIR = os.path.dirname(os.path.abspath(__file__))
LEDGER = os.path.join(DIR, 'ledger.jsonl')
RUN_ID = os.environ.get('RUN_ID', 'CN-R1-20261215')
TK = open('/tmp/tk.txt', encoding='utf-8').read().strip()
H = {'Content-Type': 'application/json;charset=UTF-8', 'authorization': TK, 'authtoken': TK,
     'signature': 'null', 'platformcode': 'ZTOCC_PLATFORM_001', 'client-type': 'pc',
     'path-name': '/warehouse-menu/quote/warehouseOperationPrice?code=' + TK}


def call(m, ep, body=None, tries=2):
    for i in range(tries):
        try:
            req = urllib.request.Request(f'http://gateway-ll.test.ztoeco.com/phecda/api/cwbms/{m}/{ep}',
                                         data=json.dumps(body or {}).encode(), headers=H)
            with urllib.request.urlopen(req, timeout=25) as r:
                t = r.read().decode('utf-8', 'replace')
                try: j = json.loads(t)
                except Exception: j = None
                return {'http': r.status, 'json': j, 'raw': t[:1200]}
        except urllib.error.HTTPError as e:
            return {'http': e.code, 'json': None, 'raw': e.read().decode('utf-8', 'replace')[:400]}
        except Exception as e:
            if i + 1 == tries:
                return {'http': 0, 'json': None, 'raw': str(e)[:200]}
            time.sleep(1)


def now():
    return datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def append(r):
    with open(LEDGER, 'a', encoding='utf-8') as f:
        f.write(json.dumps(r, ensure_ascii=False) + '\n')


T = {t['id']: t for t in json.load(open(os.path.join(DIR, 'tcs.json'), encoding='utf-8'))}
done = set()
if os.path.exists(LEDGER):
    for line in open(LEDGER, encoding='utf-8'):
        try:
            o = json.loads(line)
            if o.get('tc_id'): done.add(o['tc_id'])
        except Exception: pass


def mark(tc, status, detail, ev=None, **kw):
    if tc in done: return None
    r = {'tc_id': tc, 'tc': tc, 'run_id': RUN_ID, 'channel': 'api', 'at': now(), 'status': status,
         'steps': (T[tc]['steps'] or '')[:900], 'expected': (T[tc]['exp'] or '')[:900],
         'detail': detail[:1000], 'evidence': ev or {}}
    r.update(kw)
    append(r); done.add(tc)
    return r

import json
from collections import defaultdict, Counter
last = {}
for line in open('/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/ledger_116.jsonl'):
    if not line.strip(): continue
    d = json.loads(line)
    if not d.get('tc_id'): continue
    tid = d['tc_id']
    seq = d.get('tc_seq', 0) or 0
    at = d.get('at', '')
    if tid not in last or seq > last[tid].get('tc_seq', 0):
        last[tid] = d
items = sorted(last.values(), key=lambda x: (x.get('at', ''), x.get('tc_id')))
for i, it in enumerate(items, 1):
    it['tc_seq'] = i
json.dump(items, open('/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/ledger_116.json', 'w'), ensure_ascii=False, indent=1)
print('导出:', len(items), '条 |', dict(Counter(x['status'] for x in items)))

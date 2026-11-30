#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""修复 spec 探针里的 split 换行转义问题：真实换行 → JS 字面量 \n"""
import glob, os

PEND = "/Users/kimfang/WorkBuddy/总用例库设计方案/total-case-library/automation/快运/冷链财务管理/_pending"
BAD = "split('" + chr(10) + "')"   # split('<真实换行>')
GOOD = "split('" + "\\" + "n')"    # split('\n') 字面反斜杠 n

fixed = 0
for f in glob.glob(os.path.join(PEND, "spec_*.js")):
    t = open(f, encoding="utf-8").read()
    if BAD in t:
        t = t.replace(BAD, GOOD)
        open(f, "w", encoding="utf-8").write(t)
        fixed += 1
print("修复文件数:", fixed)

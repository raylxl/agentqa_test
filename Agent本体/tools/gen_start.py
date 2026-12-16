# -*- coding: utf-8 -*-
"""生成段计时起步守卫（2026-12-16 立）。

用法：
  python -X utf8 gen_start.py --id "<册名>" [--round "<标签>"]   # 开始 generate 段并打印检查清单
  python -X utf8 gen_start.py --id "<册名>" --check              # 仅检查：0=已有未收口 generate 段；1=没有

背景：2026-12-16 平台价格 12.24 生成段漏打点（BRIEF/分章连续执行未 begin），
按计时规范只能 miss 申报 unknown。本脚本把"写 BRIEF 前先 begin"做成单命令硬前置：
generator §0 第一条调用；--check 可在写 BRIEF 前自检，退出码 1 禁开写。
"""
import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(r'D:/tester/ZCodetest')
TOOL = ROOT / 'agentqa_test/Agent本体/tools/timeline_mark.py'
sys.path.insert(0, str(TOOL.parent))
from timeline_mark import timeline_dir as _timeline_dir   # noqa: E402  与 begin 落点同源（认 TIMELINE_DIR/--dir，防两处错位）


def last_generate(tid, tdir=None):
    p = Path(_timeline_dir(tdir)) / (tid + '_timeline.jsonl')
    last = None
    if p.exists():
        with open(p, encoding='utf-8', errors='replace') as fh:
            for line in fh:
                try:
                    r = json.loads(line)
                except Exception:
                    continue
                if r.get('phase') == 'generate':
                    last = r
    return last


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--id', required=True, help='册名（与流水线台账一致）')
    ap.add_argument('--round', default='', help='轮次标签（可选）')
    ap.add_argument('--dir', default='', help='覆盖时间线目录（与 timeline_mark --dir / TIMELINE_DIR 同义）')
    ap.add_argument('--check', action='store_true', help='只检查未收口 generate 段')
    a = ap.parse_args()

    last = last_generate(a.id, a.dir or None)
    open_now = bool(last and str(last.get('event', '')).endswith('_start'))
    if a.check:
        if open_now:
            print('[gen_start] OK 已有未收口 generate 段（%s，%s）' % (a.id, last.get('ts')))
            return 0
        print('[gen_start] RED 尚无未收口 generate 段：先跑本脚本（不带 --check）再写 BRIEF/分章')
        return 1

    if open_now:
        print('[gen_start] 已有未收口 generate 段（%s，%s），不重复 begin。' % (a.id, last.get('ts')))
    else:
        # 路径安全：--id 会拼进文件名，禁含目录分隔/上跳
        if any(c in a.id for c in ('/', '\\')) or a.id.strip('. ') in ('', '..'):
            print('[gen_start] RED --id 不能含路径分隔符或上跳：%r' % a.id)
            return 2
        cmd = [sys.executable, str(TOOL), 'begin', '--id', a.id, '--phase', 'generate',
               '--actor', 'usecase-generator']
        if a.round:
            cmd += ['--round', a.round]
        if a.dir:
            cmd += ['--dir', a.dir]
        rc = subprocess.run(cmd).returncode
        if rc != 0:
            print('[gen_start] begin 失败，exit=%d' % rc)
            return rc
    print('[gen_start] 下一步：写 BRIEF/分章/组装；收尾时 end --phase generate --artifact "<成册>" --evidence "assemble 全绿·N 条"。')
    return 0


if __name__ == '__main__':
    sys.exit(main())

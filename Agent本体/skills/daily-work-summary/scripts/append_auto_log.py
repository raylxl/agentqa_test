#!/usr/bin/env python3
"""Append one run record to D:/tester/AI每日工作内容/_自动运行日志.md."""
import argparse
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

TZ = timezone(timedelta(hours=8))
OUT_DIR = Path('D:/tester/AI每日工作内容')


def configure_stdout():
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding='utf-8')
        except Exception:
            pass


def main():
    configure_stdout()
    parser = argparse.ArgumentParser(description='Append an auto-run log entry.')
    parser.add_argument('--mode', choices=['morning', 'close'], required=True)
    parser.add_argument('--status', choices=['updated', 'skipped', 'failed'], required=True)
    parser.add_argument('--detail', required=True)
    parser.add_argument('--out-dir', default=str(OUT_DIR))
    args = parser.parse_args()

    now = datetime.now(TZ)
    path = Path(args.out_dir) / '_自动运行日志.md'
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        path.write_text('# 每日工作内容自动运行日志\n\n> 只追加；由 daily-work-summary 自动任务写入。\n\n', encoding='utf-8', newline='\n')
    detail = ' '.join(args.detail.replace('|', '／').split())
    with path.open('a', encoding='utf-8', newline='\n') as f:
        f.write(f'- {now.strftime("%Y-%m-%d %H:%M")} | {args.mode} | {args.status} | {detail}\n')
    print(f'OK: {path.as_posix()} <- {now.strftime("%Y-%m-%d %H:%M")} | {args.mode} | {args.status}')


if __name__ == '__main__':
    main()

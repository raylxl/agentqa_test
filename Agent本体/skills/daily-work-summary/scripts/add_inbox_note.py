#!/usr/bin/env python3
"""Append one note to D:/tester/AI每日工作内容/_inbox/<date>.md."""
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
    parser = argparse.ArgumentParser(description='Append a daily-work inbox note.')
    parser.add_argument('--text', required=True, help='一句话工作内容')
    parser.add_argument('--line', default='其他', help='需求线或事项名称')
    parser.add_argument('--date', default='', help='YYYY-MM-DD；默认今天（北京时间）')
    parser.add_argument('--time', default='', help='HH:MM；默认当前时间（北京时间）')
    parser.add_argument('--out-dir', default=str(OUT_DIR))
    args = parser.parse_args()

    now = datetime.now(TZ)
    date_str = args.date or now.strftime('%Y-%m-%d')
    if args.time:
        time_str = args.time
    else:
        time_str = now.strftime('%H:%M')
    line = ' '.join(args.line.replace('|', '／').split())
    text = ' '.join(args.text.replace('|', '／').split())
    if not text:
        print('FAIL: empty text')
        sys.exit(1)
    inbox_dir = Path(args.out_dir) / '_inbox'
    inbox_dir.mkdir(parents=True, exist_ok=True)
    path = inbox_dir / f'{date_str}.md'
    if not path.exists():
        path.write_text(f'# {date_str} 随手记\n\n', encoding='utf-8', newline='\n')
    with path.open('a', encoding='utf-8', newline='\n') as f:
        f.write(f'{time_str} | {line} | {text}\n')
    print(f'OK: {path.as_posix()} <- {time_str} | {line} | {text}')


if __name__ == '__main__':
    main()

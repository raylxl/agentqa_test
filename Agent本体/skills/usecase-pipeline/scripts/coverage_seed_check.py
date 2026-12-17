# -*- coding: utf-8 -*-
"""覆盖种子检查：首版生成后、组装前，按 BRIEF §四 覆盖要求逐项核对章节是否落位。

用法：
  python -X utf8 coverage_seed_check.py --chapter-dir <分章目录> --seed <seed.json> [--json]
  seed.json 形如：{"CZ1": ["220303","220309","220313","220301",...], "CZ3": ["999999","220309",...]}
  （token 为机构编码/样本名/关键枚举值；每个 token 必须在本章 md 文本中出现）

退出码：0=全绿；1=有缺失（缺失项清单打印）；2=输入错（目录无 md / seed 非 JSON / 章节缺失）
"""
import argparse
import io
import json
import os
import re
import sys


def load_seed(path):
    try:
        d = json.load(io.open(path, encoding="utf-8-sig"))
    except Exception as e:
        print(f"[ERROR] seed 非 JSON：{path}：{e}", file=sys.stderr)
        sys.exit(2)
    if not isinstance(d, dict) or not d:
        print(f"[ERROR] seed 必须是非空对象 {{章: [token,...]}}：{path}", file=sys.stderr)
        sys.exit(2)
    return d


def chapter_texts(chapter_dir):
    """章码 → 章节文本。

    2026-12-17 扩容（七菜单全量重跑准备时实测）：原只认 `NN_CZ1.md` 一种命名，
    税务 `01_TITLE_审批流程标题.md`、平台/配送 `sA_前置与新增.md` 全部解析不到
    （texts 为空 → exit 2），与 assertion_strength_check 已支持的三类命名不一致。
    现兼容三类：`NN_CODE.md` / `NN_CODE_名称.md` / `sX_名称.md`（含 s0/sCHG）。
    """
    patterns = (
        re.compile(r"^\d+_([A-Za-z0-9]+)\.md$"),
        re.compile(r"^\d+_([A-Za-z0-9]+)_.+\.md$"),
        re.compile(r"^(s[0-9A-Za-z]+)_.+\.md$"),
    )
    texts = {}
    for fn in sorted(os.listdir(chapter_dir)):
        if not fn.endswith(".md") or fn.startswith("_"):
            continue
        for pat in patterns:
            m = pat.match(fn)
            if m:
                texts[m.group(1)] = io.open(os.path.join(chapter_dir, fn), encoding="utf-8").read()
                break
    return texts


def main():
    ap = argparse.ArgumentParser(description="覆盖种子检查（组装前首版覆盖核对）")
    ap.add_argument("--chapter-dir", required=True)
    ap.add_argument("--seed", required=True)
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()

    if not os.path.isdir(a.chapter_dir):
        print(f"[ERROR] 目录不存在：{a.chapter_dir}", file=sys.stderr)
        sys.exit(2)
    seed = load_seed(a.seed)
    texts = chapter_texts(a.chapter_dir)
    if not texts:
        print(f"[ERROR] 目录无分章 md（NN_前缀.md）：{a.chapter_dir}", file=sys.stderr)
        sys.exit(2)

    missing = {}
    for ch, tokens in seed.items():
        if ch not in texts:
            missing[ch] = ["<章节文件缺失>"] + list(tokens)
            continue
        miss = [str(t) for t in tokens if str(t) not in texts[ch]]
        if miss:
            missing[ch] = miss

    result = {
        "ok": not missing,
        "chapters": len(seed),
        "missing": missing,
    }
    if a.json:
        print(json.dumps(result, ensure_ascii=False, indent=1))
    else:
        print("=== 覆盖种子检查 ===")
        print(f"章节数={len(seed)} 缺失章数={len(missing)}")
        for ch, miss in missing.items():
            print(f"[MISS] {ch}: {', '.join(miss)}")
        print("结论：" + ("全绿" if not missing else f"缺 {sum(len(v) for v in missing.values())} 项"))
    sys.exit(0 if not missing else 1)


if __name__ == "__main__":
    main()

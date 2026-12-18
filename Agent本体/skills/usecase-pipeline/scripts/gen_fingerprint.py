# -*- coding: utf-8 -*-
"""gen_fingerprint.py — 逐章输入指纹与增量重审判定（2026-12-18 立）

背景：复跑/重审按章派子代理时，主流程分不清"这章要不要重审"——空仓二轮跳过重审只花 43 秒
但质疑轮1 爆出 50 条硬性（一轮 22 条）。本脚本把"章文件 + 全局输入"做成可比指纹，并叠加
上一轮的证书/轮次账判据，只对真需要重审的章派代理。

指纹口径（每章一枚）：sha256(章文件内容 + 全部全局输入内容)。全局输入＝`_BRIEF.md`、
`_治理.json`、理解说明、待产品确认清单、域标准、`assertion_rules.<域>.json`、覆盖种子。
输入路径从 `_BRIEF.md` / `_定位结论.md` 里的反引号路径解析；解析不到的只记名字，
不猜路径（宁可少纳，不可错纳——错纳会让"输入变了"看不出来）。
`check` 的"可跳过"必须同时满足：章指纹未变 + 上一轮证书有效 + 上一轮 `_质疑轮次账.md`
末轮闭环硬性为 0；任一条件判不出按"需重审"（宁可多审）。

用法：
  python gen_fingerprint.py compute --dir <线目录> [--json]
  python gen_fingerprint.py check --dir <本轮线目录> --prev <上一轮线目录> [--json]
  python gen_fingerprint.py --selftest
退出码：compute 0=写出 2=输入缺失；check 0=SKIP_ALL 1=有需重审章 2=输入缺失
"""
import argparse, glob, hashlib, io, json, os, re, sys
from datetime import datetime

HERE = os.path.dirname(os.path.abspath(__file__))
REFS = os.path.normpath(os.path.join(HERE, "..", "references"))
ROLES = ("brief", "governance", "understanding", "checklist", "domain_std",
         "requirement", "assertion_rules", "seed")
TOKEN_RX = re.compile(r"`([^`\n]+?\.(?:md|json))`")

def read(p):
    return io.open(p, encoding="utf-8", errors="replace").read()

def sha(p):
    h = hashlib.sha256()
    with io.open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()

def ancestors(d, n=5):
    out, cur = [], os.path.abspath(d)
    for _ in range(n):
        parent = os.path.dirname(cur)
        if parent == cur:
            break
        cur = parent
        out.append(cur)
    return out

def base(tok):
    return re.split(r"[\\/]", tok.strip())[-1]

def role_of(tok):
    b = base(tok)
    if b.lower().startswith("assertion_rules"):
        return "assertion_rules"
    if "_coverage_seed" in b:
        return "seed"
    if "理解说明" in b:
        return "understanding"
    if "确认清单" in b:
        return "checklist"
    if "治理" in b and b.lower().endswith(".json"):
        return "governance"
    if "用例编写标准" in b or ("标准" in b and "标准体系" not in b):
        return "domain_std"
    if re.search(r"_v\d+\.md$", b) and "需求" in b and not any(
            k in b for k in ("理解", "用例", "清单", "标准", "BRIEF")):
        return "requirement"
    return None

def locate(tok, line_dir, search_dirs):
    """反引号 token → 文件路径；绝对路径直查，相对路径按线目录/祖先目录拼，
    纯文件名只在（已解析输入的）目录与其父目录、线目录里查。"""
    t = tok.strip().replace("/", os.sep)
    cands = []
    if re.match(r"^[A-Za-z]:[\\/]", t):
        cands.append(t)
    elif os.sep in t or t.startswith("."):
        cands.append(os.path.join(line_dir, t))
        cands += [os.path.join(a, t) for a in ancestors(line_dir)]
    else:
        dirs = [line_dir] + search_dirs + ancestors(line_dir)
        for d in dirs:
            cands.append(os.path.join(d, t))
            cands.append(os.path.join(d, "_" + t))
    for c in cands:
        if os.path.isfile(c):
            return os.path.normpath(c)
    return None

def resolve_inputs(line_dir):
    """解析本章要纳入指纹的全局输入。返回 {'paths':{role:path}, 'unresolved':[...], 'notes':{role:how}}"""
    line_dir = os.path.abspath(line_dir)
    paths, notes = {}, {}
    for role, names in (("brief", ("_BRIEF.md",)),
                        ("governance", ("_治理.json", "治理.json")),
                        ("seed", ("_coverage_seed.json",))):
        for n in names:
            p = os.path.join(line_dir, n)
            if os.path.isfile(p):
                paths[role], notes[role] = p, "目录常量"
                break
    docs = [os.path.join(line_dir, "_BRIEF.md"), os.path.join(line_dir, "_定位结论.md")]
    tokens, search = [], [line_dir]
    for doc in docs:
        if not os.path.isfile(doc):
            continue
        for ln, line in enumerate(read(doc).splitlines(), 1):
            for tok in TOKEN_RX.findall(line):
                tokens.append((doc, ln, tok))
    # 两遍：第一遍解析绝对/相对路径，第二遍用新发现的目录解析纯文件名
    for _ in range(2):
        for doc, ln, tok in tokens:
            role = role_of(tok)
            if not role or role in paths:
                continue
            p = locate(tok, line_dir, search)
            if p:
                paths[role] = p
                notes[role] = "%s L%d" % (os.path.basename(doc), ln)
                search += [os.path.dirname(p), os.path.dirname(os.path.dirname(p))]
    # 同名唯一命中（只在本需求自己的目录里找，同名多份不猜）
    und = paths.get("understanding")
    pref = None
    if und:
        m = re.match(r"^(.*?)(?:需求理解说明|理解说明|待产品确认清单|用例编写标准)", base(und))
        pref = m.group(1) if m else None
    hunts = {"checklist": ("确认清单", pref), "domain_std": ("用例编写标准", None),
             "requirement": ("需求", pref)}
    for role, (hint, prefix) in hunts.items():
        if role in paths:
            continue
        dirs = [os.path.dirname(p) for p in paths.values()] + \
               [os.path.dirname(os.path.dirname(p)) for p in paths.values()]
        hits = set()
        for d in dirs:
            if not os.path.isdir(d):
                continue
            for f in os.listdir(d):
                ok = hint in f and f.endswith((".md", ".json"))
                if ok and prefix:
                    ok = f.startswith(prefix)
                if ok and role == "requirement":
                    ok = bool(re.search(r"_v\d+\.md$", f))
                if ok:
                    hits.add(os.path.normpath(os.path.join(d, f)))
        if len(hits) == 1:
            paths[role] = hits.pop()
            notes[role] = "同需求前缀唯一命中"
    if "assertion_rules" not in paths:
        for doc, ln, tok in tokens:
            if role_of(tok) == "assertion_rules":
                p = os.path.join(REFS, base(tok))
                if os.path.isfile(p):
                    paths["assertion_rules"] = p
                    notes["assertion_rules"] = "技能 references 固定位（%s L%d）" % (os.path.basename(doc), ln)
                break
    unresolved = [r for r in ROLES if r not in paths]
    return {"dir": line_dir, "paths": paths, "unresolved": unresolved, "notes": notes}

def chapter_files(d):
    from precheck import CHAPTER_RX   # 单一正本：分章命名白名单复用预检常量
    return sorted(p for p in glob.glob(os.path.join(d, "*.md"))
                  if CHAPTER_RX.match(os.path.basename(p)))

def input_hashes(inputs):
    out = {}
    for role in ROLES:
        p = inputs["paths"].get(role)
        if p and os.path.isfile(p):
            out[role] = {"path": p, "bytes": os.path.getsize(p), "sha256": sha(p)}
        else:
            out[role] = {"path": None, "sha256": "UNRESOLVED"}
    return out

def compute(d):
    """返回 {'inputs':{}, 'chapters':{name:{fp,...}}, 'unresolved':[]}；d 必须可用（BRIEF+治理+分章）。"""
    d = os.path.abspath(d)
    inputs = resolve_inputs(d)
    if not os.path.isfile(os.path.join(d, "_BRIEF.md")):
        raise SystemExit("[ERROR] 缺 _BRIEF.md：%s" % d)
    ih = input_hashes(inputs)
    chs = chapter_files(d)
    if not chs:
        raise SystemExit("[ERROR] 无分章 md（NN_前缀/sX_前缀）：%s" % d)
    chapters = {}
    for p in chs:
        payload = json.dumps({"chapter": sha(p),
                              "inputs": {r: ih[r]["sha256"] for r in ROLES}},
                             sort_keys=True, ensure_ascii=False)
        chapters[os.path.basename(p)] = {
            "fp": hashlib.sha256(payload.encode("utf-8")).hexdigest(),
            "bytes": os.path.getsize(p), "sha256": sha(p)}
    return {"dir": d, "inputs": ih, "unresolved": inputs["unresolved"],
            "notes": inputs["notes"], "chapters": chapters}

def cert_valid(d):
    log = os.path.join(d, "_cert_gate.log")
    if os.path.isfile(log):
        t = read(log)
        if "[OK" in t and "完成证书" in t:
            return True, "_cert_gate.log 退出 0"
    cdir = os.path.join(d, "_证书")
    if os.path.isdir(cdir):
        for f in sorted(os.listdir(cdir)):
            p = os.path.join(cdir, f)
            if "完成证书" in f and "骨架" not in f and os.path.isfile(p) and os.path.getsize(p) >= 500:
                return True, "_证书/%s" % f
    return False, "无 _cert_gate.log(OK) 且 _证书/ 无完成证书"

def ledger_last_hard(d):
    """上一轮 `_质疑轮次账.md` 末轮闭环硬性数；判不出返回 None + 原因。"""
    p = os.path.join(d, "_质疑轮次账.md")
    if not os.path.isfile(p):
        return None, "缺 _质疑轮次账.md"
    parts = re.split(r"(?m)^##\s*轮\s*\d+[^\n]*\n", read(p))
    body = parts[-1] if len(parts) > 1 else read(p)
    nums = re.findall(r"硬性\s*\*{0,2}\s*(\d+)(?:\s*(?:→|->)\s*\*{0,2}\s*(\d+))?", body)
    if not nums:
        return None, "轮次账末轮无'硬性 N'结论行"
    last = nums[-1]
    return int(last[1] or last[0]), "末轮硬性 %s" % (last[1] or last[0])

def do_compute(a):
    try:
        r = compute(a.dir)
    except SystemExit as e:
        print(str(e), file=sys.stderr)
        return 2
    r["generated_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    out = os.path.join(r["dir"], "_fingerprints.json")
    io.open(out, "w", encoding="utf-8", newline="\n").write(
        json.dumps(r, ensure_ascii=False, indent=1))
    if a.json:
        print(json.dumps(r, ensure_ascii=False, indent=1))
    else:
        print("[指纹] %s 分章 %d 枚 → %s" % (r["dir"], len(r["chapters"]), os.path.basename(out)))
        print("  纳入：%s" % "、".join("%s=%s" % (k, os.path.basename(v["path"]))
                                    for k, v in r["inputs"].items() if v["path"]))
        if r["unresolved"]:
            print("  未纳入：%s（BRIEF/定位结论 未给出路径，不猜）" % "、".join(r["unresolved"]))
    return 0

def do_check(a):
    for d in (a.dir, a.prev):
        if not os.path.isdir(d):
            print("[ERROR] 目录不存在：%s" % d, file=sys.stderr)
            return 2
    try:
        cur = compute(a.dir)
    except SystemExit as e:
        print(str(e), file=sys.stderr)
        return 2
    try:
        prev = compute(a.prev)
        prev_err = None
    except SystemExit as e:
        prev, prev_err = None, str(e)
    cert_ok, cert_why = (cert_valid(os.path.abspath(a.prev)) if prev else (False, "上一轮不可指纹化"))
    hard, hard_why = (ledger_last_hard(os.path.abspath(a.prev)) if prev else (None, "上一轮不可指纹化"))
    blockers = []
    if prev_err:
        blockers.append("上一轮不可指纹化：%s" % prev_err)
    if not cert_ok:
        blockers.append("证书无效：%s" % cert_why)
    if hard != 0:
        blockers.append("轮次账判不出/非 0：%s" % hard_why)
    need, skip = [], []
    for name, meta in cur["chapters"].items():
        why = []
        if prev is None or name not in prev["chapters"]:
            why.append("上一轮无同章文件")
        elif prev["chapters"][name]["fp"] != meta["fp"]:
            why.append("章文件或全局输入已变")
        if blockers:
            why += blockers
        (skip if not why else need).append((name, why))
    res = {"dir": cur["dir"], "prev": os.path.abspath(a.prev), "blockers": blockers,
           "skipped": [n for n, _ in skip],
           "needs_review": [{"chapter": n, "why": w} for n, w in need]}
    if a.json:
        print(json.dumps(res, ensure_ascii=False, indent=1))
    else:
        print("[指纹判定] 本轮=%s" % os.path.basename(cur["dir"]))
        print("  上一轮=%s" % os.path.basename(res["prev"]))
        print("  上一轮证书：%s（%s）" % ("有效" if cert_ok else "无效", cert_why))
        print("  上一轮轮次账：%s（%s）" % ("末轮硬性 %s" % hard if hard is not None else "判不出", hard_why))
        print("  可跳过 %d 章 / 需重审 %d 章" % (len(skip), len(need)))
        for n, w in need:
            print("    [需重审] %s：%s" % (n, "；".join(w)))
        if not need:
            print("SKIP_ALL")
        if cur["unresolved"]:
            print("  未纳入指纹：%s" % "、".join(cur["unresolved"]))
    return 0 if (not need and cur["chapters"]) else 1

def selftest():
    import subprocess
    import shutil
    import tempfile
    root = tempfile.mkdtemp(prefix="fp_selftest_")
    prev, cur = os.path.join(root, "prev"), os.path.join(root, "cur")
    try:
        def make(d, n_ch, hard="**4→0**"):
            os.makedirs(d, exist_ok=True)
            io.open(os.path.join(d, "_BRIEF.md"), "w", encoding="utf-8").write("# BRIEF\n")
            io.open(os.path.join(d, "_治理.json"), "w", encoding="utf-8").write("{}")
            io.open(os.path.join(d, "_coverage_seed.json"), "w", encoding="utf-8").write("{}")
            for i in range(1, n_ch + 1):
                io.open(os.path.join(d, "0%d_CH.md" % i), "w", encoding="utf-8").write(
                    "## 章%d\n\n#### TC-CH%d-01 x（P0）\n| 判断依据 | risk_id：R-01 |\n" % (i, i))
            io.open(os.path.join(d, "_cert_gate.log"), "w", encoding="utf-8").write(
                "[OK ] 完成证书：x_用例完成证书_v1.md\n")
            os.makedirs(os.path.join(d, "_证书"), exist_ok=True)
            io.open(os.path.join(d, "_证书", "x_用例完成证书_v1.md"), "w", encoding="utf-8").write(
                "# 证书\n" + "内文行\n" * 120)
            io.open(os.path.join(d, "_质疑轮次账.md"), "w", encoding="utf-8").write(
                "# 质疑轮次账\n\n## 轮1（全量）\n\n| 轮1 闭环 | 硬性 %s（A4+B4 全部已闭） |\n" % hard)
        make(prev, 2)
        shutil.copytree(prev, cur)

        def run(*args):
            return subprocess.run([sys.executable, "-X", "utf8", __file__] + list(args),
                                  capture_output=True, text=True, encoding="utf-8", errors="replace")

        ok = True
        p = run("check", "--dir", cur, "--prev", prev)
        ok &= (p.returncode == 0 and "SKIP_ALL" in p.stdout)
        print("[1] 同输入+证书+末轮硬性 0 → rc=%d %s" % (p.returncode, "OK" if p.returncode == 0 else "FAIL"))

        io.open(os.path.join(cur, "02_CH.md"), "a", encoding="utf-8").write("\n补一句\n")
        p = run("check", "--dir", cur, "--prev", prev)
        ok &= (p.returncode == 1 and "02_CH.md" in p.stdout and "01_CH.md" not in p.stdout.split("需重审")[1])
        print("[2] 改一章 → rc=%d 只报该章 %s" % (p.returncode, "OK" if p.returncode == 1 else "FAIL"))

        os.remove(os.path.join(cur, "02_CH.md"))
        shutil.copy(os.path.join(prev, "02_CH.md"), cur)
        io.open(os.path.join(prev, "_质疑轮次账.md"), "w", encoding="utf-8").write(
            "# 质疑轮次账\n\n## 轮1（全量）\n\n| 轮1 闭环 | 硬性 **5→3** |\n")
        p = run("check", "--dir", cur, "--prev", prev)
        ok &= (p.returncode == 1 and "非 0" in p.stdout)
        print("[3] 末轮硬性 3 → rc=%d 需重审 %s" % (p.returncode, "OK" if p.returncode == 1 else "FAIL"))

        io.open(os.path.join(prev, "_质疑轮次账.md"), "w", encoding="utf-8").write(
            "# 质疑轮次账\n\n## 轮1（全量）\n\n| 轮1 闭环 | 硬性 **4→0** |\n")
        os.remove(os.path.join(prev, "_质疑轮次账.md"))
        p = run("check", "--dir", cur, "--prev", prev)
        ok &= (p.returncode == 1 and "缺 _质疑轮次账.md" in p.stdout)
        print("[4] 缺轮次账 → rc=%d 判不出按需重审 %s" % (p.returncode, "OK" if p.returncode == 1 else "FAIL"))

        os.remove(os.path.join(prev, "_cert_gate.log"))
        shutil.rmtree(os.path.join(prev, "_证书"))
        p = run("check", "--dir", cur, "--prev", prev)
        ok &= (p.returncode == 1 and "证书无效" in p.stdout)
        print("[5] 无证书 → rc=%d %s" % (p.returncode, "OK" if p.returncode == 1 else "FAIL"))

        p = run("compute", "--dir", cur)
        jp = os.path.join(cur, "_fingerprints.json")
        r = json.load(io.open(jp, encoding="utf-8")) if os.path.isfile(jp) else {}
        ok &= (p.returncode == 0 and len(r.get("chapters", {})) == 2)
        print("[6] compute 写 _fingerprints.json → rc=%d %s" % (p.returncode, "OK" if p.returncode == 0 else "FAIL"))

        os.remove(os.path.join(cur, "_BRIEF.md"))
        p = run("check", "--dir", cur, "--prev", cur)
        ok &= (p.returncode == 2)
        print("[7] 缺 _BRIEF.md → rc=%d（2=输入缺失） %s" % (p.returncode, "OK" if p.returncode == 2 else "FAIL"))

        p = run("check", "--dir", os.path.join(root, "nope"), "--prev", prev)
        ok &= (p.returncode == 2)
        print("[8] 目录不存在 → rc=%d %s" % (p.returncode, "OK" if p.returncode == 2 else "FAIL"))

        print("[SELFTEST]", "OK" if ok else "FAIL")
        return 0 if ok else 1
    finally:
        shutil.rmtree(root, ignore_errors=True)

def main():
    ap = argparse.ArgumentParser(description="逐章输入指纹与增量重审判定（只读计算；compute 写 _fingerprints.json）")
    ap.add_argument("cmd", nargs="?", choices=["compute", "check"])
    ap.add_argument("--dir", help="本轮线目录")
    ap.add_argument("--prev", help="上一轮线目录（check 用）")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if a.cmd == "compute" and a.dir:
        return do_compute(a)
    if a.cmd == "check" and a.dir and a.prev:
        return do_check(a)
    ap.error("用法：compute --dir <线目录> | check --dir <本轮> --prev <上一轮> | --selftest")

if __name__ == "__main__":
    sys.exit(main())

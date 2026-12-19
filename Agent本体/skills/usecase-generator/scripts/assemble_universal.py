# -*- coding: utf-8 -*-
r"""
通用用例册组装+结构门禁脚本（assemble_universal）
=================================================
定位：组装与结构校验引擎；业务差异只通过配置对象和公司 profile 注入。

支持能力：
- 多段 TC 编号识别、按文件与前缀分组的断号校验；
- 跨文件章节计数回填、结构统计与失效条目统计；
- 可配置的章节注入、重排、附录、治理清单与历史豁免；
- 通用占位符替换，兼容单/双花括号。

用法（由调用方提供配置）：
    from assemble_universal import AssembleConfig, run
    cfg = AssembleConfig()
    cfg.BASE = '<chapter_directory>'
    cfg.FILES = ['01_section.md', '02_section.md']
    cfg.OUT = '<output_directory>/<product>_<menu>_cases_vN.md'
    cfg.TITLE = '<product>_<menu> cases'
    cfg.LETTERS = 'ABC'
    run(cfg)
"""
import re, os, sys, io, json, tempfile, subprocess

def _find_company_cfg():
    """公司配置定位（2026-11-14 目录化重构·改名免疫）：环境变量 AGENT_COMPANY_JSON →
    技能根上级的 agent-company.json（旧部署位）→ 同级各目录内同名文件（公司包，目录改名不影响）。"""
    env = os.environ.get("AGENT_COMPANY_JSON")
    if env and os.path.isfile(env):
        return env
    base = os.path.join(os.path.dirname(os.path.realpath(__file__)), "..", "..", "..")
    cand = os.path.join(base, "agent-company.json")
    if os.path.isfile(cand):
        return cand
    parent = os.path.join(base, "..")
    try:
        for name in sorted(os.listdir(parent)):
            c = os.path.join(parent, name, "agent-company.json")
            if os.path.isfile(c):
                return c
    except OSError:
        pass
    return cand


def _load_exempt_dirs():
    """公司白名单外置（2026-11-13 参数化）：公司包/agent-company.json「白名单.历史分章目录」；
    缺文件=空集。等价性由 公司包/param_check.py 快照校验守护。"""
    cfgp = _find_company_cfg()
    dirs_ = []
    try:
        with io.open(cfgp, "r", encoding="utf-8") as f:
            cfg_ = json.load(f)
        wl = cfg_.get("白名单")
        if wl is None:   # 2026-11-19 三段嵌套化：白名单物理归 业务线.{当前线}
            _bl = cfg_.get("业务线", {})
            wl = _bl.get(_bl.get("当前线", ""), {}).get("白名单", {})
        dirs_ = wl.get("历史分章目录", [])
    except (OSError, ValueError):
        pass
    return frozenset(dirs_)

HISTORICAL_EXEMPT_DIRS = _load_exempt_dirs()

def _load_lint():
    """读册契约机检（md_casebook_lint.py，2026-12-07 接线·《MD用例册格式与展示标准_v1》§七）：
    与本引擎同目录（含联接解析后的物理位）；找不到返回 None，调用方只告警不拦截。"""
    import importlib.util
    for base in (os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.realpath(__file__))):
        p = os.path.join(base, 'md_casebook_lint.py')
        if os.path.isfile(p):
            spec = importlib.util.spec_from_file_location('md_casebook_lint', p)
            mod = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(mod)
            return mod
    return None


class AssembleConfig:
    """各需求组装配置——只设值不改逻辑"""
    def __init__(self):
        self.BASE = ''           # 分章目录绝对路径
        self.FILES = []          # 分章文件名列表（按序）
        self.OUT = ''            # 成册输出路径
        self.TITLE = ''          # 成册标题
        self.INTRO_FILE = ''     # 导语文件名（分章目录下）
        self.PRE_FILE = ''       # PRE文件名
        self.FOOTER_FILE = ''    # 修改记录文件名
        self.LETTERS = 'FMN'     # 拍板编号首字母集
        self.SYS_FILE = ''       # SYS章文件名（有增量模块时设）
        self.DEF_FILE = ''       # DEF章文件名
        self.IMP_FILE = ''       # IMP章文件名
        self.HEADER_EXTRA = ''   # 需求自定义头部文本（需求一句话/依据链/体例/断言口径等）
        self.STRATEGY_CARD = ''  # 治理策略卡路径（兼容视图）
        self.GOVERNANCE_MANIFEST = ''  # 治理 JSON 正本；新需求必填，历史豁免可不填
        self.HISTORICAL_EXEMPT = False
        self.AUTO_TIMELINE_ID = ''   # 2026-12-17 增：计时自动收口——assemble 全绿即 end --phase generate（册名；空=不自动）
        # ---- v1.1 扩展 ----
        self.INJECT_HEADS = {}       # {文件名: 注入文本}——置于该文件内容之前
        self.SECTION_SORT = False    # 小节全局重排模式（### N.M 跨文件按号排序重组）
        self.CHAPTER_TITLES = {}     # {int 章号: 章标题}（SECTION_SORT 模式）
        self.CHAPTER_NOTES = {}      # {int 章号: 章首注记文本}
        self.CHAPTER_NOTE_FILES = {} # {int 章号: 章首注记文件名}
        self.APPENDIX_FILES = []     # 组装于正文之后的整文件
        self.CHECK_GAPS = True       # 断号门禁开关
        self.PART_RULE = False       # 分章之间加分隔线 ---（早期流水线组装的版式；重装这类存量册时置 True 保持原样）
        self.LINT_STRICT = None      # 读册契约机检的规范级是否计为错误：None=自动（新需求严格、历史豁免册只查禁用级）

CN = {"〇": "0", "一": "1", "二": "2", "三": "3", "四": "4", "五": "5", "六": "6",
      "七": "7", "八": "8", "九": "9", "十": "10", "十一": "11", "十二": "12",
      "十三": "13", "十四": "14", "十五": "15", "十六": "16", "十七": "17",
      "十八": "18", "十九": "19", "二十": "20",
      "二十一": "21", "二十二": "22", "二十三": "23", "二十四": "24", "二十五": "25",
      "二十六": "26", "二十七": "27", "二十八": "28", "二十九": "29", "三十": "30"}

tc_re  = re.compile(r'^####\s+(TC[-_](?:[A-Za-z0-9]+[-_])*[A-Za-z0-9]*?\d+)')
pri_re = re.compile(r'（(P[0-3])）')
HEADING_RE = re.compile(r'^(#{2,3})\s+([0-9〇一二三四五六七八九十]+(?:\.[0-9]+)*)')
CNT_RE = re.compile(r'（(?:\?\?|\d+)\s*条）')

def _norm_num(tok):
    """章/节编号归一：中文数字→阿拉伯（一→1、十四→14、二.1→2.1）"""
    parts = tok.split('.')
    if parts[0] in CN:
        parts[0] = CN[parts[0]]
    return '.'.join(parts)

def _mk_pollute(letters):
    if not letters:
        return None
    # 边界不含下划线：TEST_P1_Q06 等"下划线连接的造数标识符"不算拍板编号污染
    return re.compile(r'(?:^|[^A-Za-z0-9_])[' + letters + r']\d{1,3}(?![0-9A-Za-z_])')

def _find_gov_script():
    """定位治理清单校验器 governance_manifest.py：先找本文件所在目录（含联接解析后的物理位），
    找不到再找兄弟技能 usecase-pipeline/scripts（校验器实际住那里）。
    2026-11-25 修：此前只找本目录，新需求（非豁免）一开治理前置门即报"结构校验失败"，存量册走豁免未暴露。"""
    for base in (os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.realpath(__file__))):
        for cand in (os.path.join(base, 'governance_manifest.py'),
                     os.path.normpath(os.path.join(base, '..', '..', 'usecase-pipeline', 'scripts', 'governance_manifest.py'))):
            if os.path.isfile(cand):
                return cand
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), 'governance_manifest.py')

def _read(path):
    return io.open(path, encoding='utf-8').read()

def _write(path, content):
    # 2026-12-16 修复：Windows 下统一 LF，防 CRLF 污染
    io.open(path, 'w', encoding='utf-8', newline=chr(10)).write(content)

def _read_or(path, default=''):
    if path and os.path.exists(path):
        return _read(path)
    return default

def _sub_placeholders(text, grand):
    """{TOTAL}/{P0}/{P1}/{P2}/{P3} 与双花括号占位替换（老头部模板兼容）"""
    for key, val in (('{{TOTAL}}', grand[0]), ('{{P0}}', grand[1]), ('{{P1}}', grand[2]), ('{{P2}}', grand[3]), ('{{P3}}', grand[4]),
                     ('{TOTAL}', grand[0]), ('{P0}', grand[1]), ('{P1}', grand[2]), ('{P2}', grand[3]), ('{P3}', grand[4])):
        text = text.replace(key, str(val))
    return text

def _p_dist(seg_lines):
    p = [0, 0, 0, 0]
    for l in seg_lines:
        if tc_re.match(l):
            pm = pri_re.search(l)
            if pm:  # 非法/缺失优先级已由阶段一扫描记录违例（收集不中断，与 pipeline 版一致），此处跳过
                p[int(pm.group(1)[1])] += 1
    return p

def _fill_counts(lines):
    """全册层级式条数回填。
    章级（##）范围=到下一个 ## 行（任意 ## 均为章边界，含 "## 附A/## B.1" 等非数字章头）；
    节级（###）范围=到下一个非子号标题（14.1 含 14.1.x）。
    计数为 0 的标题不回填。返回 (新行列表, [(章标题, 条数, (P0,P1,P2,P3)), ...])"""
    heads = []
    for i, l in enumerate(lines):
        m = HEADING_RE.match(l)
        if m:
            heads.append((i, len(m.group(1)), _norm_num(m.group(2))))
    out = list(lines)

    lv2 = [(i, l) for i, l in enumerate(lines) if l.startswith('## ')]
    chap_ranges = []
    for k, (i, _l) in enumerate(lv2):
        end = lv2[k + 1][0] if k + 1 < len(lv2) else len(lines)
        chap_ranges.append((i, end))

    # 节级回填
    for k, h in enumerate(heads):
        if h[1] != 3:
            continue
        i, num = h[0], h[2]
        if not CNT_RE.search(out[i]):
            continue
        end = len(lines)
        # 节范围：按行找下一个章/节头。数字头按“本节号/子节号”判是否属本范围；
        # 非数字头（## 附录A / ## A.1 / ## 附 台账 等）一律算边界——原实现只遍历数字头，
        # 遇到非数字头会跳过，致本节范围吞掉其后整个附录的用例（仓内 七章 7) 节 116 vs 实际 68 即此因）
        for j in range(i + 1, len(lines)):
            s = out[j]
            if not (s.startswith('## ') or s.startswith('### ')):
                continue
            m2 = HEADING_RE.match(s)
            if m2 is None:
                end = j
                break
            num2 = _norm_num(m2.group(2))
            if not (num2 == num or num2.startswith(num + '.')):
                end = j
                break
        cnt = sum(1 for l in out[i:end] if tc_re.match(l))
        if cnt > 0:
            out[i] = CNT_RE.sub('（%d 条）' % cnt, out[i], count=1)
        elif '（??' in out[i]:
            out[i] = CNT_RE.sub('', out[i], count=1).rstrip()   # 无用例的节：去掉「（?? 条）」占位，不给成册留占位残根

    # 章级回填 + 章统计
    stats = []
    for (i, end) in chap_ranges:
        seg = out[i:end]
        cnt = sum(1 for l in seg if tc_re.match(l))
        if CNT_RE.search(out[i]) and cnt > 0:
            out[i] = CNT_RE.sub('（%d 条）' % cnt, out[i], count=1)
        elif '（??' in out[i]:
            out[i] = CNT_RE.sub('', out[i], count=1).rstrip()   # 无用例的章：去掉「（?? 条）」占位
        title = re.sub(r'^##\s+', '', out[i])
        title = CNT_RE.sub('', title).strip()
        # 章统计表只放章名：章头若挂了勘误/说明性方括号（如平台价格 十三/十七），表里不带，保持表格可读
        title = re.sub(r'〔[^〕]*〕', '', title).strip()
        stats.append((title, cnt, tuple(_p_dist(seg))))
    return out, stats

def _skey(sid, issues, fn):
    m = re.match(r'^(〇|\d+)\.(\d+)$', sid)
    if not m:
        issues.append('[结构] %s 无法解析小节号 %s' % (fn, sid))
        return (999, 999)
    a = 0 if m.group(1) == '〇' else int(m.group(1))
    return (a, int(m.group(2)))

def _auto_timeline_end(cfg, total):
    """2026-12-17 增：生成段自动收口——assemble 全绿即 timeline_mark end --phase generate。
    幂等：generate 段未开段/已收口时只告警不阻断（组装成功不因计时失败回退）。"""
    here = os.path.dirname(os.path.abspath(__file__))
    cands = [
        os.path.join(here, '..', '..', '..', '..', 'agentqa_test', 'Agent本体', 'tools', 'timeline_mark.py'),
        os.path.join(here, '..', '..', '..', '..', 'tools', 'timeline_mark.py'),
    ]
    try:
        from agent_paths import resolve as _resolve  # type: ignore
        cands.insert(0, os.path.join(_resolve('Agent本体'), 'tools', 'timeline_mark.py'))
    except Exception:
        pass
    tool = next((os.path.abspath(p) for p in cands if os.path.isfile(p)), None)
    if not tool:
        print('⚠ 计时自动收口：未找到 timeline_mark.py，请手动 end --phase generate')
        return
    cmd = [sys.executable, '-X', 'utf8', tool, 'end', '--id', cfg.AUTO_TIMELINE_ID,
           '--phase', 'generate', '--artifact', os.path.abspath(cfg.OUT),
           '--evidence', 'assemble 全绿·%d 条' % total]
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8', errors='replace')
        out = ((p.stdout or '') + (p.stderr or '')).strip()
        if p.returncode == 0:
            print('⏱ 计时自动收口：generate 段已 end（%s）' % (out.splitlines()[-1][:90] if out else 'ok'))
        else:
            print('⚠ 计时自动收口未生效（不影响组装）：%s' % out[-200:])
    except Exception as e:
        print('⚠ 计时自动收口异常（不影响组装）：%s' % e)


def run(cfg):
    assert cfg.BASE and cfg.FILES and cfg.OUT, 'BASE/FILES/OUT 必填'
    fm_re = _mk_pollute(cfg.LETTERS)

    if cfg.HISTORICAL_EXEMPT and os.path.basename(os.path.normpath(cfg.BASE)) not in HISTORICAL_EXEMPT_DIRS:
        print('!! HISTORICAL_EXEMPT 仅允许登记的存量八册目录使用: %s' % cfg.BASE); sys.exit(2)

    # 治理前置门：新需求以治理 JSON 为唯一正本；策略卡仅兼容视图。
    strategy_path = ''
    if cfg.STRATEGY_CARD:
        strategy_path = cfg.STRATEGY_CARD if os.path.isabs(cfg.STRATEGY_CARD) else os.path.join(cfg.BASE, cfg.STRATEGY_CARD)
        if not os.path.exists(strategy_path):
            print('!! 策略卡不存在: %s（治理前置门硬失败）' % strategy_path); sys.exit(2)
    manifest_path = ''
    if cfg.GOVERNANCE_MANIFEST:
        manifest_path = cfg.GOVERNANCE_MANIFEST if os.path.isabs(cfg.GOVERNANCE_MANIFEST) else os.path.join(cfg.BASE, cfg.GOVERNANCE_MANIFEST)
        if not os.path.exists(manifest_path):
            print('!! 治理 JSON 不存在: %s（治理前置门硬失败）' % manifest_path); sys.exit(2)
        gov_script = _find_gov_script()
        # 初始校验只验证清单结构；候选成册组装后还会再做一次 risk→TC 对账
        cmd = [sys.executable, gov_script, '--manifest', manifest_path]
        if cfg.HISTORICAL_EXEMPT: cmd += ['--historical-exempt']
        gov_rc = subprocess.run(cmd).returncode
        if gov_rc != 0:
            print('!! 治理 JSON 结构校验失败（治理前置门硬失败）'); sys.exit(gov_rc)
    elif not cfg.HISTORICAL_EXEMPT:
        print('!! 新需求缺少 GOVERNANCE_MANIFEST（治理 JSON 正本；历史册请显式 HISTORICAL_EXEMPT=True）'); sys.exit(2)

    report = {"chapters": [], "dups": [], "gaps": [], "bad_blocks": [], "pollution": [], "structure": [], "lint": []}
    all_ids = []
    collide = {}
    grand = [0, 0, 0, 0, 0]
    file_lines = {}
    # 读册契约机检：禁用级（用例丢失/字段截断/整册切错模式）即拒绝组装；规范级在新需求下计为错误
    LINT = _load_lint()
    if LINT is None:
        print('⚠ 读册契约机检脚本缺失（md_casebook_lint.py 应与本引擎同目录），本次未查')
    lint_strict = (not cfg.HISTORICAL_EXEMPT) if cfg.LINT_STRICT is None else cfg.LINT_STRICT
    lint_issues = []

    # ========== 阶段一：逐文件门禁扫描 ==========
    for fn in cfg.FILES:
        path = os.path.join(cfg.BASE, fn)
        lines = [l for l in _read(path).split('\n') if not l.startswith('# ')]  # 去文件级 # 标题
        if fn in cfg.INJECT_HEADS:
            lines = cfg.INJECT_HEADS[fn].split('\n') + lines
        file_lines[fn] = lines
        if LINT:
            lint_issues.extend(LINT.lint_lines(lines, fn, mode='part', strict=lint_strict))

        ids = []
        pris = []
        for l in lines:
            m = tc_re.match(l)
            if m:
                ids.append(m.group(1))
                pm = pri_re.search(l)
                if pm:
                    pris.append(pm.group(1))
                else:
                    report["bad_blocks"].append("%s:%s 用例标题缺失或非法优先级（允许 P0/P1/P2/P3）: %s" % (fn, m.group(1), l[:80]))
        all_ids += ids
        p = [pris.count('P0'), pris.count('P1'), pris.count('P2'), pris.count('P3')]

        seen = set()
        for i in ids:
            if i in seen:
                report["dups"].append("%s:%s" % (fn, i))
            seen.add(i)
        if cfg.CHECK_GAPS:
            # 复合编号只按结尾数字部分检测，如 TC-GEN-EDIT02 → 前缀 TC-GEN-EDIT、序号 02
            byp = {}
            for i in ids:
                mm = re.match(r'^(.*?)(\d+)$', i)
                if mm and mm.group(1):
                    byp.setdefault(mm.group(1), []).append(int(mm.group(2)))
            for pre, nums in sorted(byp.items()):
                s = sorted(nums)
                if s != list(range(s[0], s[-1] + 1)):
                    report["gaps"].append("%s: TC-%s %d~%d 有断号" % (fn, pre, s[0], s[-1]))

        # 五列表 state 机校验（row5 横排 + 竖排两列双格式；2026-11-11 补竖排分支与 pipeline 版对齐——仓内册竖排全册误报修复）
        LAB5 = ('前置条件', '操作步骤', '预期结果', '判断依据', '测试方法')
        cur = None; state = 0; prev_table = False; vlabels = set()
        def flush(c, s, ln, vlab):
            if c and s != 3 and vlab != set(LAB5):
                miss = sorted(set(LAB5) - vlab)
                report["bad_blocks"].append("%s:%d:%s 表结构不完整(state=%d%s)" % (fn, ln, c, s, ('，竖排缺%s' % miss) if miss else ''))
        for idx, l in enumerate(lines, 1):
            m = tc_re.match(l)
            if m:
                flush(cur, state, idx, vlabels); cur = m.group(1); state = 0; prev_table = False; vlabels = set(); continue
            if cur is None:
                if fm_re and re.match(r'^#{2,3}\s', l):
                    hits = fm_re.findall(l)
                    if hits:
                        report["pollution"].append("%s:%d 标题含编号%s: %s" % (fn, idx, hits, l[:60]))
                continue
            s = l.strip()
            if state == 0 and s.startswith('| 前置条件 | 操作步骤 | 预期结果 | 判断依据 | 测试方法 |'):
                state = 1; prev_table = True; continue
            if state == 0 and s == '| 列 | 内容 |':
                prev_table = True; continue  # 竖排表头
            if state == 1 and re.match(r'^\|\s*-{3,}\s*\|', s):
                state = 2; prev_table = True; continue
            if state == 0 and prev_table and re.match(r'^\|\s*-{3,}\s*\|\s*$', s):
                continue  # 竖排分隔行（| --- |）
            if state == 2 and s.startswith('|'):
                cells = s.split('|')[1:-1]
                if len(cells) != 5:
                    report["bad_blocks"].append("%s:%d:%s 数据行列数=%d≠5" % (fn, idx, cur, len(cells)))
                else:
                    if not ('（源：' in cells[3] or '（源:' in cells[3]):
                        report["bad_blocks"].append("%s:%d:%s 判断依据无源引用" % (fn, idx, cur))
                    if fm_re:
                        for ci, cell in enumerate(cells[:3]):
                            hits = fm_re.findall(cell)
                            if hits:
                                report["pollution"].append("%s:%d %s 第%d格含编号%s" % (fn, idx, cur, ci + 1, hits))
                state = 3; prev_table = True; continue
            if state == 0 and s.startswith('|'):
                cells = s.split('|')[1:-1]
                if len(cells) >= 2 and cells[0].strip() in LAB5:
                    lab = cells[0].strip(); val = '|'.join(cells[1:]).strip()
                    vlabels.add(lab)
                    if lab == '判断依据' and '（源：' not in val and '（源:' not in val:
                        report["bad_blocks"].append("%s:%d:%s 判断依据无源引用(竖排)" % (fn, idx, cur))
                    if lab in ('前置条件', '操作步骤', '预期结果') and fm_re and fm_re.search(val):
                        report["pollution"].append("%s:%d %s %s含编号(竖排): %s" % (fn, idx, cur, lab, val[:50]))
                    continue
            if state == 3:
                if s.startswith('|') and prev_table:
                    report["bad_blocks"].append("%s:%d:%s 表后多余表格行(紧邻)" % (fn, idx, cur))
                    prev_table = True; continue
                if s.startswith('|') and not prev_table:
                    # TC 块之后隔空行的独立表格（对照表/速查表）：放行并结束本块监听
                    cur = None; state = 0; prev_table = False; continue
                prev_table = False; continue
        flush(cur, state, len(lines), vlabels)

        # 跨章撞号
        for pat in (r'DO\d{2}\d{4}', r'WD\d{2}\d{4}'):
            for tok in set(re.findall(pat, '\n'.join(lines))):
                collide.setdefault(tok, set()).add(fn)

        grand[0] += len(ids); grand[1] += p[0]; grand[2] += p[1]; grand[3] += p[2]; grand[4] += p[3]

    # ========== 阶段二：组装 ==========
    if not cfg.SECTION_SORT:
        parts = []
        for fn in cfg.FILES:
            p_ = '\n'.join(file_lines[fn]).rstrip()
            if parts and not cfg.PART_RULE and parts[-1].endswith('|'):
                parts[-1] += '\n'   # 上一分章以表格收尾时补空行：用例表格后不紧贴下一章头（标准 §3.3）
            parts.append(p_)
        blines = ('\n\n---\n\n' if cfg.PART_RULE else '\n').join(parts).split('\n')
        blines, ch_stats = _fill_counts(blines)
        body = '\n'.join(blines)
        # 章序连续性机检（G50/门禁§16，2026-11-17：原样拼接路径同样校验——节号连续+章穿插回现）
        _last_sec = {}
        _ch_seq = []
        for l in blines:
            m = re.match(r'^### (\d+)\.(\d+)\s', l)
            if not m:
                continue
            _ch_seq.append((m.group(1), m.group(2), int(m.group(1)), int(m.group(2))))
        _seen_ch, _cur_ch = set(), None
        for _ch, _sec_s, _chi, _seci in _ch_seq:
            prev = _last_sec.get(_chi)
            if prev is not None and _seci != prev + 1:
                report["structure"].append('[结构] 章内节号不连续: %d.%d 之后出现 %s.%s' % (_chi, prev, _ch, _sec_s))
            _last_sec[_chi] = _seci
            if _ch not in _seen_ch:
                _seen_ch.add(_ch); _cur_ch = _ch
            elif _ch != _cur_ch:
                report["structure"].append('[结构] 章节穿插回现: 章 %s 节 %s.%s 在章 %s 之后回现——疑章头位移/剪切连带损伤' % (_ch, _ch, _sec_s, _cur_ch))
                _cur_ch = _ch
    else:
        # ---- 小节全局重排模式 ----
        sections = []; ledgers = []
        for fn in cfg.FILES:
            lines = file_lines[fn]
            lidx = None
            for i, l in enumerate(lines):
                if l.startswith('## 附'):
                    lidx = i; break
            if lidx is None:
                body_l, ledger = lines, []
            else:
                body_l, ledger = lines[:lidx], lines[lidx:]
            if ledger:
                ledgers.append((fn, ledger))
            cur = None
            for l in body_l:
                m = re.match(r'^### (\S+)\s+(.*)$', l)
                if m:
                    if cur:
                        sections.append(cur)
                    cur = {'sid': m.group(1), 'title': m.group(2), 'body': [], 'src': fn}
                elif cur is not None:
                    cur['body'].append(l)
                elif l.strip():
                    report["structure"].append('[结构] %s 小节外孤行: %s' % (fn, l[:40]))
            if cur:
                sections.append(cur)

        seen_sid = set()
        for s in sections:
            if s['sid'] in seen_sid:
                report["structure"].append('[结构] 小节号重复 %s（%s）' % (s['sid'], s['src']))
            seen_sid.add(s['sid'])

        # 章序连续性机检（G50/门禁§16，2026-11-17 立；2026-11-17 DK-R5 修：分章按 TC 族切→同章节跨文件分布，文件收集序查连续必误报——改为全收集后按 (ch,sec) 排序再查真断号）
        _ch_seq = []
        for s in sections:
            m = re.match(r'^(\d+)\.(\d+)$', s['sid'])
            if not m:
                continue
            _ch_seq.append((int(m.group(1)), int(m.group(2)), s['sid'], s['src']))
        _ch_seq.sort(key=lambda x: (x[0], x[1]))
        _last_sec = {}
        for ch, sec, sid, src in _ch_seq:
            prev = _last_sec.get(ch)
            if prev is not None and sec != prev + 1:
                report["structure"].append('[结构] 章内节号不连续: %d.%d 之后出现 %s（%s）' % (ch, prev, sid, src))
            _last_sec[ch] = sec
        _ch_seq = [(str(c), sid, src) for c, _n, sid, src in _ch_seq]
        _seen_ch, _cur_ch = set(), None
        for ch, sid, src in _ch_seq:
            if ch not in _seen_ch:
                _seen_ch.add(ch); _cur_ch = ch
            elif ch != _cur_ch:
                report["structure"].append('[结构] 章节穿插回现: 章 %s（%s）在章 %s 之后回现——疑章头位移/剪切连带损伤（%s）' % (ch, sid, _cur_ch, src))
                _cur_ch = ch
        sections.sort(key=lambda s: _skey(s['sid'], report["structure"], s['src']))
        for s in sections:
            s['key'] = _skey(s['sid'], report["structure"], s['src'])
            s['n'] = sum(1 for l in s['body'] if tc_re.match(l))

        ch_counts = {}; ch_p = {}
        for s in sections:
            a = s['key'][0]
            ch_counts[a] = ch_counts.get(a, 0) + s['n']
            pd = _p_dist(s['body'])
            if a not in ch_p:
                ch_p[a] = [0, 0, 0, 0]
            for i in range(4):
                ch_p[a][i] += pd[i]

        def chap_head(a):
            t = cfg.CHAPTER_TITLES[a]
            n = ch_counts.get(a, 0)
            return '## %s%s' % (t, ('（%d条）' % n) if n > 0 else '')

        def chap_notes(a):
            outp = []
            if a in cfg.CHAPTER_NOTES and cfg.CHAPTER_NOTES[a]:
                outp.append(cfg.CHAPTER_NOTES[a].rstrip())
            if a in cfg.CHAPTER_NOTE_FILES and cfg.CHAPTER_NOTE_FILES[a]:
                outp.append(_read(os.path.join(cfg.BASE, cfg.CHAPTER_NOTE_FILES[a])).rstrip())
            return outp

        blocks = []
        cur_ch = None
        for s in sections:
            a = s['key'][0]
            if a != cur_ch:
                if cur_ch is not None:
                    for gap_a in range(cur_ch + 1, a):
                        if gap_a in cfg.CHAPTER_TITLES:   # 有章名但无小节的章（如 六、审核驳回（不适用））
                            blocks.append(chap_head(gap_a) + '\n\n' + '\n\n'.join(chap_notes(gap_a)) + ('\n\n' if chap_notes(gap_a) else ''))
                blocks.append(chap_head(a) + '\n\n' + '\n\n'.join(chap_notes(a)) + ('\n\n' if chap_notes(a) else ''))
                cur_ch = a
            title = re.sub(r'（\d+条）', '（%d条）' % s['n'], s['title'], count=1)
            blocks.append('### %s %s\n\n%s' % (s['sid'], title, '\n'.join(s['body']).rstrip('\n')))

        body = '\n\n'.join(blocks)
        # 附录A：造数台账汇总（从各分章文件尾部的 ## 附 块汇聚）
        if ledgers:
            ap = ['---\n\n## 附录A：造数台账汇总（分章，防撞对账用）\n']
            for fn, led in ledgers:
                name = fn[:-3] if fn.endswith('.md') else fn
                inner = list(led)
                if inner and inner[0].startswith('## '):
                    inner[0] = '### ' + name + ' 台账'
                ap.append('\n'.join(inner).rstrip('\n'))
            body = body + '\n\n' + '\n\n'.join(ap)
        for af in cfg.APPENDIX_FILES:
            if LINT:
                lint_issues.extend(LINT.lint_lines(_read(os.path.join(cfg.BASE, af)).split('\n'), af, mode='part', strict=lint_strict))
            body = body + '\n\n---\n\n' + _read(os.path.join(cfg.BASE, af)).rstrip()
        ch_stats = [(cfg.CHAPTER_TITLES[a], ch_counts.get(a, 0), tuple(ch_p.get(a, [0, 0, 0, 0])))
                    for a in sorted(set(list(ch_counts.keys()) + [k for k in cfg.CHAPTER_TITLES if k <= max(ch_counts.keys())]))]

    # 全册 TC 全局重号门禁（不能只按分章文件内 seen）
    from collections import Counter
    global_dups = [tc for tc, n in Counter(all_ids).items() if n > 1]
    if global_dups:
        report["dups"].extend('[全局] %s 出现 %d 次' % (tc, all_ids.count(tc)) for tc in global_dups)

    # ========== 阶段三：统计摘要与头部 ==========
    total_tc = grand[0]
    invalid_count = 0
    for fn in cfg.FILES:
        for l in file_lines[fn]:
            # 2026-12-16 修复：~~TC-xxx~~ 墓碑条不计入失效（其不在 total_tc 内，会差 1）
            # 判据必须与 tc_re 对齐：原来写死 '#### TC-' 前缀，漏掉 '####  TC-12'（多空格）与 '#### TC_074'（下划线）
            if tc_re.match(l) and '〔已失效' in l:
                invalid_count += 1
    sys_count = sum(1 for l in file_lines.get(cfg.SYS_FILE, []) if tc_re.match(l)) if cfg.SYS_FILE else 0
    def_count = sum(1 for l in file_lines.get(cfg.DEF_FILE, []) if tc_re.match(l)) if cfg.DEF_FILE else 0
    imp_count = sum(1 for l in file_lines.get(cfg.IMP_FILE, []) if tc_re.match(l)) if cfg.IMP_FILE else 0
    orig_count = total_tc - sys_count - def_count - imp_count
    effective = total_tc - invalid_count

    if sys_count or def_count or imp_count:
        summary_block = f"""
> **用例册统计摘要**（截至本次组装）
>
> | 维度 | 数量 | 说明 |
> | --- | --- | --- |
> | **用例总数** | **{total_tc}** | P0={grand[1]}/P1={grand[2]}/P2={grand[3]}/P3={grand[4]} |
> | 原始设计用例（一~十六章） | {orig_count} | 首次生成+首轮修复后版本 |
> | ↳ 已失效 | {invalid_count} | 预期被系统实现推翻，标题标〔已失效〕，场景由增量模块承接 |
> | ↳ 有效可执行 | {orig_count - invalid_count} | 含首轮已执行+待执行（计费章） |
> | 新增·系统与用例不符（SYS） | {sys_count} | 十七章：系统实现与原用例预期不一致的修正用例（挂老用例编号） |
> | 新增·缺陷数据场景（DEF） | {def_count} | 十八章：缺陷单引入的新增测试场景 |
> | 新增·实现行为固化（IMP） | {imp_count} | 十九章：需求未定义、系统已实现的合理行为固化 |
> | **有效可执行合计** | **{effective}** | = 总数 − 已失效；执行遇〔已失效〕跳过、以 SYS/DEF/IMP 对应条执行 |
"""
    else:
        summary_block = f"""
> **用例册统计摘要**（截至本次组装）
>
> | 维度 | 数量 | 说明 |
> | --- | --- | --- |
> | **用例总数** | **{total_tc}** | P0={grand[1]}/P1={grand[2]}/P2={grand[3]}/P3={grand[4]} |
> | 原始设计用例 | {orig_count} | 本次生成版本 |
> | ↳ 已失效 | {invalid_count} | {'尚未执行，无失效' if invalid_count == 0 else '标题标〔已失效〕，执行跳过（历史执行轮回写）'} |
> | ↳ 有效可执行 | {orig_count - invalid_count} | {'全部待执行' if invalid_count == 0 else '= 总数 − 已失效'} |
"""

    stat_rows = "\n".join("| %s | %d | %d | %d | %d | %d |" % (t, n, a, b, c, d) for t, n, (a, b, c, d) in ch_stats)
    total_line = f"| **合计** | **{grand[0]}** | **{grand[1]}** | **{grand[2]}** | **{grand[3]}** | **{grand[4]}** |"

    LEAD = _read_or(os.path.join(cfg.BASE, cfg.INTRO_FILE) if cfg.INTRO_FILE else '', '')
    if LEAD:
        LEAD = re.sub(r'^(# .*(?:\n|$))+', '', LEAD)  # 去文件级 # 标题行（成册 H1 由 TITLE 统一出具）
    PRE = _read_or(os.path.join(cfg.BASE, cfg.PRE_FILE) if cfg.PRE_FILE else '', '')
    FCONTENT = _read_or(os.path.join(cfg.BASE, cfg.FOOTER_FILE) if cfg.FOOTER_FILE else '', '')
    HEADER_EXTRA = _sub_placeholders(cfg.HEADER_EXTRA, grand)
    LEAD = _sub_placeholders(LEAD, grand)
    FCONTENT = _sub_placeholders(FCONTENT, grand)
    FOOTER = '\n---\n\n' + FCONTENT + '\n' if (cfg.FOOTER_FILE and not cfg.SECTION_SORT) else \
             ('\n\n' + FCONTENT.rstrip() + '\n' if (cfg.FOOTER_FILE and cfg.SECTION_SORT) else '')

    gov_line = ''
    if manifest_path:
        gov_line = '> **治理正本**：治理 JSON=%s' % manifest_path
        if strategy_path:
            gov_line += '；策略卡派生视图=%s' % strategy_path
    elif strategy_path:
        gov_line = '> **治理**：策略卡=%s（历史兼容视图）' % strategy_path
    HEADER = f"""# {cfg.TITLE}

{HEADER_EXTRA}

{gov_line}

{LEAD}

{summary_block}

| 章 | 条数 | P0 | P1 | P2 | P3 |
| --- | --- | --- | --- | --- | --- |
{stat_rows}
{total_line}
"""

    final = HEADER + ('\n\n' + PRE if PRE else '') + '\n\n' + body + FOOTER
    if FOOTER and not cfg.SECTION_SORT and body.endswith('|'):
        final = HEADER + ('\n\n' + PRE if PRE else '') + '\n\n' + body + '\n' + FOOTER   # 正文以表格收尾时不紧贴 --- 修改记录
    if LINT:   # 成册级：一级标题恰一个、统计摘要、章/节头条数、章号形态（分章阶段查不到的那几项）
        lint_issues.extend(x for x in LINT.lint_lines(final.split('\n'), os.path.basename(cfg.OUT), mode='book', strict=lint_strict)
                           if x['code'] in LINT.BOOK_CODES)
    report["lint"] = ['%s:%s:%s %s' % (x['file'], x['line'], x['tc'], x['msg']) for x in lint_issues if x['sev'] == 'E']

    ok = not (report["dups"] or report["gaps"] or report["bad_blocks"] or report["pollution"] or report["structure"] or
              report["lint"] or {k: v for k, v in collide.items() if len(v) > 1})
    if not ok:
        print('!! 组装存在门禁违例，拒绝写入正式输出')
        print(f"重号: {report['dups'] or '无'}")
        print(f"断号: {report['gaps'] or '无'}")
        print(f"五列表/源引用缺失: {len(report['bad_blocks'])} 处")
        for x in (report['bad_blocks'] or [])[:6]: print('  -', str(x)[:110])
        if report["lint"]:
            print(f"读册契约: {len(report['lint'])} 处（规则码见《MD用例册格式与展示标准_v1》§七）")
            for x in report["lint"][:10]: print('  -', str(x)[:150])
        print(f"正文/标题拍板编号污染: {len(report['pollution'])} 处")
        for x in (report['pollution'] or [])[:6]: print('  -', str(x)[:110])
        print(f"结构问题: {len(report['structure'])} 处")
        for x in (report['structure'] or [])[:6]: print('  -', str(x)[:110])
        for k, v in collide.items():
            if len(v) > 1: print(f"撞号: {k} -> {sorted(v)[:4]}")   # v 是集合：直接切片会抛 TypeError，致撞号明细打不出来
        sys.exit(1)
    if manifest_path:
        gov_script = _find_gov_script()
        fd, gov_tmp = tempfile.mkstemp(prefix='governance_candidate_', suffix='.md')
        os.close(fd)
        try:
            io.open(gov_tmp, 'w', encoding='utf-8').write(final)
            gov_cmd = [sys.executable, gov_script, '--manifest', manifest_path, '--md', gov_tmp]
            if cfg.HISTORICAL_EXEMPT: gov_cmd.append('--historical-exempt')
            if subprocess.run(gov_cmd).returncode != 0:
                print('!! 治理 JSON 与候选成册对账失败，拒绝写入正式输出')
                sys.exit(1)
        finally:
            try: os.remove(gov_tmp)
            except OSError: pass
    tmp_out = cfg.OUT + '.tmp'
    _write(tmp_out, final)
    os.replace(tmp_out, cfg.OUT)
    out = cfg.OUT

    # 输出报告
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
    print("=== 组装 ===")
    print(f"输出: {out}")
    print(f"总条数={grand[0]}  P0={grand[1]}  P1={grand[2]}  P2={grand[3]}  P3={grand[4]}")
    for t, n, p in ch_stats:
        print(f"  {t}: {n} 条 (P0={p[0]} P1={p[1]} P2={p[2]} P3={p[3]})")
    if cfg.INJECT_HEADS:
        print(f"注入合成章头: {list(cfg.INJECT_HEADS.keys())}")
    if cfg.SECTION_SORT:
        print("模式: 小节全局重排(SECTION_SORT)")
    if not cfg.CHECK_GAPS:
        print("断号门禁: 关闭(历史编号有意留空)")
    print(f"\n=== 结构门禁 ===")
    print(f"重号: {report['dups'] or '无'}")
    print(f"断号: {report['gaps'] or '无'}")
    print(f"五列表/源引用缺失: {len(report['bad_blocks'])} 处 {report['bad_blocks'][:10] or ''}")
    print(f"正文/标题拍板编号污染: {len(report['pollution'])} 处")
    for x in report["pollution"][:20]: print("  ", x)
    if report["structure"]:
        print(f"结构问题: {len(report['structure'])} 处")
        for x in report["structure"][:20]: print("  ", x)
    if LINT:
        n_e, n_w, _ = LINT.summarize(lint_issues)
        print(f"读册契约机检: 错误 {n_e}，提醒 {n_w}｜{LINT.dist_text(lint_issues)}｜{'严格' if lint_strict else '只查禁用级（历史豁免册）'}")
        for x in [i for i in lint_issues if i['sev'] == 'W'][:8]:
            print('  ', '[%s] %s:%s:%s %s' % (x['code'], x['file'], x['line'], x['tc'], x['msg'][:90]))
    cross = {k: sorted(v) for k, v in collide.items() if len(v) > 1}
    print(f"跨章订单/运单撞号: {cross or '无'}")
    print(f"\n=== 统计摘要 ===")
    print(f"总数={total_tc} 原始={orig_count} 失效={invalid_count} SYS={sys_count} DEF={def_count} IMP={imp_count} 有效={effective}")
    print(f"\n===> {'全绿' if ok else '存在违例，修复分章后重跑'}")
    if ok and cfg.AUTO_TIMELINE_ID:   # 2026-12-17 增：全绿即自动收口 generate 段
        _auto_timeline_end(cfg, total_tc)
    if not cfg.STRATEGY_CARD:
        print('⚠ 治理前置门：未配置策略卡（新需求按《测试策略与风险治理标准》必附；存量册豁免）')

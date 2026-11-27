# 外部参考价 AI 测试流程执行统计表（通俗版：8 列 × 11 流程行，纯文本无公式）
import os

try:
    import openpyxl
except ImportError:
    import subprocess, sys
    subprocess.check_call([sys.executable, "-m", "pip", "install", "--quiet", "openpyxl>=3.1.0"])
    import openpyxl

from openpyxl.styles import Font, PatternFill, Alignment, Side, Border

def xl_color(css_hex: str) -> str:
    value = css_hex.removeprefix("#").upper()
    if len(value) != 6:
        raise ValueError(f"Expected #RRGGBB, got: {css_hex}")
    return "FF" + value

XL_HEADER_BG = xl_color("#4472C4")   # 商务蓝表头
XL_TOTAL_BG  = xl_color("#2F5597")   # 合计行深蓝
XL_LIGHT     = xl_color("#D9E2F3")   # 浅底
XL_BORDER    = xl_color("#BFBFBF")
thin_side = Side(style="thin", color=XL_BORDER)
border_all = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)

# ---- 数据（通俗版）----
HEADERS = ["需求", "模型", "流程", "耗时多久", "原因", "卡点是什么", "根因分析", "解决方案"]

ROWS = [
    ["外部参考价", "glm5.3", "答疑", "约 0.5 天（含等待拍板）",
     "需求写在蓝湖的原型图里，AI 先把原型背后的源码完整提取出来，再按标准流程一条条向用户提问确认",
     "蓝湖页面有安全限制，AI 打不开里面的内容框，长文字还显示不全，没法直接读需求",
     "原型网站的内容装在受限制的内嵌框架里，外部工具读不到",
     "直接读取原型背后的源文件绕开限制；采用「一次只问一个问题」逐条确认，8 个问题全部由用户拍板"],
    ["外部参考价", "glm5.3", "用例生成", "约 0.5 天（3 轮迭代）",
     "第一版只写出 27 条，太少；经用户两次追问后补齐到 286 条",
     "第一轮没用上公司内部的测试标准，用例覆盖不全",
     "没有加载公司沉淀的测试方法库（经典设计方法、报价业务规则、交付质量标准）",
     "接入公司三级标准重新生成：27→229→266→286 条（最重要 99 / 次要 167 / 一般 20），并按 7 个功能章节拆分成册"],
    ["外部参考价", "glm5.3", "质疑", "约 2 小时",
     "按流程要求，由另一个独立视角的 AI 给生成的用例「找茬」",
     "两道独立检查各发现 1 处不达标；期间 GitHub 密码变更，代码仓库临时连不上",
     "用例覆盖检查有漏项；仓库登录凭证失效",
     "质疑方独立重新推导并逐条比对，补齐缺口后复检全部通过，出具合格证书（11-19 11:20 签发）"],
    ["外部参考价", "glm5.3", "生成交付物", "约 1 小时",
     "组装用例总册 + 7 个分章 + 测试前数据准备 + 合格证书",
     "无",
     "—",
     "总册 + 分章两种形态一起交付，执行时按章节取用更方便"],
    ["外部参考价", "glm5.3", "ai测试执行-界面", "11-19 10:39~17:05，约 6.5 小时",
     "AI 像真人一样直接操作真实浏览器，分 6 轮跑用例，中途切换总部/长沙网点两种账号视角，登录过期自动重登",
     "弹窗显示判断出错；点下拉框被底部按钮挡住；一开始操作到了旁边嵌入的「录单」页面；删数据时点错按钮",
     "系统前端组件的报错方式很特殊（必填项出错时是字段名标红，不是常规红色提示文字）；页面里同时嵌了多个子页面，容易点错",
     "把踩过的坑封装成一套可复用的操作脚本，统一规则：看弹窗自身宽度判断是否显示、直接点控件本身（不按屏幕坐标点）、按页面地址精确锁定要操作的子页面"],
    ["外部参考价", "glm5.3", "ai测试执行-脚本", "与界面执行穿插约 4 小时",
     "批量类用例（判重 20、导入 10、导出 8、新增字段 102、系统 11、匹配计费 90 条）改用脚本直接调后台接口，效率更高",
     "导入文件总报「日期解析异常」；生成的 Excel 文件损坏；模拟请求时筛选条件全部不起作用；AI 用量到顶被迫中断",
     "导入模板里的日期必须用 Excel 特殊日期格式存；生成文件时边读边写同一个文件导致损坏；模拟请求时用错请求格式，后台就忽略了所有筛选条件；平台 5 小时用量上限",
     "照官方模板格式重新生成文件；先把文件完整读进内存再写出；保留原始请求格式重发；到限额后从断点继续跑"],
    ["外部参考价", "glm5.3", "问题反馈", "贯穿全程约 1.5 小时",
     "生成阶段 17 个问题 + 执行阶段 16 个问题 + 第 6 轮新增 5 个问题，边执行边记录",
     "最严重的是「系统允许重复录入一模一样的报价」，需要产品确认是缺陷还是故意设计",
     "13 项信息完全相同、有效期还重叠的两条报价，系统不拦截照单全收（新增、修改、批量导入三种方式都验证过）",
     "三种方式的证据都留全了，写成问题单等用户/产品拍板"],
    ["外部参考价", "glm5.3", "ai复测", "约 1 小时（穿插执行）",
     "有 3 条用例第一次判错了，需要重新验证",
     "页面提示文字一闪而过没抓到；多项必填同时标红，分不清是哪项报错；刷新后内容没加载完就下了判定",
     "提示文字是异步短暂显示的；多字段同时报错难归因；页面加载需要时间",
     "严格补测：先把基本信息填满、再故意制造错误，抓到明确的错误提示文字，8 项复测全部通过；1 条由「失败」改判「通过」"],
    ["外部参考价", "glm5.3", "ai分析判断问题优先级", "约 0.5 小时",
     "给匹配计费章的 90 条用例定级，并给所有发现的问题排优先级",
     "需求里定义的「查价接口」在测试环境没有部署，28 条用例没法真正执行",
     "测试环境未上线该接口（把前端代码和后台所有可能的接口地址都搜遍了，确认不存在）",
     "62 条改从报价管理页的数据侧面间接验证（1279 条报价的生效状态分布、有效期首尾两天都算有效、重量段规则等），28 条明确标记「被环境挡住」，不用别的接口冒充查价结果"],
    ["外部参考价", "glm5.3", "人工复核", "未开始（等输入）",
     "有 4 件事需要人提供：重复报价是否算缺陷的拍板、查价接口文档、运单费用明细接口、三个不同权限的测试账号",
     "这些输入还没就绪",
     "环境和账号资源不归 AI 控制",
     "已列好所需清单，用户回复后补测剩余用例"],
    ["外部参考价", "glm5.3", "合计", "生成侧约 1 个工作日 + 真机执行 6.5 小时（均在 1 天内完成）",
     "286 条用例从需求提取到全部出结论，全程约 2 个工作日",
     "最大卡点是查价接口没部署（28 条被挡住）",
     "测试环境缺接口 + 系统没实现重复报价拦截",
     "286 条全部有结论：196 条严格判定（通过/失败）、62 条数据侧面验证、28 条被环境挡住待补测"],
]

# ---- 建表（锚点：第1行标题、第2行表头、第3~13行数据、第15行脚注） ----
wb = openpyxl.Workbook()
ws = wb.active
ws.title = "流程执行统计"

# 标题行
ws.merge_cells("A1:H1")
ws["A1"] = "外部参考价 AI 测试流程执行统计表"
ws["A1"].font = Font(bold=True, size=14, color=xl_color("#1F3864"))
ws["A1"].alignment = Alignment(horizontal="center", vertical="center")
ws.row_dimensions[1].height = 26

# 表头行
for c, name in enumerate(HEADERS, start=1):
    cell = ws.cell(row=2, column=c, value=name)
    cell.font = Font(bold=True, color="FFFFFFFF")
    cell.fill = PatternFill("solid", fgColor=XL_HEADER_BG)
    cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    cell.border = border_all

# 数据行（含合计行强调）
n_rows = len(ROWS)
for i, row in enumerate(ROWS):
    r = 3 + i
    is_total = (i == n_rows - 1)
    for c, val in enumerate(row, start=1):
        cell = ws.cell(row=r, column=c, value=val)
        cell.border = border_all
        if is_total:
            cell.font = Font(bold=True, color="FFFFFFFF")
            cell.fill = PatternFill("solid", fgColor=XL_TOTAL_BG)
        else:
            cell.font = Font()
            if i % 2 == 1:
                cell.fill = PatternFill("solid", fgColor=XL_LIGHT)
        if c in (1, 2):  # 需求/模型 居中
            cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        elif c == 3:     # 流程 居中加粗
            cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
            if not is_total:
                cell.font = Font(bold=True)
        else:            # 长文本列左对齐换行
            cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)

# 脚注（隔一行，避免被一并复制进正表）
note = ws.cell(row=3 + n_rows + 1, column=1,
    value="注：生成侧（答疑→交付物）跨多个会话完成，按工作日估算；真机执行侧有逐轮时间记录（11-19 10:39~17:05），6.5 小时为可信数据。")
note.font = Font(size=9, italic=True, color=xl_color("#808080"))

# 列宽（长文本列宽 + 换行；通俗版文字更长，适当加宽）
widths = {"A": 11, "B": 9, "C": 17, "D": 22, "E": 36, "F": 34, "G": 36, "H": 44}
for col, w in widths.items():
    ws.column_dimensions[col].width = w

ws.freeze_panes = "A3"

wb.properties.title = "外部参考价 AI 测试流程执行统计表"

out = "/Users/kimfang/WorkBuddy/ai测试agent/aiagentqa_test/外部参考价_AI测试流程执行统计表.xlsx"
wb.save(out)
print("SAVED:", out)
print("rows(data):", n_rows, "cols:", len(HEADERS))

from pathlib import Path

try:
    import openpyxl
except ImportError:
    import subprocess
    import sys
    subprocess.check_call([sys.executable, "-m", "pip", "install", "--quiet", "openpyxl>=3.1.0"])
    import openpyxl

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter


def xl_color(css_hex: str) -> str:
    value = css_hex.removeprefix("#").upper()
    if len(value) != 6:
        raise ValueError(f"Expected #RRGGBB, got: {css_hex}")
    return "FF" + value


XL_HEADER = xl_color("#D9EAF7")
XL_SUBHEADER = xl_color("#EAF2F8")
XL_TOTAL = xl_color("#FFF2CC")
XL_BORDER = xl_color("#A6A6A6")
XL_TEXT = xl_color("#1F2937")
XL_WHITE = xl_color("#FFFFFF")

output = Path("/Users/kimfang/WorkBuddy/ai测试agent/aiagentqa_test/平台价格_AI测试流程复盘.xlsx")
wb = Workbook()
wb.properties.title = "平台价格 AI测试流程复盘"
ws = wb.active
ws.title = "流程复盘"

headers = ["需求", "模型", "流程", "耗时多久", "原因", "卡点是什么", "根因分析", "解决方案"]
rows = [
    ["平台价格", "gpt-5.6-sol", "答疑", "约1轮集中拍板", "澄清范围、账号、租户、机构、执行方式与数据准备权限", "需求原文含多项业务口径，且第5、6项后续被明确移出范围", "未先锁定范围会导致用例数量和执行目标漂移", "按用户拍板统一采用推荐口径，最终锁定蓝湖第1至第4项，共190条；明确所有业务操作走UI"],
    [None, None, "用例生成", "已完成", "将需求拆分为NEW、IO、STA、QRY、SEC等章节并形成190条计划", "模板格式、章节范围、字段和派生Excel需同时一致", "只生成Markdown不足以直接评审和执行，派生件也必须同步", "按模板生成用例册、分章材料和Excel派生清单，并进行总数与章节对账"],
    [None, None, "质疑", "多轮，已完成主要门禁", "对规格保真、覆盖、金额/状态、前置条件和执行可判定性进行复核", "部分断言存在弱判定或前置数据未落实，不能直接开批", "执行器若只验证控件可点或结果为子集，容易产生伪通过", "逐条修正规格和断言，要求集合相等、明确前置、真实UI证据和失败分类"],
    [None, None, "生成交付物", "已完成基础交付", "输出用例文档、分章文件、治理材料及Excel清单", "工具曾存在自报全绿但派生字段为空的风险", "治理JSON位置或模板识别错误会造成Excel假绿", "独立检查关键列和总数，不只信脚本输出；确保文档、Excel和执行规格一致"],
    [None, None, "ai测试执行-界面", "持续多轮执行，当前仍在收口", "190条均已被执行器遍历，并对未有效完成项持续复跑", "弹框遮罩、下拉浮层、价格段加号、输入失焦、日期控件、iframe重建、机构页头等多次阻断", "执行器最初按文案猜控件、复用失效frame、未区分提示与业务弹框，导致误阻断和停批", "已实现意外弹框自动关闭、提示等待消失、动作重试；按真实DOM定位下拉和末行加号；每次关键动作保留账本证据"],
    [None, None, "ai测试执行-脚本", "多轮修复与回归", "脚本负责190条计划对账、UI编排、账本、停批保护和断点续跑", "多价格段曾按5列映射，日期区间被误解析为重量区间，空值被写成字面量“空”", "页面真实结构为起点只读+4个输入；部分值需Tab失焦后才触发联动；解析规则过宽", "修为4列映射并逐格失焦；排除日期误解析；空/为空/留空/null统一为空字符串；增加--after和章节/单条复跑"],
    [None, None, "问题反馈", "随执行实时记录", "将业务失败、测试数据阻断、账号权限阻断和执行器异常分开", "旧账本中BLOCKED、NOT_EXECUTED和普通失败曾容易被混为“已完成”", "状态分类不严会把执行器问题误报为产品缺陷，或把停批补记算作执行", "账本保留failure_class、failed_step和证据；停批后的NOT_EXECUTED不计为已执行，执行器异常必须修复后复跑"],
    [None, None, "ai复测", "进行中", "已对弹框、选择框、价格段、日期、空值及QRY入口等修复做定向复测", "QRY、STA、IO、SEC仍有固定测试数据、导入导出流程、专属动作和多账号权限场景待收口", "190条“遍历完成”不等于190条“有效执行完成”", "按同因聚类复测：QRY专属策略已补齐并清除未实现类异常；继续处理STA、IO、SEC，执行器异常不保留为最终结果"],
    [None, None, "ai分析判断问题优先级", "持续进行", "优先处理会批量污染结果的执行器问题，再处理单条业务差异", "QRY曾26条同因失败，STA/IO/SEC存在批量阻断", "共同原因通常意味着执行策略或数据前置缺口，不应直接形成大量产品缺陷", "优先级顺序：执行器批量异常 > 环境/账号 > 测试数据前置 > 真实业务失败；相同原因聚类后定向修复复跑"],
    [None, None, "人工复核", "待最终结果收口后完成", "需人工确认真实FAIL、权限边界、导入导出结果及最终缺陷清单", "当前仍有测试数据和独立账号条件不足，部分业务失败尚未完成二次通道复核", "缺少人工终审时不能把自动化账本直接当最终质量结论", "待执行器问题清零后，逐条复核FAIL/BLOCKED证据，确认缺陷、环境问题或需求口径，再形成最终报告"],
    [None, None, "合计", "自需求澄清至当前约1天，仍在执行收口", "已完成需求范围、190条用例、交付物和全量遍历；有效执行结果仍在复测收敛", "主要剩余为STA/IO/SEC专属动作、固定测试数据、多账号权限和真实失败复核", "核心瓶颈不是用例数量，而是执行器与真实DOM/业务前置之间的适配", "继续按“修执行器→复跑受影响用例→聚类审计→人工终审”闭环；未有效完成项不计入完成率"],
]

# Layout anchors: row 1 header, rows 2-12 detail/total.
for col, value in enumerate(headers, 1):
    cell = ws.cell(1, col, value)
    cell.fill = PatternFill("solid", fgColor=XL_HEADER)
    cell.font = Font(bold=True, color=XL_TEXT)
    cell.alignment = Alignment(horizontal="center", vertical="center")

for r_idx, row in enumerate(rows, 2):
    for c_idx, value in enumerate(row, 1):
        cell = ws.cell(r_idx, c_idx, value)
        cell.font = Font(color=XL_TEXT, bold=(r_idx == 12))
        cell.alignment = Alignment(horizontal="center" if c_idx <= 4 else "left", vertical="center", wrap_text=True)
        if r_idx == 12:
            cell.fill = PatternFill("solid", fgColor=XL_TOTAL)
        elif c_idx in (1, 2, 3):
            cell.fill = PatternFill("solid", fgColor=XL_SUBHEADER)

ws.merge_cells("A2:A12")
ws.merge_cells("B2:B12")
ws["A2"].alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
ws["B2"].alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)

thin = Side(style="thin", color=XL_BORDER)
for row in ws.iter_rows(min_row=1, max_row=12, min_col=1, max_col=8):
    for cell in row:
        cell.border = Border(left=thin, right=thin, top=thin, bottom=thin)

widths = [14, 16, 22, 25, 42, 48, 48, 58]
for i, width in enumerate(widths, 1):
    ws.column_dimensions[get_column_letter(i)].width = width
ws.row_dimensions[1].height = 32
for r in range(2, 12):
    ws.row_dimensions[r].height = 70
ws.row_dimensions[12].height = 82
ws.freeze_panes = "C2"
ws.auto_filter.ref = "C1:H12"
ws.sheet_view.showGridLines = False
ws.page_setup.orientation = "landscape"
ws.page_setup.fitToWidth = 1
ws.page_setup.fitToHeight = 0
ws.print_title_rows = "1:1"
ws.print_area = "A1:H12"

wb.save(output)
print(output)

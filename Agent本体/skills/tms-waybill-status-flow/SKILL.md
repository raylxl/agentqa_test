---
name: tms-waybill-status-flow
description: 鲸天运单状态造数——按路由逐节点跑扫描（收件→发件→到件→派件→签收），把一张运单推进到「已录单/已收件/转运中/派件中/已签收」任意目标状态，且每个状态可批量造、可续跑、可回读断言。当用户说"下几个测试单/造几张已签收的单/要一张派件中的运单/造转运中数据/按状态批量造运单/把这张单推进到已签收/造收派签数据"时使用。自带录单能力，一条命令从零产出目标状态的运单号。
---

# 鲸天运单状态造数（收→发→到→派→签 全链路）

给测试准备**指定状态**的运单。一条命令从录单开始，按运单路由逐节点跑扫描，推进到目标状态，并回读数据库状态码作断言。2026-12-14 实测五状态一次全绿。

## 一句话用法

```bash
cd scripts
python wb_status_cli.py build --target "已录单,已收件,转运中,派件中,已签收" --sender-mobile 15000862256
```

产出：5 张运单号 + 实际状态 + 状态码，落盘 `out/waybills_<手机>_<时间戳>.json`。

## 三个子命令

| 命令 | 用途 | 示例 |
|---|---|---|
| `build` | 录单 + 推进到目标状态（从零造） | `build --target 已签收 --sender-mobile 15000862256` |
| `advance` | 拿已有运单号推进（断点续跑） | `advance --waybill 800503265237 --target 已签收` |
| `status` | 只查状态，不改动 | `status --waybill 800503264880` |

常用参数：

| 参数 | 说明 |
|---|---|
| `--target` | 目标状态，逗号分隔可多选：`已录单,已收件,转运中,派件中,已签收` |
| `--count` | 每个目标状态造几张，默认 1 |
| `--sender-mobile` | 寄件人手机（必填） |
| `--sender-name` / `--receiver-name` / `--receiver-mobile` | 覆盖寄件人姓名、收件人 |
| `--template` | 录单请求体模板，默认 `assets/record_body.json` |
| `--wait` | 单步状态等待上限秒，默认 45 |
| `--org` | 操作网点编码；build 默认取模板寄件网点 |

## 五状态与实现路径（实测口径）

| 目标状态 | 状态码 | 怎么到达 |
|---|---|---|
| 已录单 | 90 | 只录单，不做任何扫描 |
| 已收件 | 110 | 寄件网点【收件扫描】 |
| 转运中 | 200 | 收件 → 寄件点【发件扫描→下一部门】→ 下一部门【到件扫描】 |
| 派件中 | 510 | 上续逐节点发件/到件 → 末网点【到件扫描】→【派件扫描】 |
| 已签收 | 600 | 上续 →【签收确认】+【签收上传】两步 |

## 路由自动推导（不写死网点）

`发件扫描的下一部门` 从运单详情现取，步骤：

```
GET /waybills/web/waybill/details?waybillNo=<单号>
  → result.detailRouteItem.fullPathList   （或 allStaticRoutes.fullPathList）
  → [{code:7890,name:...}, {code:024002,...}, {code:412345,...}, {code:436780,...}]
```

节点序列 `n0 寄件网点 → n1 首分拨 → … → n_last 派件网点`，发件时 `nextOrgCode = 当前节点下标+1`。所以**换线路、换网点都不用改代码**，只要模板里的寄件网点/收件地址对应一条有路由的线路。

## 五个接口的硬约束（踩坑必看）

| 约束 | 现象 | 处置 |
|---|---|---|
| **请求头必须带 `dataSource: PC`** | `code=30002 数据来源不能为空` | 收件/发件/到件/派件/签收上传全部要带 |
| **到件扫描必须带 `priorOrgCode`** | 缺了到不了件 | 传上一节点 code（= 当前下标-1） |
| **签收必须两步** | 只做 confirm 状态停在 510 | `signConfirmBatch` → `signDataUpload`，后者带 s3 key |
| **登录网点必须等于操作网点** | `WAYBILL_ERROR_00000601 登录网点和寄件网点不一致` | 每个网点的扫描前先 `changeOrg`，且**账号要有该网点权限** |
| **扫描后 DB 状态有 1~3s 延迟** | 立刻按旧状态判断会重复扫描 → `code=30002 操作过于频繁` | 每步扫描后 `wait_advance()` 等状态离开旧值再走下一步 |

## 账号要求（最容易卡住的地方）

造数必须用**寄件网点自己的账号**登录，否则录单直接报 `00000601`。

默认兜底账号（测试环境专用）：`13764213409 / 123456` → 有 `7890`（卢传奇阜阳一级网点）权限。

换网点时在同目录放 `accounts.json`：

```json
{
  "7890":   {"user": "<测试账号手机号>", "pass": "<测试口令>"},
  "400001": {"user": "<测试账号手机号>", "pass": "<测试口令>"}
}
> 账号/口令不得写进仓内：放 accounts.json（不入库）或 JT_ACCOUNTS 环境变量；兜底读 JT_TEST_USER / JT_TEST_PASSWORD。
```

或用环境变量 `JT_ACCOUNTS`（JSON 字符串）。没配到专用账号会退到 `_default`。

> ⚠ **不要用 `jingtian-token` 技能的默认 token 造数**：那个账号（总部测试账号（手机号见 credentials.json））是总部口径，切 7890 会报「组织不存在,无法切换」。本技能按网点账密现登，不走共享 token 缓存。

## 状态断言口径

`接口 code=200 ≠ 状态推进成功`。断言一律回读数据库：

```sql
SELECT waybill_current_status, waybill_current_status_code,
       transport_status, sign_status, sign_time
FROM ztocc_buss_waybill.ztocc_tms_waybill
WHERE waybill_no = ?
```

状态码对照：`90 已录单 / 110 已揽收 / 200 首中心到件 / 470 末一级到件 / 510 派件中 / 600 已签收`。

DB 凭证从 `公司包/agent-secrets.json` 的 `db_pwqsdb` 段自动读（只读）。缺凭证时退化为接口查状态，此时拿不到状态码，只能看文案。

## 作为库调用

```python
from waybill_flow import WaybillFlow, DbProbe
import jt_session

token = jt_session.get_token_for_org("7890")     # 按网点取号
db = DbProbe("10.7.76.156", 3306, "ztocc_rw", "<pass>")

flow = WaybillFlow(token, db=db)
flow.prepare("800503265237")                      # 拉路由 + 定位当前节点
snap = flow.to_status("已签收")                    # 幂等推进 + 断言
print(snap["status_name"], snap["code"])          # 已签收 600
```

`to_status` 是**幂等**的：已经到达目标状态直接返回；中途状态会从当前位置续跑，不会重头再扫。

## 五状态以外

`to_status` 只认 5 个规范目标。若需要中间态（如 `末中心到件 400`），直接用底层单步：

```python
flow.prepare(wb)
flow.scan_receive(0)          # 收件
flow.scan_send(0)             # 发件 → 路由下一节点
flow.scan_arrive(1)           # 到件
flow.scan_dispatch()          # 派件
flow.scan_sign()              # 签收（两步一起）
```

## 文件

```
tms-waybill-status-flow/
├── SKILL.md
├── scripts/
│   ├── wb_status_cli.py       # CLI 入口（build/advance/status）
│   ├── waybill_flow.py        # 核心引擎 WaybillFlow + DbProbe
│   ├── jt_session.py          # 按网点取账号登录 + 切组织
│   └── accounts.json          # （可选）网点→账号映射
├── assets/
│   └── record_body.json       # 录单请求体模板（7890→436780 线路）
└── out/                       # 造单结果 JSON
```

## 与其他技能的关系

- 造完单要跑品控（差错/问题件/工单/仲裁）→ 用 `tms-error-regression` / `tms-arbitration-flow`
- 只需浏览器录单不要状态推进 → 用 `tms-waybill-record`
- 换线路 → 改 `assets/record_body.json` 的 `sender.sendOrgCode` 与 `consignee` 地址，路由会自动跟着变

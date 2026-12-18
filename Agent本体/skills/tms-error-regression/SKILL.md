---
name: tms-error-regression
description: 冷链TMS差错业务全流程回归（已实测跑通）。两条路径：处理完成路径（产生罚款，三层确认）与不受理路径（免罚结案）。流程：青浦录单→青浦发布差错→九龙坡申诉→总部处理(complete/reject)。自包含 Node.js+Playwright 脚本，断言 save/saveOrUpdate/apealError/handleError 接口 code=200 + toast 文案 + 完结出列。当需要回归差错业务流程、验证罚款/免罚分支时使用。
---

# 冷链 TMS 差错回归 Skill（实测 PASS 144.9s）

来源：用户平台已验证的差错回归（原 ID：SK-68454966 处理完成 / SK-68455503 不受理），脚本原样移植 + 入口适配（token/附件支持双部署方式）。

## 两条回归路径

| 路径 | --mode | 流程 | 结果 |
|---|---|---|---|
| 处理完成 | `complete`（默认） | 青浦录单→青浦发布差错→九龙坡申诉→总部处理完成（填罚款金额100+处理完成按钮+嵌套确认弹窗二次确认） | 三层确认产生罚款 |
| 不受理 | `reject` | 同上流程，总部处理点「不受理」 | 不产生罚款，申报方可再申报（R-305） |

## 运行

```bash
# 方式1: skill 目录内直接跑(需 node + @playwright/test 已安装)
cd scripts
export TMS_TOKEN=<token>                     # 或建 .env 写 AUTH_TOKEN=<token>
npm i @playwright/test                       # 首次
node error-regression.js --mode=complete     # 处理完成路径
node error-regression.js --mode=reject       # 不受理路径
node error-regression.js --mode=complete --headed   # 有头模式调试

# 方式2: 兼容原平台部署(ui-automation 目录 + .env + artifacts/explore/)
# 在 ui-automation 目录下 node .error-regression.js 行为不变
```

- 附件：`scripts/test-attach.png`（申诉/申报附件上传用，已随包携带；原平台路径 artifacts/explore/test-attach.png 自动回退）
- 产物：`artifacts/regression/<时间戳>-<mode>/`：result.json（含 waybillNo、分步耗时 timings、接口日志 respLog、PASS/FAIL）+ final.png + nested-confirm.png
- 退出码：0=PASS，1=FAIL，2=缺 token

## 脚本内步骤（自包含，约 145s）

1. **登录+首页就绪**：`?token=` URL 参数直登（与 WorkBuddy 的 localStorage 注入不同，脚本自带）；就绪判据 `input[name="fastSearchRef_left"]` 可见
2. **切组织→青浦CS1**：`.el-dropdown .drop-wrapper`（aria-controls 找 org-item）→确认弹窗→13s→reload
3. **① 录单**：菜单搜索「网点录单」→智能填写（张三/李四 + 点【识别】）→物品/包装类型下拉→规格 `20*30*40*1`→名称/重量→保价否→**固定坐标点保存(1827,137)**→监听 `waybill/save` 响应抓运单号→toast「保存成功」
4. **② 发布差错**：品控工作台(操作)→**差错卡片**（.card .card-title，重试4次+切换就绪校验：表头含差错编号/申报时间）→【发布】→运单号 JS setter→**责任机构搜「重庆九龙坡」选 987763 行**→差错类型/类别（选非 disabled 第一项）→异常数1→问题描述→附件→【申报】→`errorManage/saveOrUpdate` 200+「申报成功」
5. **③ 九龙坡申诉**：切九龙坡组织→差错列表搜单→行【申诉】→全屏弹窗：申诉原因 textarea（JS setter）+附件+【确定】→`apealError` 200+「申诉成功」
6. **④ 总部处理(MODE)**：新开页→切总部→差错列表→行【处理】→处理说明→
   - complete：罚款表每行金额填100（fill+Tab）→【处理完成】→**嵌套确认弹窗二次【确认】**→`handleError` 200+「处理成功」
   - reject：【不受理】→确认弹窗→`handleError` 200

## 断言体系（区别于仲裁 skill 的点）

- **接口级**：每个关键动作 `waitResponse` 监听对应 POST（save/saveOrUpdate/apealError/handleError）且校验响应体 `code==="200"`，超时/非200 即 FAIL
- **toast 级**：`waitToast` 轮询 `.el-message__content` 可见文本（保存成功/申报成功/申诉成功/处理成功/上传成功）
- **出列级**：查询后目标行 `tr:has-text(waybill)` 可见
- **结果文件**：result.json 含 timings 分步耗时，可直接对比回归耗时漂移

## 与其他 skill 的关系

- 业务规则：R-305（差错编号规则、必填校验、异常数≤件数、已签收不可申报、不受理后可再申报、72H 申诉）→ `tms-qa-kit/references/业务规则库.md`
- 录单页操作知识详情：`tms-waybill-record`（本脚本录单段是精简版，固定坐标保存是它独有的做法）
- 仲裁全流程：`tms-arbitration-flow`
- token 有效期坑（408 无效令牌/浏览器403卡「资源加载中」）：见 tms-arbitration-flow/01_health_check.py

## 已知注意

- 录单保存用的是**固定坐标点击 (1827,137)**，分辨率 1920×1080 下验证通过；换分辨率需改回按钮文本定位（参考 tms-waybill-record 的做法：可见「保存」按钮取最后一个）
- 责任机构硬编码搜「重庆九龙坡」选编码 987763 的行；组织名/编码变化需同步改 ORG_JLP 与该行
- `?token=` URL 直登与 localStorage 注入是两种登录方式，均可用；token 过期表现：queryDetailInfo 403 / 一直加载中（换 token 即可）

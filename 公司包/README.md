# 公司包 —— 公司家底（永不出门）

> 2026-11-14 立（用户拍板"所有涉及公司层的都迁移：方法留手艺包、连接信息留公司层"）。
> **整包列入分发禁发清单**（agent-company.json `分发.禁发清单`）；发版/外发任何文件前跑双机检。

## 内容

| 文件/目录 | 说明 |
|---|---|
| `agent-company.json` | 公司适配配置：paths/naming/standards/环境/域词/白名单/分发/**路径迁移别名**；技能与脚本运行时现读（改完无需重开会话）；修改按硬规则 8 宣告 |
| `agent-secrets.json` | **明文账密/DB 连接信息唯一落点**（jt_login/jt_login_2/pm_login/db_pwqsdb/weknora）：任何技能/文档/报告/memory 禁复述其中明文；**JS 脚本统一经 `jt_exec/pw_layered/cred_loader.js` 按名读取**（account/applyEnv/fillLogin），代码里禁写明文；登录脚本运行时按文件名逐级定位（目录改名不影响） |
| `company_wordlist.json` | 发版机检词表（公司专名/内网域名），配合手艺包 03_检查脚本使用 |
| `param_check.py` + `param_snapshot.json` | 参数化护航：快照 48 值零丢失校验；目录搬迁/改名经「路径迁移别名」换算后判定 |
| `secret_patterns.json` | 公司层明文密钥形态（Zto@/o8L_/QC_ 等，**只放正则不放真值**）；`Agent本体/tools/secrets_audit.py` 自动加载 |
| `开发代码库接入说明_v1.md` | 同事换/接自己的 git 开发代码库操作指引（clone→改 integrations.dev_git 两字段→验证；含权限/多产品线/app_map 重抓说明） |
| `开发知识库接入说明_v1.md` | weknora 知识库接入（默认零配置可用；换库/换环境改 url；token 走 secrets；卡片永不替代拍板） |
| `skills\` | 9 个环境/业务技能（jingtian-login / jingtian-org-switch / jingtian-tenant-switch / pm-center-login / devops-login / zbase-login / zbase-log-query / wms-pc-ops / wms-wave-review）：公司专属，经用户级联接被各宿主发现 |
| `skills\wms-wave-review` | WMS「按波次复核」知识库+接口脚本（配置源头/作业链路/补打/查询/故障排查/接口契约，7 篇 references）。**接口凭据走 `scripts/config.json`，该文件已 ignore，仓库只留 `config.example.json`** |
| `skills\wms-pc-ops` | WMS 后台 PC 页面操作 CLI（19 命令：下单/波次/释放/拣货/配货模式 CRUD/SKU 箱规/全链路 flow）。浏览器 profile、登录快照、执行报告均在 `~/.workbuddy/wms-pc-ops/`，**不进仓** |

## 纪律

1. 凭证只进 `agent-secrets.json`，别处一律写"读凭证文件 xx 字段"；JS 统一 `require('.../cred_loader.js').account('键名')`，新增账号在 secrets 加同名键，禁在脚本里写明文；
2. 本包任何文件不随分发出门；`手艺包` 发版前跑 `generic_layer_check`（词表=本包 company_wordlist.json）+ 密钥扫描双绿；
3. 接线体检/改名：`python ..\Agent本体\tools\rewire.py --status`。
4. **数据库只读，开发代码库默认只读并允许指定分支安全同步**：DB 仅 `SELECT/SHOW/DESCRIBE/DESC/EXPLAIN`，禁一切写 SQL、DDL、DCL、锁与事务写操作；开发代码库日常禁 commit/push 及任何工作区写入。用户明确要求当前版本或指定分支审计时，按《开发代码库接入说明》先检查工作区，再 `fetch + switch + pull --ff-only` 并绑定 `branch@commit`；不可安全同步时改用 `git show origin/<分支>:<路径>`。测试执行造数按场景走系统正口：11.30 订单/计费/账单事件请求可用已授权 Mock，标注界面造数的 11.30 报价/政策基础数据必须 UI 构造。

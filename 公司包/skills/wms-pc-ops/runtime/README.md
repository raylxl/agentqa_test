# wms-pc-ops 运行目录

本目录只放**可提交的样例配置与产出目录**。

| 位置 | 用途 |
|---|---|
| `runtime/config.example.json` | 配置模板，复制为 `~/.workbuddy/wms-pc-ops/config.json` 后修改 |
| `runtime/reports/` | 每次执行的 JSON 报告（自动创建，不进版本库） |
| `runtime/shots/` | 截图（自动创建，不进版本库） |

## 登录态与 profile 存放位置

浏览器 profile 体积 200MB+，**不放在技能目录里**，默认：

```
~/.workbuddy/wms-pc-ops/
├── browser-profile/    # Playwright 持久化 profile
├── storage.json        # 登录快照（cookies + localStorage + sessionStorage）
└── config.json         # 可选配置覆盖
```

可用环境变量 `WMS_HOME` 改到别处。

## 首次使用

```bash
# 1. 把登录快照存成 ~/.workbuddy/wms-pc-ops/storage.json
# 2. 注入并探活
node scripts/wms.js login
```

## 注意

- `storage.json` 含凭据，**不要提交**
- 登录失效时重新采一份 `storage.json` 覆盖即可，不必删 profile

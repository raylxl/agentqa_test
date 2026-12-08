---
name: lanhu-axure-pull
description: 免浏览器读取蓝湖/Axure 原型内容并落成可核对的需求素材。当用户给蓝湖分享链接（link/#/invite?sid=...）、蓝湖应用内地址（web/#/item/...）、或自托管 Axure 发布站地址（.../start.html），要求"把原型/需求读出来""拉一下这个原型""提取页面和图片"时使用。产出页面树 + 每页正文 + 原图 + 拼版图 + manifest，供后续写需求文档/用例。
---

# 蓝湖 / Axure 原型拉取（lanhu-axure-pull）

> 定位：**不依赖浏览器**的原型内容读取器，**产出需求文档（直连版）**——不是只看一眼的辅助手段。能用 HTTP 拿到的，就不开 Chrome；必须登录态的，先按路线 B 取凭据再直连。
> 与 `lanhu-req-extract` 的分工：那个走 Chrome 池 + 四道闸门做**批量重采入库**（要起浏览器、要点菜单）；本技能走**直连/免登录**，产出可与池化版并存的直连版需求文档（表格/流程图退化为文本流与原图，须在文档里声明），以及浏览器起不来的环境下的降级通路。权威口径=《蓝湖需求采集标准_当前agent版_v1》v1.5 §四·C。

## 一、先判路线（看链接形状，别猜）

| 链接形状 | 路线 | 用什么 | 说明 |
| --- | --- | --- | --- |
| `lanhuapp.com/link/#/invite?sid=xxxx` | A 免登录 | `scripts/lanhu_quickshare.py` | quickShare 短链，`/api/share/url/resolve` 直接换会话 |
| `lanhuapp.com/web/#/item/project/product?...&share_type=quickShare` | B 需登录态 | 先取 token/cookie，再直连 | 应用内地址服务端返 **418**，anonymous 拿不到数据 |
| `.../start.html`、`.../v/XXXX/`、内网 Axure 发布目录 | C 站点 | `scripts/axure_site.py` | 读 `data/document.js` 的 `$axure.loadDocument` |
| 蓝湖设计稿（`docType=design`，非 axure） | ✗ | — | 本技能只处理 axure/原型；设计稿走标注类接口 |

**路线 B 的取凭据办法**（按成本从低到高）：
1. 用户浏览器已登录 → 从 Local Storage 取 token（`MICRO_APP_MAIN_TOKEN_KEY` / `APP_TOKEN_KEY`），或从 `.auth/state.json` 这类 Playwright storageState 里取 `origins[].localStorage`；
2. 有本地自动化产物（如 `automation/.auth/token*.txt`）→ 先试最新那个，过期时间在 JWT 的 `expire_time`（毫秒）；
3. 取到后按 `authorization: <token>` 直接打接口，**不需要浏览器**。

## 二、路线 A：蓝湖 quickShare（最常用）

```bash
python scripts/lanhu_quickshare.py --sid qX5rUMb7 --outdir out            # 全量
python scripts/lanhu_quickshare.py --sid qX5rUMb7 --outdir out --list-only # 只看页面树
python scripts/lanhu_quickshare.py --sid qX5rUMb7 --outdir out --under 品控对接快运
python scripts/lanhu_quickshare.py --url "https://lanhuapp.com/link/#/invite?sid=xxx" --outdir out
```

内部链路（都在 `scripts/lanhu_quickshare.py` 里，改版时照这个顺序排障）：

1. `POST /api/share/url/resolve {short_id}` → `team_id` / `project_id`，并下发 `lhquickshare_session` Cookie（**必须带 CookieJar**，后面所有请求都靠它）；
2. `GET /api/project/project_info?pid=&types=axure` → 文档列表（`id` / `latest_version`）；
3. `GET /api/project/image?team_id=&project_id=&image_id=` → `versions[0].json_url`（OSS 上的 axure 文档 JSON）；
4. 下 `json_url` → `{pages:{<url>:{html,dataJs,mapping_md5}}, sitemap}`；
5. 每个页面的 `mapping_md5` → 图片清单 → 按 `sign_md5` 从 `https://lanhu-axure-file.oss-cn-beijing.aliyuncs.com/` 平铺下载。

## 三、路线 C：自托管 Axure 站点

```bash
python scripts/axure_site.py --base https://axure.houpe.top/v/PQKeGX/ --cookie cookie.txt --outdir out
python scripts/axure_site.py --base ... --cookie ... --outdir out --list-only
```

- 页面树：`data/document.js` 里的 `$axure.loadDocument({...})`（脚本按括号配对抠 JSON，字符串感知，避免被正文里的 `}` 打断）；
- 正文：页面 HTML 转纯文本，`<br>/</p>` 转换行，`<img>` 转 `[[IMG]]` 占位；
- 图片：按 `images/` 相对路径回源下载；需要登录的把整串 Cookie 存成一行 `cookie.txt`。

## 四、产物契约（拿到什么算成功）

```
out/
  axure.json | document.json     页面树正本（sitemap + pages）
  pages/<页>/                      html.txt、data.js、data.json、text.txt
  images/<页>/                     u0.png …（SVG 外壳里的 base64 PNG 已抽出）
  composed/<页>.png               碎片图按坐标拼版（纯图页才有）
  manifest.json                   每页：类别 / 图数 / 文字数 / 拼版路径
  README.md                       页面树 + 每页统计的速览表
```

**每页必须归成三类之一**（这是判断"有没有漏"的核心，写报告时逐页标注）：

| 类别 | 判据 | 后续处理 |
| --- | --- | --- |
| 纯图页 | 有图、文字对象 0 | 必须看图转录；用 `composed/` 的拼版图读，不要只看碎片 |
| 文字页 | 有 richText 文字对象 | 直接转 MD 表/正文 |
| 空壳页 | 图 0 或只有框架碎片、文字 0 | **如实记为"产品未画"**，不得当作"已采到" |

## 五、闸门（不过不许说"采完了"）

1. **页面数对上**：`manifest.docs[].pages` 的条数 = 目标子树的叶子页数（`walk_sitemap` 计数），少一页都要说明原因；
2. **图数对上**：每页落地图片数 = 该页 `mapping.images` 条数；
3. **每页有类别**：纯图/文字/空壳三选一，空壳页单独列清单，写进需求文档的"未提供内容"章节；
4. **拼版核对**：纯图页若碎片 ≥3 张，必须出 `composed/*.png` 并肉眼过一遍坐标是否错位。

## 六、坑（都是实测踩过的）

- **418 ≠ 链接失效**：`web/#/item/...` 返回 `You don't have the permission to access this project!` 是缺登录态，不是链接坏了；
- **`need_pwd:1`**：resolve 返回里出现表示该分享要提取密码，得先向分享人要素密码；
- **URL 必须带 CookieJar**：resolve 下的 `lhquickshare_session` 丢了，后面全 418；
- **所有资源都是平铺的 `sign_md5`**：`data.js` 里写的 `images/页/u0.svg` 是逻辑路径，真实对象名在 `mapping.json` 里；
- **SVG 是外壳**：蓝湖导出的 `u0.svg` 里通常只包一张 base64 PNG，直接当矢量图看会以为是空图——脚本已抽出 PNG；
- **一页拆成几十张碎片**：`品控外部映射配置管理` 那种 73 个图片对象的页面，必须按 `style.location` 拼版才看得出是什么；
- **章节标题/空壳页最容易被当成"采到了"**：`对接接口说明` 两页只有标题、0 图 0 文字，必须显式记录为空；
- **Windows 非法字符**：页面名里的 `/ ? : *` 要替换，否则落盘失败；
- **别用 pwsh 的 `Invoke-WebRequest`/`curl.exe`**：受限环境下 schannel 取不到凭证（`SEC_E_NO_CREDENTIALS`），一律用 Python 的 `ssl`；
- **`json.dumps` 传 body 时签名要对原串**：接口签名类场景（如开放平台）签名必须对**实际发送的那一版字符串**算，带空格/换行就会 401。

## 七、红线

- **不臆造**：原型没画的规则不补，疑点单列成"待拍板"，不写进正文当结论；
- **空壳要留痕**：0 图 0 文字的页面写进"未提供内容"，并给出证据（拼版图/图片数）；
- **凭据不入库**：token、Cookie、appSecret 只放本机临时文件，不写进 md、不提交仓库；
- **不覆盖权威库**：拉取产物先落 `out/`，经人工核对后再按需求文档命名规范入库（`财务需求{年份}_{域}_{菜单}_vN.md` + 同名 `_images/`）。

## 八、交付前的自检三问

1. 目标文件夹下**一共几页**？我落了几页？差的那页是什么？
2. 每页是**纯图 / 文字 / 空壳**？纯图页我是不是只看了碎片没拼版？
3. 有没有**全是图没有字**的页面被我当成"没有内容"跳过？（恰恰相反，这类页面信息量最大）

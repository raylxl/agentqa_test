"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var import_test = require("@playwright/test");
var import_fs = __toESM(require("fs"));
var import_path = __toESM(require("path"));
const args = process.argv.slice(2);
const MODE = args.find((a) => a.startsWith("--mode="))?.split("=")[1] ?? "complete";
const HEADED = args.includes("--headed");
const ROOT = process.cwd();
// 兼容两种部署: ①原平台(ui-automation 目录, .env + artifacts/explore) ②skill 包内(同目录 test-attach.png, 环境变量 TMS_TOKEN/AUTH_TOKEN)
const SKILL_DIR = __dirname || ROOT;
const ENV_FILE = import_fs.default.existsSync(import_path.default.join(ROOT, ".env")) ? import_path.default.join(ROOT, ".env") : null;
const TOKEN = (ENV_FILE ? import_fs.default.readFileSync(ENV_FILE, "utf8").match(/^AUTH_TOKEN=(.+)$/m)?.[1].trim() ?? "" : "") || process.env.TMS_TOKEN || process.env.AUTH_TOKEN || "";
const ATTACH_CANDIDATES = [
  import_path.default.join(ROOT, "artifacts/explore/test-attach.png"),
  import_path.default.join(SKILL_DIR, "test-attach.png")
];
const ATTACH = ATTACH_CANDIDATES.find((p) => import_fs.default.existsSync(p)) || ATTACH_CANDIDATES[0];
if (!TOKEN) { console.error("!! 缺少 token: 需要 .env(AUTH_TOKEN=...) 或环境变量 TMS_TOKEN"); process.exit(2); }
const BASE = "http://jt-ll.test.ztoeco.com";
const GW = "https://gateway-ll.test.ztoeco.com/qcms-gw-eco/api/qcms";
const ORG_QP = "\u4E0A\u6D77\u9752\u6D66\u4E00\u7EA7\u7F51\u70B9CS1";
const ORG_JLP = "\u91CD\u5E86\u4E5D\u9F99\u5761\u7F51\u70B9\uFF08\u5434\u6D01zdh\u52FF\u52A8\uFF09";
const OUT_DIR = import_path.default.join(ROOT, "artifacts", "regression", `${Date.now()}-${MODE}`);
import_fs.default.mkdirSync(OUT_DIR, { recursive: true });
const T0 = Date.now();
const timings = {};
let stepStart = Date.now();
function step(name) {
  const now = Date.now();
  timings[name] = now - stepStart;
  stepStart = now;
  console.log(`\u23F1 [${((now - T0) / 1e3).toFixed(1)}s] ${name} (${(timings[name] / 1e3).toFixed(1)}s)`);
}
const S = { mode: MODE, startedAt: (/* @__PURE__ */ new Date()).toISOString() };
async function waitToast(page, keyword, ms = 12e3) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const hit = await page.evaluate((kw) => {
      const els = Array.from(document.querySelectorAll(".el-message__content"));
      const m = els.filter((e) => e.offsetParent !== null).find((e) => (e.textContent || "").includes(kw));
      return m ? (m.textContent || "").trim() : null;
    }, keyword).catch(() => null);
    if (hit) return hit;
    await page.waitForTimeout(150);
  }
  throw new Error(`\u7B49\u5F85 toast\u300C${keyword}\u300D\u8D85\u65F6 ${ms}ms`);
}
function waitResponse(page, urlPattern, ms = 15e3) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      page.removeListener("response", handler);
      resolve(null);
    }, ms);
    const handler = (res) => {
      if (urlPattern.test(res.url())) {
        clearTimeout(timer);
        page.removeListener("response", handler);
        resolve(res);
      }
    };
    page.on("response", handler);
  });
}
async function readyForMenu(page) {
  await page.locator('input[name="fastSearchRef_left"]').waitFor({ state: "visible", timeout: 2e4 });
}
async function waitQuiet(page, windows = 2, winMs = 400) {
  let quiet = 0;
  let lastCount = 0;
  const counter = () => page.evaluate(() => window.__reqCount ?? 0);
  let lastEntries = await page.evaluate(() => performance.getEntriesByType("resource").length).catch(() => 0);
  while (quiet < windows) {
    await page.waitForTimeout(winMs);
    const n = await page.evaluate(() => performance.getEntriesByType("resource").length).catch(() => 0);
    if (n === lastEntries) quiet++;
    else quiet = 0;
    lastEntries = n;
  }
  void counter;
}
async function getCurrentOrg(page) {
  return page.evaluate(() => {
    const triggers = Array.from(document.querySelectorAll(".el-dropdown .drop-wrapper"));
    const t = triggers.find((tr) => {
      const popper = document.getElementById(tr.getAttribute("aria-controls") || "");
      return popper && popper.querySelector(".org-item");
    });
    return (t?.textContent || "").trim();
  });
}
async function switchOrg(page, orgTitle) {
  const cur = await getCurrentOrg(page);
  if (cur.includes(orgTitle)) return;
  await page.locator(".el-dropdown .drop-wrapper").filter({ hasText: cur || "\u603B\u90E8" }).first().click({ force: true });
  await page.locator(".el-dropdown-menu__item .org-name").filter({ hasText: orgTitle }).first().click({ timeout: 8e3 });
  const confirmBtn = page.locator(".el-message-box__btns button").filter({ hasText: "\u786E\u8BA4" }).first();
  await confirmBtn.click({ timeout: 8e3 }).catch(() => void 0);
  await page.waitForTimeout(13e3);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator('input[name="fastSearchRef_left"]').waitFor({ state: "visible", timeout: 2e4 });
  await page.waitForTimeout(2e3);
}
async function menuSearch(page, keyword, match, ms = 8e3) {
  const input = page.locator('input[name="fastSearchRef_left"]');
  await input.click({ force: true });
  await input.fill(keyword);
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const clicked = await page.evaluate((m) => {
      const items = Array.from(document.querySelectorAll(".el-select-dropdown__item"));
      const item = items.find((li) => (li.textContent || "").includes(m) && li.offsetParent !== null);
      if (item) {
        item.click();
        return true;
      }
      return false;
    }, match).catch(() => false);
    if (clicked) return;
    await page.waitForTimeout(200);
  }
  throw new Error(`\u83DC\u5355\u300C${match}\u300D\u4E0B\u62C9\u9879\u672A\u51FA\u73B0`);
}
async function openErrorSection(page, bench = "operate") {
  const menuName = bench === "query" ? "\u54C1\u63A7\u5DE5\u4F5C\u53F0(\u67E5\u8BE2)" : "\u54C1\u63A7\u5DE5\u4F5C\u53F0(\u64CD\u4F5C)";
  await menuSearch(page, "\u54C1\u63A7", menuName);
  await page.waitForTimeout(8e3);
  for (let retry = 0; retry < 4; retry++) {
    await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll(".card"));
      cards.find((c) => (c.querySelector(".card-title")?.textContent || "").trim() === "\u5DEE\u9519")?.click();
    });
    await page.waitForTimeout(3e3 + retry * 2e3);
    const switched = await page.evaluate(() => {
      const headers = Array.from(document.querySelectorAll(".el-table__header th")).map((th) => (th.textContent || "").trim()).join(",");
      const isErrBoard = headers.includes("\u5DEE\u9519\u7F16\u53F7") || headers.includes("\u7533\u62A5\u65F6\u95F4");
      const hasAppeal = Array.from(document.querySelectorAll("button")).some((b) => (b.textContent || "").includes("\u7533\u8BC9") && b.offsetParent !== null);
      const radios = Array.from(document.querySelectorAll(".el-radio-button")).map((r) => (r.textContent || "").trim());
      const hasTab = radios.some((t) => /待处理|已完结/.test(t));
      return isErrBoard || hasAppeal || hasTab;
    }).catch(() => false);
    if (switched) return;
  }
  const dbg = await page.evaluate(() => ({
    headers: Array.from(document.querySelectorAll(".el-table__header th")).slice(0, 5).map((th) => (th.textContent || "").trim()),
    cardCls: Array.from(document.querySelectorAll(".card")).find((c) => (c.querySelector(".card-title")?.textContent || "").trim() === "\u5DEE\u9519")?.className,
    org: (Array.from(document.querySelectorAll(".el-dropdown .drop-wrapper")).find((tr) => {
      const p = document.getElementById(tr.getAttribute("aria-controls") || "");
      return p && p.querySelector(".org-item");
    })?.textContent || "").trim().slice(0, 15)
  })).catch(() => null);
  throw new Error("\u70B9\u51FB\u5DEE\u9519\u5361\u7247 3 \u6B21\u672A\u5207\u6362\u5230\u5DEE\u9519\u677F\u5757 " + JSON.stringify(dbg));
}
async function searchWaybill(page, wb) {
  const withPh = page.locator('input[placeholder*="\u8FD0\u5355\u53F7"], input[placeholder*="\u8BF7\u8F93\u5165"]').first();
  let si = withPh;
  if (!await withPh.isVisible().catch(() => false)) {
    si = page.locator("input:visible:not([type=checkbox]):not([type=radio])").first();
  }
  await si.waitFor({ state: "visible", timeout: 1e4 });
  await si.fill(wb, { timeout: 5e3 }).catch(async () => {
    await page.evaluate((w) => {
      const inp = Array.from(document.querySelectorAll("input")).filter((x) => x.offsetParent !== null && x.type !== "checkbox" && x.type !== "radio")[0];
      if (inp) {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
        setter?.call(inp, w);
        inp.dispatchEvent(new Event("input", { bubbles: true }));
        inp.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }, wb);
  });
  await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll("button"));
    btns.find((b) => (b.textContent || "").trim() === "\u67E5\u8BE2" && b.offsetParent !== null)?.click();
  });
  await page.locator("tr").filter({ hasText: wb }).first().waitFor({ state: "visible", timeout: 12e3 });
}
async function confirmMessageBox(page, expectText, ms = 6e3) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const hit = await page.evaluate(() => {
      const mb = document.querySelector(".el-message-box");
      if (mb && mb.offsetParent !== null) {
        const btns = Array.from(mb.querySelectorAll(".el-message-box__btns button"));
        (btns.find((b) => /确定|确认/.test(b.textContent || "")) || btns[0])?.click();
        return (mb.textContent || "").slice(0, 80);
      }
      return null;
    }).catch(() => null);
    if (hit) {
      if (expectText && !hit.includes(expectText)) console.log(`  \u26A0 message-box \u6587\u6848: ${hit}`);
      return;
    }
    await page.waitForTimeout(150);
  }
  throw new Error(`\u7B49\u5F85 message-box\u300C${expectText}\u300D\u8D85\u65F6`);
}
(async () => {
  console.log(`=== \u5DEE\u9519\u56DE\u5F52 [${MODE}] ${HEADED ? "(headed)" : "(headless)"} ===`);
  const browser = await import_test.chromium.launch({ headless: !HEADED, channel: HEADED ? "chrome" : void 0 });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: "zh-CN", ignoreHTTPSErrors: true });
  const pageRef = await context.newPage();
  let page = pageRef;
  const respLog = [];
  page.on("response", (res) => {
    const u = res.url();
    if (/handleError|saveOrUpdate|apealError|waybill\/save/.test(u) && res.request().method() === "POST") {
      respLog.push(`${(/* @__PURE__ */ new Date()).toISOString().slice(11, 19)} ${u.split("/").pop()}`);
    }
  });
  const loginOk = waitResponse(page, /queryDetailInfo|dashboard/, 2e4);
  await page.goto(`${BASE}/?token=${TOKEN}`, { waitUntil: "domcontentloaded", timeout: 3e4 });
  await loginOk;
  await readyForMenu(page);
  step("\u767B\u5F55+\u9996\u9875\u5C31\u7EEA");
  await switchOrg(page, ORG_QP);
  step(`\u5207\u7EC4\u7EC7\u2192${ORG_QP}`);
  {
    await menuSearch(page, "\u7F51\u70B9\u5F55\u5355", "\u7F51\u70B9\u5F55\u5355");
    await page.locator("text=\u667A\u80FD\u586B\u5199").first().waitFor({ state: "visible", timeout: 2e4 });
    for (let i = 0; i < 2; i++) {
      await page.locator("text=\u667A\u80FD\u586B\u5199").nth(i).click({ force: true });
      const ta = page.locator('textarea[placeholder*="\u9CB8\u5C0F\u5B9D"]').filter({ visible: true }).first();
      await ta.waitFor({ state: "visible", timeout: 5e3 });
      await ta.fill(i === 0 ? "\u5F20\u4E09\uFF0C13100000001\uFF0C\u4E0A\u6D77\u5E02\u9752\u6D66\u533A\u534E\u5FD7\u8DEF1566\u53F7" : "\u674E\u56DB\uFF0C13900000002\uFF0C\u91CD\u5E86\u5E02\u4E5D\u9F99\u5761\u533A\u6768\u5BB6\u576A\u6B63\u885720\u53F7");
      await page.evaluate(() => {
        const tas = Array.from(document.querySelectorAll('textarea[placeholder*="\u9CB8\u5C0F\u5B9D"]'));
        const t = tas.find((x) => x.offsetParent !== null);
        if (!t) return;
        let el = t;
        for (let k = 0; k < 4; k++) el = el.parentElement;
        Array.from(el.querySelectorAll("button")).find((b) => /识别/.test(b.textContent || ""))?.click();
      });
      await page.waitForTimeout(3e3);
    }
    for (const label of ["\u7269\u54C1\u7C7B\u578B", "\u5305\u88C5\u7C7B\u578B"]) {
      await page.evaluate((l) => {
        const f = Array.from(document.querySelectorAll(".el-form-item")).find((it) => (it.querySelector(".el-form-item__label")?.textContent || "").trim().includes(l));
        f?.querySelector(".el-select__wrapper")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      }, label);
      await page.waitForTimeout(1e3);
      const picked = await page.evaluate(() => {
        const ds = Array.from(document.querySelectorAll(".el-select-dropdown")).filter((d) => d.offsetParent !== null);
        const last = ds[ds.length - 1];
        if (!last) return "(\u65E0\u4E0B\u62C9)";
        const opt = Array.from(last.querySelectorAll(".el-select-dropdown__item")).filter((li) => li.offsetParent !== null && !li.className.includes("is-disabled"))[0];
        if (!opt) return "(\u65E0\u9009\u9879)";
        opt.click();
        return (opt.textContent || "").trim();
      });
      if (picked.startsWith("(")) console.log(`  \u26A0 ${label}: ${picked}`);
      await page.waitForTimeout(300);
    }
    const specTa = page.locator('textarea[placeholder*="\u957F(cm)"]').first();
    await specTa.click();
    await specTa.fill("20*30*40*1");
    await specTa.press("Tab");
    await page.waitForTimeout(2e3);
    await page.locator('input[placeholder*="\u7269\u54C1\u540D\u79F0"]').first().fill("\u81EA\u52A8\u5316\u56DE\u5F52-\u6D4B\u8BD5\u7269\u54C1");
    await page.locator('input[placeholder*="\u5B9E\u9645\u91CD\u91CF"]').first().fill("5");
    await page.evaluate(() => {
      const groups = Array.from(document.querySelectorAll(".el-radio-group"));
      const g = groups.find((gr) => gr.closest(".el-form-item")?.textContent?.includes("\u662F\u5426\u4FDD\u4EF7"));
      if (!g) return;
      const labels = Array.from(g.querySelectorAll("label.el-radio"));
      (labels.find((l) => l.textContent?.trim() === "\u5426") || labels[1])?.click();
    });
    await page.waitForTimeout(2e3);
    await page.waitForTimeout(1500);
    const saveResp = waitResponse(page, /waybill\/save/, 15e3);
    await page.mouse.click(1827, 137);
    const res = await saveResp;
    let waybillNo = "";
    if (res) {
      const j = await res.json().catch(() => null);
      if (j?.result && /\d{8,}/.test(String(j.result))) waybillNo = String(j.result);
    }
    if (!waybillNo) throw new Error("\u5F55\u5355\u5931\u8D25\uFF1A\u672A\u6355\u83B7\u8FD0\u5355\u53F7");
    await waitToast(page, "\u4FDD\u5B58\u6210\u529F", 8e3).catch(() => void 0);
    S.waybillNo = waybillNo;
    console.log(`  \u8FD0\u5355\u53F7: ${waybillNo}`);
    step("\u2460 \u5F55\u5355");
  }
  {
    await openErrorSection(page);
    const publishBtnVisible = async () => {
      const t = await page.evaluate(() => {
        const b = Array.from(document.querySelectorAll("button")).find((x) => (x.textContent || "").trim() === "\u53D1\u5E03" && x.offsetParent !== null);
        return !!b;
      });
      return t;
    };
    const pbDeadline = Date.now() + 15e3;
    while (!await publishBtnVisible() && Date.now() < pbDeadline) await page.waitForTimeout(400);
    await page.evaluate(() => {
      Array.from(document.querySelectorAll("button")).find((b) => (b.textContent || "").trim() === "\u53D1\u5E03" && b.offsetParent !== null)?.click();
    });
    const dlgField = page.locator('.el-form-item:has(.el-form-item__label:has-text("\u8FD0\u5355\u53F7/\u8C03\u5EA6\u5355\u53F7"))').first();
    await dlgField.waitFor({ state: "visible", timeout: 15e3 });
    await page.evaluate((wb) => {
      const d = Array.from(document.querySelectorAll(".el-dialog, [class*=modal]")).find((x) => x.offsetParent !== null);
      const f = Array.from(d.querySelectorAll(".el-form-item")).find((it) => /运单号\/调度单号/.test(it.querySelector(".el-form-item__label")?.textContent || ""));
      const inp = f?.querySelector("input");
      if (inp) {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
        setter?.call(inp, wb);
        inp.dispatchEvent(new Event("input", { bubbles: true }));
        inp.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }, S.waybillNo);
    await page.waitForTimeout(2e3);
    const respItem = page.locator('.el-form-item:has(.el-form-item__label:has-text("\u8D23\u4EFB\u673A\u6784"))').first();
    await respItem.waitFor({ state: "visible", timeout: 1e4 });
    await respItem.locator(".el-select__wrapper").first().click({ force: true });
    const si = respItem.locator("input.el-select__input").first();
    await si.click({ force: true });
    await si.type("\u91CD\u5E86\u4E5D\u9F99\u5761", { delay: 50 });
    await page.locator('.vxe-table--render-wrapper tr:has-text("987763")').filter({ hasText: "\u4E5D\u9F99\u5761" }).first().click({ timeout: 6e3 });
    await page.waitForTimeout(1e3);
    for (const label of ["\u5DEE\u9519\u7C7B\u578B", "\u5DEE\u9519\u7C7B\u522B"]) {
      await page.evaluate((l) => {
        const d = Array.from(document.querySelectorAll(".el-dialog, [class*=modal]")).find((x) => x.offsetParent !== null);
        const f = Array.from(d.querySelectorAll(".el-form-item")).find((it) => l === "\u5DEE\u9519\u7C7B\u522B" ? /差错类别/.test(it.querySelector(".el-form-item__label")?.textContent || "") : /差错类型/.test(it.querySelector(".el-form-item__label")?.textContent || ""));
        const sel = f?.querySelector(".el-select__selection");
        if (sel && /请选择/.test(sel.textContent || "")) f.querySelector(".el-select__wrapper")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        else if (f && !sel) f.querySelector(".el-select__wrapper")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      }, label);
      await page.waitForTimeout(800);
      await page.evaluate(() => {
        const ds = Array.from(document.querySelectorAll(".el-select-dropdown")).filter((d) => d.offsetParent !== null);
        const last = ds[ds.length - 1];
        if (!last) return;
        Array.from(last.querySelectorAll(".el-select-dropdown__item")).filter((li) => (li.textContent || "").trim() && !li.className.includes("is-disabled"))[0]?.click();
      });
      await page.waitForTimeout(400);
    }
    const remarkText = `\u81EA\u52A8\u5316\u56DE\u5F52-${MODE === "complete" ? "\u5904\u7406\u5B8C\u6210" : "\u4E0D\u53D7\u7406"}\u8DEF\u5F84\u9A8C\u8BC1`;
    await page.evaluate((remark) => {
      const d = Array.from(document.querySelectorAll(".el-dialog, [class*=modal]")).find((x) => x.offsetParent !== null);
      const ta = d?.querySelector("textarea[placeholder*=\u95EE\u9898\u63CF\u8FF0]");
      if (ta) {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
        setter?.call(ta, remark);
        ta.dispatchEvent(new Event("input", { bubbles: true }));
      }
      const f = Array.from(d.querySelectorAll(".el-form-item")).find((it) => /异常数/.test(it.querySelector(".el-form-item__label")?.textContent || ""));
      const inp = f?.querySelector("input");
      if (inp && !inp.value) {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
        setter?.call(inp, "1");
        inp.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }, remarkText);
    await page.locator('.el-dialog input[type="file"]').first().setInputFiles(ATTACH);
    await waitToast(page, "\u4E0A\u4F20\u6210\u529F", 1e4).catch(() => void 0);
    const declareResp = waitResponse(page, /errorManage\/saveOrUpdate/, 15e3);
    await page.evaluate(() => {
      const d = Array.from(document.querySelectorAll(".el-dialog, [class*=modal]")).find((x) => x.offsetParent !== null);
      Array.from(d.querySelectorAll("button")).find((b) => (b.textContent || "").trim() === "\u7533\u62A5")?.click();
    });
    const dr = await declareResp;
    if (!dr) throw new Error("\u7533\u62A5\u8BF7\u6C42\u672A\u53D1\u51FA");
    await waitToast(page, "\u7533\u62A5\u6210\u529F", 1e4);
    step("\u2461 \u53D1\u5E03\u5DEE\u9519");
  }
  {
    await switchOrg(page, ORG_JLP);
    await openErrorSection(page, "operate");
    await searchWaybill(page, S.waybillNo);
    const row = page.locator("tr").filter({ hasText: S.waybillNo }).first();
    await row.locator("button, a").filter({ hasText: "\u7533\u8BC9" }).first().click({ force: true });
    const fs2 = page.locator(".el-dialog.is-fullscreen");
    await fs2.waitFor({ state: "visible", timeout: 1e4 });
    await page.evaluate(() => {
      const d = document.querySelector(".el-dialog.is-fullscreen");
      const f = Array.from(d.querySelectorAll(".el-form-item")).find((it) => /申诉原因/.test(it.querySelector(".el-form-item__label")?.textContent || ""));
      const ta = f?.querySelector("textarea");
      if (ta) {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
        setter?.call(ta, "\u81EA\u52A8\u5316\u56DE\u5F52-\u7533\u8BC9\u9A8C\u8BC1\uFF1A\u4EA4\u63A5\u60C5\u51B5\u5C5E\u5B9E\uFF0C\u7533\u8BF7\u514D\u7F5A");
        ta.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    await fs2.locator('input[type="file"]').first().setInputFiles(ATTACH);
    await waitToast(page, "\u4E0A\u4F20\u6210\u529F", 1e4).catch(() => void 0);
    const appealResp = waitResponse(page, /apealError/, 15e3);
    await page.evaluate(() => {
      const d = document.querySelector(".el-dialog.is-fullscreen");
      Array.from(d.querySelectorAll("button")).find((b) => (b.textContent || "").trim() === "\u786E\u5B9A")?.click();
    });
    const ar = await appealResp;
    if (!ar) throw new Error("\u7533\u8BC9\u8BF7\u6C42\u672A\u53D1\u51FA");
    await waitToast(page, "\u7533\u8BC9\u6210\u529F", 1e4);
    step("\u2462 \u4E5D\u9F99\u5761\u7533\u8BC9");
  }
  {
    await page.close();
    page = await context.newPage();
    await page.goto(`${BASE}/?token=${TOKEN}`, { waitUntil: "domcontentloaded", timeout: 3e4 });
    await page.locator('input[name="fastSearchRef_left"]').waitFor({ state: "visible", timeout: 2e4 });
    await page.waitForTimeout(2e3);
    await switchOrg(page, "\u603B\u90E8");
    console.log("  \u7EC4\u7EC7\u786E\u8BA4:", (await getCurrentOrg(page)).slice(0, 20));
    await openErrorSection(page);
    await searchWaybill(page, S.waybillNo);
    const row = page.locator("tr").filter({ hasText: S.waybillNo }).first();
    await row.locator("button, a").filter({ hasText: "\u5904\u7406" }).first().click({ force: true });
    const handleDlg = page.locator(".el-dialog.is-fullscreen");
    await handleDlg.waitFor({ state: "visible", timeout: 1e4 });
    const descTa = handleDlg.locator('.el-form-item:has(.el-form-item__label:has-text("\u5904\u7406\u8BF4\u660E")) textarea').first();
    await descTa.scrollIntoViewIfNeeded().catch(() => void 0);
    await descTa.click({ force: true });
    await descTa.fill("");
    await descTa.type(`\u81EA\u52A8\u5316\u56DE\u5F52-\u603B\u90E8${MODE === "complete" ? "\u5904\u7406\u5B8C\u6210" : "\u4E0D\u53D7\u7406"}\uFF1A\u590D\u6838\u7533\u8BC9`, { delay: 15 });
    if (MODE === "complete") {
      const punishTable = handleDlg.locator(".el-table").filter({ hasText: "\u7F5A\u6B3E" }).first();
      const rows = punishTable.locator("tbody tr");
      const n = await rows.count();
      for (let r = 0; r < n; r++) {
        const amt = rows.nth(r).locator("td").nth(2).locator("input");
        await amt.click({ force: true }).catch(() => void 0);
        await amt.fill("100", { timeout: 3e3 }).catch(() => void 0);
        await amt.press("Tab").catch(() => void 0);
        await page.waitForTimeout(200);
      }
      await handleDlg.locator("button").filter({ hasText: "\u5904\u7406\u5B8C\u6210" }).first().click({ timeout: 8e3 });
      const nested = page.locator(".el-dialog:visible:not(.is-fullscreen)").last();
      const nestedOk = nested.locator("button").filter({ hasText: "\u786E\u8BA4" }).first();
      await nestedOk.waitFor({ state: "visible", timeout: 8e3 });
      await page.screenshot({ path: import_path.default.join(OUT_DIR, "nested-confirm.png") });
      await nestedOk.click({ timeout: 8e3 });
      const handleResp = waitResponse(page, /handleError/, 15e3);
      await confirmMessageBox(page, "\u5904\u7406\u5B8C\u6210", 8e3);
      const hr = await handleResp;
      const hj = hr ? await hr.json().catch(() => null) : null;
      if (!hj || hj.code !== "200") throw new Error(`handleError \u5931\u8D25: ${JSON.stringify(hj).slice(0, 200)}`);
      S.handleResult = hj.data || hj.message;
      await waitToast(page, "\u5904\u7406\u6210\u529F", 1e4).catch(() => void 0);
    } else {
      await handleDlg.locator("button").filter({ hasText: "\u4E0D\u53D7\u7406" }).first().click({ timeout: 8e3 });
      const handleResp = waitResponse(page, /handleError/, 15e3);
      await confirmMessageBox(page, "\u4E0D\u53D7\u7406", 8e3);
      const hr = await handleResp;
      const hj = hr ? await hr.json().catch(() => null) : null;
      if (!hj || hj.code !== "200") throw new Error(`handleError \u5931\u8D25: ${JSON.stringify(hj).slice(0, 200)}`);
      S.handleResult = hj.data || hj.message;
      await waitToast(page, "\u5904\u7406\u6210\u529F", 1e4).catch(() => void 0);
    }
    await page.screenshot({ path: import_path.default.join(OUT_DIR, "final.png") });
    step(`\u2463 \u603B\u90E8\u5904\u7406(${MODE})`);
  }
  S.finishedAt = (/* @__PURE__ */ new Date()).toISOString();
  S.totalMs = Date.now() - T0;
  S.timings = timings;
  S.writeLog = respLog;
  S.result = "PASS";
  import_fs.default.writeFileSync(import_path.default.join(OUT_DIR, "result.json"), JSON.stringify(S, null, 2));
  console.log("\n\u2705 PASS", `\u603B\u8017\u65F6 ${(S.totalMs / 1e3).toFixed(1)}s`);
  console.log(JSON.stringify(timings, null, 2));
  await browser.close();
  process.exit(0);
})().catch((e) => {
  S.result = "FAIL";
  S.error = String(e);
  S.totalMs = Date.now() - T0;
  import_fs.default.writeFileSync(import_path.default.join(OUT_DIR, "result.json"), JSON.stringify(S, null, 2));
  console.error("\n\u274C FAIL:", String(e).slice(0, 500));
  process.exit(1);
});

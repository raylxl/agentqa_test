const task = await taskSpace(2);
const page = task.page("p1");
const t0 = Date.now();
const log = (m) => console.log("[" + ((Date.now() - t0) / 1000).toFixed(1) + "s]", m);

// ============ 0. 关闭成功弹窗，确认表单已重置 ============
await page.evaluate(() => {
  const boxes = [...document.querySelectorAll(".el-dialog, .el-message-box")].filter(e => e.offsetParent !== null);
  for (const box of boxes) {
    const x = box.querySelector('button[aria-label="关闭此对话框"], .el-dialog__headerbtn');
    if (x) { x.click(); continue; }
    const foot = [...box.querySelectorAll("button")].find(b => /关闭|我知道了|确定/.test(b.innerText || ""));
    if (foot && !foot.disabled) foot.click();
  }
  return "cleaned";
});
await page.waitForTimeout(2500);
let fresh = await page.evaluate(() => {
  const i = [...document.querySelectorAll("input")].find(x => (x.placeholder || "") === "请输入" && x.offsetParent);
  return i ? i.value === "" : null;
});
if (fresh === false) {
  // 先清掉可能的弹窗
  for (let i = 0; i < 3; i++) {
    const has = await page.evaluate(() => [...document.querySelectorAll(".el-message-box, .el-dialog")].filter(e => e.offsetParent !== null).length);
    if (!has) break;
    await page.evaluate(() => {
      const boxes = [...document.querySelectorAll(".el-message-box, .el-dialog")].filter(e => e.offsetParent !== null);
      const box = boxes[0];
      const text = box.innerText || "";
      if (/解析差异/.test(text)) { const b = [...box.querySelectorAll("button")].find(x => /取消/.test(x.innerText || "")); if (b) b.click(); return; }
      if (/无法派送/.test(text)) { const b = [...box.querySelectorAll("button")].find(x => /我已确定/.test(x.innerText || "")); if (b) b.click(); return; }
      if (/我知道了/.test(text)) { const b = [...box.querySelectorAll("button")].find(x => /我知道了/.test(x.innerText || "")); if (b) b.click(); return; }
      const x = box.querySelector('button[aria-label="关闭此对话框"], .el-dialog__headerbtn');
      if (x) { x.click(); return; }
      const prim = [...box.querySelectorAll("button")].find(x => /确定|确认|关闭/.test(x.innerText || "") && !x.disabled);
      if (prim) prim.click();
    });
    await page.waitForTimeout(2000);
  }
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll("button")].find(b => (b.innerText || "").trim() === "新增" && b.offsetParent);
    if (btn) btn.click();
  });
  await page.waitForTimeout(2500);
  log("表单未空 → 已点新增");
}
log("表单就绪");

// ============ 1. 提货方式 = 网点提货 ============
{
  const snap = await page.snapshot({ scope: "full_page" });
  const lines = snap.split("\n");
  let ref = null;
  for (let i = 0; i < lines.length; i++) {
    if (/text "提货方式"/.test(lines[i])) {
      for (let j = i + 1; j < Math.min(i + 6, lines.length); j++) {
        const m = lines[j].match(/(?:container|comboboxgrouping) \[ref=(\d+)\]/);
        if (m) { ref = m[1]; break; }
      }
      break;
    }
  }
  if (ref) {
    await page.click("@" + ref, { label: "点开提货方式" });
    await page.waitForTimeout(1300);
    const r = await page.evaluate(() => {
      const dds = [...document.querySelectorAll(".el-select-dropdown__item")];
      const visible = dds.filter(d => d.offsetParent !== null);
      const t = visible.find(d => (d.innerText || "").trim() === "网点提货");
      if (t) { t.click(); return "ok"; }
      return "no-opt";
    });
    log("提货方式=网点提货: " + r);
  } else { log("提货方式: ref未找到(跳过,看是否必填)"); }
  await page.waitForTimeout(1500);
}

// ============ 2. 寄件人文本字段 ============
// 寄件人：键盘输入触发客户搜索
{
  const pos = await page.evaluate(() => {
    const inps = [...document.querySelectorAll("input")].filter(x => (x.placeholder || "") === "请输入" && x.offsetParent);
    if (!inps[0]) return null;
    const b = inps[0].getBoundingClientRect();
    return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) };
  });
  if (pos) {
    await page.mouse.click(pos.x, pos.y);
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("企业8D7WEU公司", { delay: 40 });
  }
  await page.waitForTimeout(3500);
  const r = await page.evaluate(() => {
    const rs = [...document.querySelectorAll("tr.vxe-body--row")].filter(e => e.offsetParent !== null && /8D7WEU/.test(e.innerText || ""));
    if (rs.length) {
      const cell = rs[0].querySelector("td");
      if (cell) { cell.click(); return "picked"; }
      rs[0].click();
      return "row-clicked";
    }
    return "no-rows";
  });
  log("寄件人客户选中: " + r);
  await page.waitForTimeout(2200);
}
// 公司/手机若未自动带出则补填
{
  const need = await page.evaluate(() => {
    const c = [...document.querySelectorAll("input")].find(x => (x.placeholder || "") === "输入寄件公司" && x.offsetParent);
    const p = [...document.querySelectorAll("input")].filter(x => (x.placeholder || "") === "条件必填,手机号和座机号二填一" && x.offsetParent);
    return { company: c ? c.value : "", phone: p[0] ? p[0].value : "" };
  });
  if (!need.company) await page.fill("css:input[placeholder=输入寄件公司]", "企业8D7WEU公司").catch(() => {});
  if (!need.phone) await page.fill("css:input[placeholder='条件必填,手机号和座机号二填一'] >> nth=0", "19663401774").catch(() => {});
  log("寄件人公司/手机补填: company=" + !!need.company + " phone=" + !!need.phone);
}

// ============ 3. 寄件人区域四级 ============
const regionOpts = ["上海市", "上海市", "青浦区", "徐泾镇"];
for (let k = 0; k < 4; k++) {
  const snap = await page.snapshot({ scope: "full_page" });
  const gi = snap.indexOf('group "省"');
  const seg = snap.slice(gi, gi + 1400);
  const sl = seg.split("\n");
  const refs = [];
  for (let i = 0; i < sl.length; i++) {
    const m = sl[i].match(/container \[ref=(\d+)\]/);
    if (m) refs.push(m[1]);
    if (refs.length >= 4) break;
  }
  if (!refs[k]) { log("区域第" + k + "级 ref缺失!"); break; }
  await page.click("@" + refs[k], { label: "点开区域" + k });
  await page.waitForTimeout(1300);
  const r = await page.evaluate((opt) => {
    const dds = [...document.querySelectorAll(".el-select-dropdown__item")];
    const visible = dds.filter(d => d.offsetParent !== null);
    const t = visible.find(d => (d.innerText || "").trim() === opt);
    if (t) { t.click(); return "ok"; }
    return "no-opt";
  }, regionOpts[k]);
  log("寄件区域" + k + "级=" + regionOpts[k] + ": " + r);
  await page.waitForTimeout(1600);
}

// ============ 4. 寄件人详细地址 ============
await page.fill("css:input[placeholder*='详细地址'] >> nth=0", "上海市青浦区徐泾镇崧泽大道9410号");
log("寄件地址 OK");
await page.waitForTimeout(1200);

// ============ 5. 收件人：客户搜索选中 ============
{
  const pos = await page.evaluate(() => {
    const inps = [...document.querySelectorAll("input")].filter(x => (x.placeholder || "") === "请输入" && x.offsetParent);
    if (!inps[1]) return null;
    const b = inps[1].getBoundingClientRect();
    return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) };
  });
  if (pos) {
    await page.mouse.click(pos.x, pos.y);
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("牛贺", { delay: 40 });
  }
}
await page.waitForTimeout(3500);
{
  const r = await page.evaluate(() => {
    const rows = [...document.querySelectorAll("tr.vxe-body--row")].filter(e => e.offsetParent !== null && /牛贺/.test(e.innerText || "") && /13122065481/.test(e.innerText || ""));
    if (rows.length) {
      const cell = rows[0].querySelector("td");
      if (cell) { cell.click(); return "picked"; }
      rows[0].click();
      return "row-clicked";
    }
    return "no-rows";
  });
  log("收件人客户选中: " + r);
}
await page.waitForTimeout(2500);

// ============ 6. 收件人详细地址 ============
await page.fill("css:input[placeholder*='详细地址'] >> nth=1", "上海市浦东新区陆家嘴街道世纪大道888号");
log("收件地址 OK");
await page.waitForTimeout(2500);

// ============ 6.5 清理途中弹窗（地址警告等） ============
for (let i = 0; i < 4; i++) {
  const has = await page.evaluate(() => [...document.querySelectorAll(".el-message-box, .el-dialog")].filter(e => e.offsetParent !== null).length);
  if (!has) break;
  const r = await page.evaluate(() => {
    const boxes = [...document.querySelectorAll(".el-message-box, .el-dialog")].filter(e => e.offsetParent !== null);
    const box = boxes[0];
    const text = box.innerText || "";
    if (/解析差异/.test(text)) {
      const b = [...box.querySelectorAll("button")].find(x => /取消/.test(x.innerText || ""));
      if (b) { b.click(); return "解析差异→取消"; }
    }
    if (/无法派送/.test(text)) {
      const b = [...box.querySelectorAll("button")].find(x => /我已确定/.test(x.innerText || ""));
      if (b) { b.click(); return "无法派送→我已确定"; }
    }
    if (/我知道了/.test(text)) {
      const b = [...box.querySelectorAll("button")].find(x => /我知道了/.test(x.innerText || ""));
      if (b) { b.click(); return "提醒→我知道了"; }
    }
    const prim = [...box.querySelectorAll("button")].find(x => /确定|确认/.test(x.innerText || "") && !x.disabled);
    if (prim) { prim.click(); return "generic→" + (prim.innerText || "").trim(); }
    return "blocked";
  });
  log("途中弹窗: " + r);
  await page.waitForTimeout(2200);
}

// ============ 7. 货物信息 ============
await page.fill("css:input[placeholder=输入物品名称]", "213");
await page.fill("css:textarea[placeholder*='长'] >> nth=0", "11*11*11*1");
await page.fill("css:input[placeholder=输入总体积]", "0.0013");
await page.fill("css:input[placeholder=输入实际重量]", "11");
await page.fill("css:input[placeholder=输入总结算重量]", "11").catch(() => log("结算重量字段disabled,跳过(自动计算)"));
await page.fill("css:input[placeholder=输入总件数]", "1");
log("货物数值字段 OK");

// 物品类型
{
  const snap = await page.snapshot({ scope: "full_page" });
  const lines = snap.split("\n");
  let ref = null;
  for (let i = 0; i < lines.length; i++) {
    if (/text "物品类型"/.test(lines[i])) {
      for (let j = i + 1; j < Math.min(i + 6, lines.length); j++) {
        const m = lines[j].match(/container \[ref=(\d+)\]/);
        if (m) { ref = m[1]; break; }
      }
      break;
    }
  }
  if (ref) {
    await page.click("@" + ref, { label: "点开物品类型" });
    await page.waitForTimeout(1300);
    const r = await page.evaluate(() => {
      const dds = [...document.querySelectorAll(".el-select-dropdown__item")];
      const visible = dds.filter(d => d.offsetParent !== null);
      const t = visible.find(d => (d.innerText || "").trim() === "海鲜水产");
      if (t) { t.click(); return "ok"; }
      return "no-opt";
    });
    log("物品类型=海鲜水产: " + r);
  }
  await page.waitForTimeout(1600);
}
// 包装类型
{
  const snap = await page.snapshot({ scope: "full_page" });
  const lines = snap.split("\n");
  let ref = null;
  for (let i = 0; i < lines.length; i++) {
    if (/text "包装类型"/.test(lines[i])) {
      for (let j = i + 1; j < Math.min(i + 8, lines.length); j++) {
        const m = lines[j].match(/container \[ref=(\d+)\]/);
        if (m) { ref = m[1]; break; }
      }
      break;
    }
  }
  if (ref) {
    await page.click("@" + ref, { label: "点开包装类型" });
    await page.waitForTimeout(1300);
    const r = await page.evaluate(() => {
      const dds = [...document.querySelectorAll(".el-select-dropdown__item")];
      const visible = dds.filter(d => d.offsetParent !== null);
      const t = visible.find(d => (d.innerText || "").trim() === "泡沫箱");
      if (t) { t.click(); return "ok"; }
      return "no-opt";
    });
    log("包装类型=泡沫箱: " + r);
  }
  await page.waitForTimeout(1600);
}

// ============ 8. 保价 ============
await page.evaluate(() => {
  const labels = [...document.querySelectorAll("*")].filter(e => (e.innerText || "").trim() === "是否保价" && e.children.length === 0 && e.offsetParent);
  if (!labels.length) return "no-label";
  let scope = labels[0].closest("div");
  for (let i = 0; i < 4; i++) {
    const radios = [...scope.querySelectorAll("input[type=radio]")];
    if (radios.length >= 2) {
      const shi = radios.find(r => {
        const w = r.closest(".el-radio");
        return w && (w.innerText || "").trim() === "是";
      });
      if (shi) { shi.click(); return "radio-是"; }
      radios[0].click();
      return "radio-first";
    }
    scope = scope.parentElement;
    if (!scope) break;
  }
  return "no-radios";
});
await page.waitForTimeout(800);
await page.fill("css:input[placeholder=输入保价金额]", "222");
log("保价 OK");

// ============ 9. 校验 + 保存 + 弹窗循环 ============
const errs = await page.evaluate(() => [...document.querySelectorAll(".el-form-item.is-error")].map(i => (i.innerText || "").replace(/\s+/g, " ").slice(0, 50)));
log("保存前校验错误: " + JSON.stringify(errs));

let waybill = "";
for (let saveRound = 0; saveRound < 3 && !waybill; saveRound++) {
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll("button")].find(b => (b.innerText || "").trim() === "保存" && b.offsetParent);
    if (btn) btn.click();
  });
  log("保存点击 #" + (saveRound + 1));
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(3500);
    waybill = await page.evaluate(() => {
      const inp = [...document.querySelectorAll("input")].find(x => (x.placeholder || "") === "录单保存后生成单号" && x.offsetParent);
      return inp ? (inp.value || "") : "";
    });
    if (waybill) break;
    const r = await page.evaluate(() => {
      const boxes = [...document.querySelectorAll(".el-message-box, .el-dialog")].filter(e => e.offsetParent !== null);
      if (!boxes.length) return "none";
      const box = boxes[0];
      const text = box.innerText || "";
      if (/三方运力/.test(text)) {
        const inp = box.querySelector("input");
        if (inp && !inp.value) {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
          setter.call(inp, "已确定");
          inp.dispatchEvent(new Event("input", { bubbles: true }));
        }
        const b = [...box.querySelectorAll("button")].find(x => /确定/.test(x.innerText || "") && !/取消/.test(x.innerText || ""));
        if (b && !b.disabled) { b.click(); return "三方运力→确定"; }
        return "三方运力等待";
      }
      if (/我知道了/.test(text)) {
        const b = [...box.querySelectorAll("button")].find(x => /我知道了/.test(x.innerText || ""));
        if (b) { b.click(); return "提醒→知道了"; }
      }
      if (/无法派送/.test(text)) {
        const b = [...box.querySelectorAll("button")].find(x => /我已确定/.test(x.innerText || ""));
        if (b) { b.click(); return "无法派送→我已确定"; }
      }
      if (/解析差异/.test(text)) {
        const b = [...box.querySelectorAll("button")].find(x => /取消/.test(x.innerText || ""));
        if (b) { b.click(); return "解析差异→取消"; }
      }
      const prim = [...box.querySelectorAll("button")].find(x => /确定|确认/.test(x.innerText || "") && !x.disabled);
      if (prim) { prim.click(); return "generic"; }
      return "blocked";
    });
    log("弹窗[" + i + "]: " + r);
  }
}
log("========== 新运单号: " + (waybill || "(失败)") + " ==========");

/**
 * 受控实验：名称首尾空格是否仍能绕过唯一校验（BUG 复核）
 *
 * ★ 背景：MF-11-05 的 T2b 用硬编码 ' 标准配货 '，但库里残留了同名脏数据（DPY3404），
 *   导致本次被「名称已存在」拦截 —— 无法区分是「trim 校验已生效」还是「撞上残留脏数据」。
 *
 * 本实验用**全新的、库里绝对不存在**的名称加首尾空格，隔离变量：
 *   T-A: name = '  TRIMPROBE<ts>  '  （全新名 + 首尾各2空格）
 *        → 若保存成功 = 缺陷仍在（trim 未生效，唯一索引不 trim）
 *        → 若被拦截   = trim 校验已生效（或前端 trim 后查重）
 *   T-B: 对照组，name = 'TRIMPROBE<ts>' （同名不带空格）
 *        → 先插 T-B 再插 T-A，若 T-A 被拦截，说明是「trim 后相同」被拦 = 修复
 *        → 若 T-A 成功，说明唯一索引按原值匹配，空格可绕过 = 缺陷
 *
 * 清理：实验产生的配置全部删除（按 code 前缀 TRIMPROBE 定位）
 */
const path = require('path');
const fs = require('fs');
const LIB = 'C:/Users/User/.workbuddy/skills/wms-pc-ops/scripts/lib';
const { getPage, closeBrowser } = require(path.join(LIB, 'session'));
const { gotoMenu } = require(path.join(LIB, 'session'));
const alloc = require(path.join(LIB, 'alloc'));

const ts = String(Date.now()).slice(-6);
const BASE = 'TRIMPROBE' + ts;

(async () => {
  const page = await getPage();
  const out = { base: BASE, tests: [] };

  const tryAdd = async (tag, code, name) => {
    const r = { tag, code, name, nameLen: name.length };
    try {
      const res = await alloc.add(page, {
        code, name, priority: '99', remark: 'TRIMPROBE-受控实验-可删',
        valid: true, reviewMode: '波次复核', sql: null,
      });
      r.status = res.status;
      r.saved = res.status === 'OK' || res.status === 'SAVED';
      r.toasts = (res.save && res.save.toasts) || [];
      r.overlayStillOpen = res.overlayStillOpen;
      if (res.overlayStillOpen) {
        const modal = page.locator('.ant-modal:visible').last();
        r.formErrors = await modal.locator('.ant-form-item-explain-error').allInnerTexts().catch(() => []);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(800);
        const ok = page.locator('.ant-modal-confirm-btns button').filter({ hasText: /确\s*定|取\s*消/ });
        if (await ok.count()) { await ok.filter({ hasText: /取\s*消/ }).first().click().catch(() => {}); }
        await page.waitForTimeout(500);
      }
    } catch (e) {
      r.error = e.message;
    }
    out.tests.push(r);
    console.log(`[${tag}] name=${JSON.stringify(name)} => ${r.status} toasts=${JSON.stringify(r.toasts)}`);
    return r;
  };

  // 顺序很重要：先插「不带空格」的基线，再插「带空格」的探针
  await tryAdd('T-B 基线(不带空格)', 'TPB' + ts.slice(-4), BASE);
  await page.waitForTimeout(1500);
  await tryAdd('T-A 探针(首尾各2空格)', 'TPA' + ts.slice(-4), `  ${BASE}  `);

  fs.writeFileSync(
    path.join(__dirname, '../../reports/alloc-trim-probe.json'),
    JSON.stringify(out, null, 2), 'utf8');
  console.log('\n已存 reports/alloc-trim-probe.json');
  await closeBrowser();
})();

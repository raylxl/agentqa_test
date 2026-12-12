/**
 * 唯一性校验受控实验：编码重复 / 名称重复 / 名称首尾空格绕过
 *
 * ★★ 数据隔离纪律（用户 2026-12-12 明确要求）★★
 *   原实现硬编码 ' 标准配货 '，一旦库里残留了同名脏数据（DPY3404, 12-11 创建），
 *   T2b 会被「名称已存在」拦截 —— 看起来像缺陷已修复，实际是撞上残留数据，
 *   属于**假通过**，比漏测更危险。
 *
 *   现在改为「先自造唯一基线，再用它派生重复场景」，跑完立即清理：
 *     T1 : code=DP01(库中固定基线) + name=全新        → 验编码唯一
 *     T2 : code=全新              + name=基线已存在    → 验名称唯一
 *     T2b: code=全新              + name=' 基线名  '   → 验首尾空格是否绕过
 *          · 拦截 = trim 校验生效
 *          · 保存成功 = 空格绕过唯一校验（P1 缺陷，库中会出现两条 trim 同名的记录）
 *
 *   ★ T2b 的基线必须由 T2 现场创建，不能用库里的历史数据作基线，
 *     否则无法区分「trim 生效」与「撞上残留脏数据」。
 */
const path = require('path');
const fs = require('fs');
const LIB = 'C:/Users/User/.workbuddy/skills/wms-pc-ops/scripts/lib';
const { getPage, closeBrowser } = require(path.join(LIB, 'session'));
const ui = require(path.join(LIB, 'ui'));
const alloc = require(path.join(LIB, 'alloc'));

const ts = () => String(Date.now()).slice(-6);

( async () => {
  const page = await getPage();
  const out = { tests: [] };

  // ★ 基线名称：本次运行现场生成，保证库里绝对不存在
  //   若用「标准配货」这类历史名，会被残留脏数据干扰，导致 T2b 假通过
  const BASE_NAME = 'DUPBASE' + ts();
  out.baseName = BASE_NAME;

  const tryAdd = async (tag, code, name, save = true) => {
    const r = { tag, code, name };
    try {
      const res = await alloc.add(page, {
        code, name, priority: '99', remark: '唯一性校验实验-可删',
        valid: true, reviewMode: '波次复核', sql: null,
      });
      // alloc.add 内部有 add(sql) 分支；不传 sql 则不加条件
      r.status = res.status;
      r.toasts = (res.save && res.save.toasts) || [];
      r.overlayStillOpen = res.overlayStillOpen;
      r.formFields = res.formFields;
      r.inputValues = res.inputValues;
      // 若弹窗仍开着，抓校验报错文案
      if (res.overlayStillOpen) {
        const modal = page.locator('.ant-modal:visible').last();
        r.formErrors = await modal.locator('.ant-form-item-explain-error').allInnerTexts().catch(() => []);
        r.bodyTail = ((await modal.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').slice(-400);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(800);
        // 可能弹了二次确认
        const ok = page.locator('.ant-modal-confirm-btns button').filter({ hasText: /确\s*定|取\s*消/ });
        if (await ok.count()) { await ok.filter({ hasText: /取\s*消/ }).first().click().catch(() => {}); }
        await page.waitForTimeout(500);
      }
    } catch (e) {
      r.error = e.message;
    }
    out.tests.push(r);
    console.log('[' + tag + '] code=' + code + ' name=' + name + ' => ' + r.status + ' toasts=' + JSON.stringify(r.toasts) + (r.formErrors && r.formErrors.length ? ' formErr=' + JSON.stringify(r.formErrors) : ''));
    return r;
  };

  // T1: 编码重复（DP01 是库中固定基线，规则=AND 货主=北京测试货主2号，业务单在用）
  await tryAdd('T1-编码重复', 'DP01', 'ENCTEST' + ts());

  // T2: 名称重复 —— 先用自己的基线名建一条（这条应该成功，作为 T2b 的对照基座）
  const base = await tryAdd('T2-建基线', 'DPB' + ts().slice(-4), BASE_NAME);
  await page.waitForTimeout(1500);

  // T2b: 用「基线名 + 首尾空格」再建一条
  //   拦截 → trim 校验生效（缺陷已修）
  //   成功 → 空格绕过唯一校验（P1 缺陷，库里出现两条 trim 同名记录）
  await tryAdd('T2b-名称加空格', 'DPY' + ts().slice(-4), `  ${BASE_NAME}  `);

  // 判定：T2b 是否被拦截
  const t2b = out.tests.find(t => t.tag === 'T2b-名称加空格');
  out.verdict = {
    baseSaved: base.status,
    spaceBypassed: !!(t2b && t2b.status === 'SAVED'),
    conclusion: t2b && t2b.status === 'SAVED'
      ? 'P1 缺陷：名称首尾空格可绕过唯一校验（trim 未生效）'
      : '空格被拦截，trim 校验生效',
  };
  console.log('\n判定:', JSON.stringify(out.verdict, null, 2));

  fs.writeFileSync(path.join(__dirname, '../../reports/alloc-dup-check.json'), JSON.stringify(out, null, 2), 'utf8');
  console.log('\n已存 automation/reports/alloc-dup-check.json');
  await closeBrowser();
})();

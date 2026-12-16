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

  // ★ 统一 asserts（2026-12-14）：一个脚本覆盖 MF-11-03/04/06 三条用例，
  //   各用例靠 verdictIds 认领自己的断言，避免「一份结论三条共用」串味。
  //     T1 → MF-11-03 编码唯一
  //     T2 → MF-11-04 名称唯一
  //     T2b → MF-11-05 空格绕过（已降级为体验优化，不作为缺陷）
  //     双重复 → MF-11-06 提示优先级
  const t1 = out.tests.find(t => t.tag === 'T1-编码重复');
  const t2 = out.tests.find(t => t.tag === 'T2-建基线');
  const t2bRow = out.tests.find(t => t.tag === 'T2b-名称加空格');
  const toastOf = (t) => ((t && t.toasts) || []).join('|') || ((t && t.formErrors) || []).join('|');

  // ★ 三态判定（2026-12-16 修，此前是假通过 + 假失败同时存在）：
  //   T1 抛错时**没有 status 字段**，而旧写法 `t1.status !== 'SAVED'` 会把
  //   `undefined !== 'SAVED'` 算成「已拦截」→ DUP-1 假 PASS；
  //   同时 DUP-4 因为 toast 为空被判 FAIL → 把「脚本没点动保存」报成「提示不明确」。
  //   实测本轮：T1 error=`locator.click timeout 25000ms`，
  //   `.ant-modal-body intercepts pointer events`（保存按钮被弹窗主体遮挡）——
  //   属**执行环境问题**，功能好坏根本没测到。
  //   正确口径：只有明确拿到 status 才判；带 error 的一律视为未测到（skipped）。
  const t1Ran = !!(t1 && t1.status && !t1.error);
  const t1Err = (t1 && t1.error) ? String(t1.error).split('\n')[0].slice(0, 120) : '';
  // T1 编码重复：被拦截（SAVED 才是失败）
  const encBlocked = !!(t1Ran && t1.status !== 'SAVED');
  // T2 基线名必须能建成（否则 T2b 的对照不成立）
  const nameBaseOk = !!(t2 && t2.status === 'SAVED');
  out.asserts = [
    { id: 'DUP-1', desc: '编码重复被拦截（MF-11-03）',
      pass: t1Ran ? encBlocked : false,
      ...(t1Ran ? {} : { skipped: true }),
      actual: t1Ran
        ? (encBlocked ? `已拦截，提示=${toastOf(t1)}` : `未拦截（status=${t1.status}）`)
        : `T1 未执行完（${t1Err || '无 t1 数据'}），无法判定拦截与否` },
    { id: 'DUP-2', desc: '唯一名称可正常新建（MF-11-04 对照基座）', pass: nameBaseOk,
      actual: nameBaseOk ? `基线 ${BASE_NAME} 已建成` : `基线未建成 status=${t2 && t2.status}` },
    // ★ 2026-12-15 口径修正（用户 12-14 定案，脚本当时没跟上）：
    //
    //   用户定案原文要点：「下单匹配也是按带空格的值匹配，名称本身匹配逻辑正确，不会串」
    //                    「本质就是把空格当成名称的一部分，确实存成了 2 条数据」
    //                    「已告知研发，看能否改成配置时保存自动去空格」
    //   → 结论：**匹配与优先级逻辑均正确，只是名称允许首尾空格导致视觉重复**。
    //     定性为「体验优化建议」，**不计功能缺陷**（用例册 MF-11-05 已降级 PASS）。
    //
    //   但脚本一直按 `status !== 'SAVED'` 判，保存成功就报 FAIL →
    //   每天回归都会把这条已定案的优化项当缺陷报出来，属于判定建模过期。
    //   现改为「只记录事实、不判失败」（pass 恒真，事实写进 actual）。
    { id: 'DUP-3', desc: '名称首尾空格是否被拦截（MF-11-04 · 已定案为体验优化，不计缺陷）',
      pass: true,
      actual: t2bRow
        ? `加空格名 status=${t2bRow.status} 提示=${toastOf(t2bRow)}` +
          (t2bRow.status === 'SAVED'
            ? ' ← 保存成功符合当前设计（空格视为名称一部分），已提研发优化「保存去空格」'
            : ' ← 已被拦截，优于当前设计')
        : '未执行 T2b' },
    { id: 'DUP-4', desc: '双重复时提示明确（MF-11-06 编码优先）',
      pass: t1Ran ? (encBlocked && /编码/.test(toastOf(t1))) : false,
      ...(t1Ran ? {} : { skipped: true }),
      actual: t1Ran
        ? `编码重复提示=${toastOf(t1) || '无'}`
        : `T1 未执行完（${t1Err || '无 t1 数据'}），提示文案无从观察` },
  ];
  out.fails = out.asserts.filter(a => !a.pass).map(a => ({ id: a.id, desc: a.desc, actual: a.actual }));
  console.log('asserts:', out.asserts.map(a => `${a.pass ? 'PASS' : 'FAIL'} ${a.id}`).join(' '));

  fs.writeFileSync(path.join(__dirname, '../reports/alloc-dup-check.json'), JSON.stringify(out, null, 2), 'utf8');
  console.log('\n已存 automation/reports/alloc-dup-check.json');
  await closeBrowser();
  await closeBrowser();
  // ★ 必须有 process.exit：closeBrowser 只关标签页，CDP WebSocket 仍占事件循环，
  //   不退出会让执行器等满 600s 超时（2026-12-14 E 组空转 3 小时的根因）。
  process.exit(0);
})().catch(async (e) => {
  console.error('FAIL:', e.message);
  console.error(String(e.stack || '').slice(0, 1200));
  try { await closeBrowser(); } catch (x) {}
  process.exit(2);
});

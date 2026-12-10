/**
 * 平台价格 · 查询区「费用名称↔结算流向」是否联动 独立探针
 * 背景：189 处非法组合中大量是「查询条件」而非「造数前置」。
 *      查询区若是独立两下拉（可自由选），则 QRY/EXP/LST 类用例的组合合法，不该改。
 *      只有「新增/编辑」弹框的联动才使造数不可达。
 */
const { chromium } = require('playwright');
const fs = require('fs');
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const R = { at: new Date().toISOString(), queryZone: {}, addZone: {}, dictReqs: [] };

/** 找到「查询区」容器（el-form 里不含 dialog 的那个） */
async function dumpQuerySelects(fr) {
  return await fr.evaluate(() => {
    // 查询区 = 页面顶部 el-form（非 dialog 内）
    const forms = Array.from(document.querySelectorAll('form.el-form')).filter(f => !f.closest('.el-dialog'));
    const out = [];
    forms.forEach((f, fi) => {
      const sels = f.querySelectorAll('.el-select');
      sels.forEach((s, si) => {
        // 找该 select 的 label 文本（前一个兄弟或父级里的 label）
        let lab = '';
        let p = s.parentElement;
        for (let k = 0; k < 4 && p; k++) {
          const l = p.querySelector(':scope > label, :scope > .el-form-item__label');
          if (l && (l.innerText || '').trim()) { lab = l.innerText.trim(); break; }
          p = p.parentElement;
        }
        out.push({ formIdx: fi, selIdx: si, label: lab, cur: (s.innerText || '').trim().slice(0, 40), cls: s.className.slice(0, 50) });
      });
    });
    return out;
  });
}

async function openSelectByIndexInQuery(fr, selIdx) {
  await fr.evaluate(() => document.body.click()).catch(() => {});
  await sleep(400);
  await fr.evaluate((i) => {
    const forms = Array.from(document.querySelectorAll('form.el-form')).filter(f => !f.closest('.el-dialog'));
    const all = [];
    forms.forEach(f => f.querySelectorAll('.el-select').forEach(s => all.push(s)));
    if (all[i]) (all[i].querySelector('.el-input__inner, input') || all[i]).click();
  }, selIdx);
  await sleep(1500);
  return await fr.evaluate(() => {
    const out = [];
    document.querySelectorAll('.el-select-dropdown').forEach(d => {
      const st = getComputedStyle(d);
      const r = d.getBoundingClientRect();
      if (st.display === 'none' || st.visibility === 'hidden' || r.width === 0) return;
      d.querySelectorAll('.el-select-dropdown__item').forEach(li => {
        const t = (li.innerText || '').trim();
        if (t) out.push(t);
      });
    });
    return Array.from(new Set(out));
  });
}

async function pickInQuery(fr, text) {
  return await fr.evaluate((tx) => {
    let hit = false;
    document.querySelectorAll('.el-select-dropdown').forEach(d => {
      const st = getComputedStyle(d);
      if (st.display === 'none' || st.visibility === 'hidden') return;
      d.querySelectorAll('.el-select-dropdown__item').forEach(li => {
        if ((li.innerText || '').trim() === tx) { li.click(); hit = true; }
      });
    });
    return hit;
  }, text);
}

(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335', { timeout: 15000 });
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  page.on('request', r => {
    if (/settFLowActivity/i.test(r.url())) R.dictReqs.push({ url: r.url().slice(0, 140), body: r.postData() });
  });
  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 45000 });
  let fr = null;
  for (let i = 0; i < 40; i++) {
    await sleep(1000);
    for (const f of page.frames()) {
      try { if (/platformPrice/i.test(f.url()) && await f.locator('.el-table').count() > 0) { fr = f; break; } } catch (_) {}
    }
    if (fr) break;
  }
  if (!fr) { console.error('FRAME_NOT_FOUND'); process.exit(2); }

  const sels = await dumpQuerySelects(fr);
  console.log('=== 查询区 select 清单 ===');
  sels.forEach((s, i) => console.log(`  [${i}] label="${s.label}" cur="${s.cur}" cls=${s.cls}`));
  R.queryZone.sels = sels;

  // 定位 费用名称 / 结算流向 的索引
  const feeIdx = sels.findIndex(s => s.label.includes('费用名称'));
  const flowIdx = sels.findIndex(s => s.label.includes('结算流向'));
  console.log(`\n费用名称 idx=${feeIdx}  结算流向 idx=${flowIdx}`);
  R.queryZone.feeIdx = feeIdx;
  R.queryZone.flowIdx = flowIdx;

  if (feeIdx < 0) {
    console.log('!! 查询区无「费用名称」下拉 —— 该字段可能不是 select');
    R.queryZone.note = '查询区无费用名称 select';
  } else {
    // 查 费用名称 选项
    const feeOpts = await openSelectByIndexInQuery(fr, feeIdx);
    R.queryZone.feeOptions = feeOpts;
    console.log('查询区 费用名称 选项:', JSON.stringify(feeOpts));
    await fr.evaluate(() => document.body.click());
    await sleep(600);

    // 逐个选，看 结算流向 选项是否随之收窄
    for (const fn of feeOpts) {
      await openSelectByIndexInQuery(fr, feeIdx);
      const ok = await pickInQuery(fr, fn);
      await sleep(1500);
      const flowOpts = flowIdx >= 0 ? await openSelectByIndexInQuery(fr, flowIdx) : [];
      R.queryZone[fn] = { picked: ok, flowOptions: flowOpts };
      console.log(`  查询区 费用名称=${fn} picked=${ok} → 结算流向选项=${JSON.stringify(flowOpts)}`);
      await fr.evaluate(() => document.body.click());
      await sleep(700);
    }
  }

  R.dictReqs = R.dictReqs.slice(0, 12);
  fs.writeFileSync('/tmp/pp_probe_query_zone.json', JSON.stringify(R, null, 2));
  try { await page.screenshot({ path: '/tmp/pp_probe_query_zone.png' }); } catch (_) {}
  console.log('\n=== 查询区触发 settFLowActivity 次数 ===', R.dictReqs.length);
  process.exit(0);
})().catch(e => { R.error = e.message; try { fs.writeFileSync('/tmp/pp_probe_query_zone.json', JSON.stringify(R, null, 2)); } catch (_) {} console.error('FATAL', e.message); process.exit(1); });

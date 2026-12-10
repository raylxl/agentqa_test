/**
 * 平台价格 · 费用名称↔结算流向 联动独立复验（只读探针，第 3 版：按 .el-select 索引）
 * 弹框结构已知：select[0]=费用名称 select[1]=结算流向 select[2]=特殊属性
 *              select[3]=客户 select[4]=业务仓 select[5]=操作仓
 * 目标：对每个费用名称，枚举 结算流向 的全部可选项（不假设、不臆造）
 */
const { chromium } = require('playwright');
const fs = require('fs');
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const R = { at: new Date().toISOString(), feeFlow: {}, dictResp: [], reqs: [] };

async function openDialog(page, fr) {
  await fr.locator('button', { hasText: '新增' }).first().click({ timeout: 15000 });
  await sleep(3500);
  const ok = await fr.evaluate(() => !!Array.from(document.querySelectorAll('.el-dialog')).find(d => {
    const st = getComputedStyle(d);
    return st.display !== 'none' && (d.querySelector('.el-dialog__title')?.innerText || '').trim() === '新增';
  }));
  return ok;
}

/** 点开第 idx 个 el-select，返回可见选项文本数组 */
async function openSelectAndDump(fr, idx) {
  // 先关掉所有 popper
  await fr.evaluate(() => document.body.click()).catch(() => {});
  await sleep(400);
  const sels = fr.locator('.el-dialog:visible .el-select, .el-dialog .el-select');
  // 用 evaluate 精确点（避免 actionability 卡）
  await fr.evaluate((i) => {
    const dlg = Array.from(document.querySelectorAll('.el-dialog')).find(d => {
      const st = getComputedStyle(d);
      return st.display !== 'none' && (d.querySelector('.el-dialog__title')?.innerText || '').trim() === '新增';
    });
    const list = dlg.querySelectorAll('.el-select');
    if (list[i]) list[i].querySelector('.el-input__inner, .el-select__wrapper, input')?.click?.() || list[i].click();
  }, idx);
  await sleep(1500);
  return await fr.evaluate(() => {
    const out = [];
    document.querySelectorAll('.el-select-dropdown').forEach(d => {
      const st = getComputedStyle(d);
      if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return;
      const r = d.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      d.querySelectorAll('.el-select-dropdown__item').forEach(li => {
        const t = (li.innerText || '').trim();
        if (t) out.push(t);
      });
    });
    return Array.from(new Set(out));
  });
}

/** 点选指定文本的选项 */
async function pickByText(fr, text) {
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

  page.on('response', async r => {
    const u = r.url();
    if (/getBasicDictList|settFLowActivity|getDict|costCode/i.test(u)) {
      try { R.dictResp.push({ url: u.slice(0, 160), body: await r.json() }); } catch (_) {}
    }
  });
  page.on('request', r => {
    if (/getBasicDictList|settFLowActivity|getDict|costCode/i.test(r.url())) {
      R.reqs.push({ url: r.url().slice(0, 160), body: r.postData() });
    }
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

  const opened = await openDialog(page, fr);
  console.log('dialog opened:', opened);
  if (!opened) { console.error('DIALOG_NOT_OPEN'); process.exit(2); }

  // === 步骤1：先看 费用名称 默认值与全部选项 ===
  const feeOpts = await openSelectAndDump(fr, 0);
  R.feeFlow['__费用名称可选值__'] = feeOpts;
  console.log('费用名称 全部选项:', JSON.stringify(feeOpts));
  await fr.evaluate(() => document.body.click());
  await sleep(600);

  // === 步骤2：逐个费用名称，看 结算流向 选项 ===
  for (const feeName of feeOpts) {
    // 选费用名称
    await openSelectAndDump(fr, 0);
    const picked = await pickByText(fr, feeName);
    await sleep(1500);
    // 读当前费用名称显示值（确认选中）
    const curFee = await fr.evaluate(() => {
      const dlg = Array.from(document.querySelectorAll('.el-dialog')).find(d => {
        const st = getComputedStyle(d);
        return st.display !== 'none' && (d.querySelector('.el-dialog__title')?.innerText || '').trim() === '新增';
      });
      const s = dlg.querySelectorAll('.el-select')[0];
      return (s.innerText || '').trim();
    });
    // 打开结算流向
    const flowOpts = await openSelectAndDump(fr, 1);
    R.feeFlow[feeName] = { picked, curFee, flowOptions: flowOpts };
    console.log(`费用名称=${feeName} picked=${picked} 当前显示=${curFee} → 结算流向选项=${JSON.stringify(flowOpts)}`);
    await fr.evaluate(() => document.body.click());
    await sleep(800);
  }

  // 重置：关闭弹框（取消）
  try { await page.keyboard.press('Escape'); } catch (_) {}
  try { await page.screenshot({ path: '/tmp/pp_probe_fee_flow_v3.png' }); R.shot = '/tmp/pp_probe_fee_flow_v3.png'; } catch (_) {}
  fs.writeFileSync('/tmp/pp_probe_fee_flow_v3.json', JSON.stringify(R, null, 2));
  console.log('\n=== DICT RESPONSES ===');
  console.log(JSON.stringify(R.dictResp, null, 1).slice(0, 3000));
  console.log('\n=== DICT REQUESTS ===');
  console.log(JSON.stringify(R.reqs, null, 1).slice(0, 2000));
  process.exit(0);
})().catch(e => {
  R.error = e.message;
  try { fs.writeFileSync('/tmp/pp_probe_fee_flow_v3.json', JSON.stringify(R, null, 2)); } catch (_) {}
  console.error('FATAL', e.message);
  process.exit(1);
});

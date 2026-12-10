/**
 * 平台价格 · 查询区「费用名称↔结算流向」联动验证（v2：按 .modelItem 索引）
 * 查询区 6 个 modelItem 下拉：idx1=费用名称 idx2=结算流向 idx3=特殊属性 idx4=客户 idx5=业务仓 idx6=操作仓
 */
const { chromium } = require('playwright');
const fs = require('fs');
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const R = { at: new Date().toISOString(), items: [], feeFlow: {}, dictReqs: [] };

async function openItem(fr, idx) {
  await fr.evaluate(() => document.body.click()).catch(() => {});
  await sleep(400);
  const ok = await fr.evaluate((i) => {
    const list = document.querySelectorAll('.modelItem .el-select');
    if (!list[i]) return false;
    (list[i].querySelector('.el-input__inner, input') || list[i]).click();
    return true;
  }, idx);
  await sleep(1600);
  return ok;
}
async function visibleOpts(fr) {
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
async function pick(fr, text) {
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
async function curOf(fr, idx) {
  return await fr.evaluate((i) => {
    const list = document.querySelectorAll('.modelItem .el-select');
    return list[i] ? (list[i].innerText || '').trim() : null;
  }, idx);
}

(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335', { timeout: 15000 });
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  page.on('request', r => {
    if (/settFLowActivity/i.test(r.url())) R.dictReqs.push({ url: 'settFLowActivity', body: r.postData() });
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
  console.log('frame ok');

  // 列出 6 个 modelItem 的当前值（无 label，靠位置 + 后续验证）
  R.items = await fr.evaluate(() => Array.from(document.querySelectorAll('.modelItem')).map((m, i) => ({
    i, txt: (m.innerText || '').trim().slice(0, 40),
    hasSel: !!m.querySelector('.el-select'),
    ph: m.querySelector('input')?.placeholder || '',
  })));
  console.log('=== 查询区 modelItem 清单 ===');
  R.items.forEach(m => console.log(`  [${m.i}] hasSel=${m.hasSel} txt="${m.txt}" ph="${m.ph}"`));

  // 费用名称 idx=1 的全部选项
  await openItem(fr, 0);
  const feeOpts = await visibleOpts(fr);
  R.feeFlow['__费用名称选项__'] = feeOpts;
  console.log('\n费用名称 选项:', JSON.stringify(feeOpts));
  await fr.evaluate(() => document.body.click());
  await sleep(700);

  for (const fn of feeOpts) {
    await openItem(fr, 0);
    const ok = await pick(fr, fn);
    await sleep(1600);
    const curFee = await curOf(fr, 0);
    // 打开结算流向 idx=2
    await openItem(fr, 1);
    const flowOpts = await visibleOpts(fr);
    R.feeFlow[fn] = { picked: ok, curFee, flowOptions: flowOpts };
    console.log(`  费用名称=${fn} picked=${ok} curFee="${curFee}" → 结算流向选项=${JSON.stringify(flowOpts)}`);
    await fr.evaluate(() => document.body.click());
    await sleep(800);
  }

  fs.writeFileSync('/tmp/pp_query_zone_v3.json', JSON.stringify(R, null, 2));
  try { await page.screenshot({ path: '/tmp/pp_query_zone_v3.png' }); } catch (_) {}
  console.log('\n=== settFLowActivity 请求 ===');
  console.log(JSON.stringify(R.dictReqs, null, 1));
  process.exit(0);
})().catch(e => { R.error = e.message; try { fs.writeFileSync('/tmp/pp_query_zone_v3.json', JSON.stringify(R, null, 2)); } catch (_) {} console.error('FATAL', e.message); process.exit(1); });

/**
 * 平台价格 · 费用名称↔结算流向 联动独立复验探针（只读，不写库）
 * 目的：验证 r2_ledger.jsonl:2 (probe fee_flow_linkage) 的结论是否成立
 *   probe 声称：流量管理费→仅[总部收操作仓]；业务管理费→仅[总部收业务仓]
 *   需求原文截图反证：序号1「贴单兜底报价」= 业务管理费 + 总部收操作仓
 * 输出：每条费用名称下 结算流向 的**全部可选项**（枚举，不做假设）
 */
const { chromium } = require('playwright');
const fs = require('fs');

const OUT = '/tmp/pp_probe_fee_flow_result.json';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const R = { at: new Date().toISOString(), steps: [], dictResp: [], feeFlow: {} };

function log(...a) { console.log('[PROBE]', ...a); }

(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335', { timeout: 15000 });
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();

  // 抓字典接口响应（settFLowActivity / costCode 字典）
  page.on('response', async r => {
    const u = r.url();
    if (/getBasicDictList|settFLowActivity|getDict/i.test(u)) {
      try { R.dictResp.push({ url: u, body: await r.json() }); } catch (_) {}
    }
  });
  page.on('request', r => {
    if (/getBasicDictList|settFLowActivity|getDict/i.test(r.url())) {
      try { R.steps.push({ req: r.url(), body: r.postData() }); } catch (_) {}
    }
  });

  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 45000 });

  // 等业务 frame 就绪
  let fr = null;
  for (let i = 0; i < 40; i++) {
    await sleep(1000);
    for (const f of page.frames()) {
      try {
        if (/platformPrice|quoteprice/i.test(f.url()) && await f.locator('.el-table').count() > 0) { fr = f; break; }
      } catch (_) {}
    }
    if (fr) break;
  }
  if (!fr) { R.error = '业务 frame 未找到'; fs.writeFileSync(OUT, JSON.stringify(R, null, 2)); console.error('FRAME_NOT_FOUND'); process.exit(2); }
  log('frame ok:', fr.url());

  // 点「新增」
  const addBtn = fr.locator('button', { hasText: /^新增$|新增/ }).first();
  await addBtn.click({ timeout: 15000 });
  await sleep(3000);
  log('clicked 新增');

  // 弹框内找到 费用名称 / 结算流向 两个 form-item（按 el-form-item label 定位）
  async function dumpSelectOptions(label) {
    // 精确定位：el-form-item 的 label 文本以 label 开头
    const items = fr.locator('.el-form-item');
    const n = await items.count();
    for (let i = 0; i < n; i++) {
      const it = items.nth(i);
      const t = (await it.innerText().catch(() => '')) || '';
      const head = t.split('\n')[0].replace(/[*\s]/g, '');
      if (head === label || head.startsWith(label)) {
        const sel = it.locator('.el-select').first();
        if (await sel.count() === 0) continue;
        // 已选中值
        const cur = (await sel.innerText().catch(() => '')).trim();
        await sel.click({ timeout: 10000 });
        await sleep(1200);
        // 收集所有可见 popper 选项
        const opts = await fr.evaluate(() => {
          const out = [];
          document.querySelectorAll('.el-select-dropdown').forEach(d => {
            const st = getComputedStyle(d);
            if (st.display === 'none' || st.visibility === 'hidden') return;
            d.querySelectorAll('.el-select-dropdown__item').forEach(li => {
              const txt = (li.innerText || '').trim();
              if (txt) out.push(txt);
            });
          });
          return Array.from(new Set(out));
        });
        return { label, current: cur, options: opts };
      }
    }
    return { label, current: null, options: [], err: 'form-item 未命中' };
  }

  // 1) 先清空/看默认：费用名称 默认选项
  const feeDefault = await dumpSelectOptions('费用名称');
  R.feeFlow['默认'] = { fee: feeDefault };
  log('费用名称 默认选项:', JSON.stringify(feeDefault.options));
  // 关闭
  await page.keyboard.press('Escape').catch(() => {});
  await sleep(600);

  // 2) 逐个费用名称：先选该费用名称，再看 结算流向 的选项
  const feeNames = (feeDefault.options && feeDefault.options.length) ? feeDefault.options : ['流量管理费', '业务管理费'];
  for (const feeName of feeNames) {
    // 打开费用名称下拉并点选
    const items = fr.locator('.el-form-item');
    const n = await items.count();
    let picked = false;
    for (let i = 0; i < n; i++) {
      const it = items.nth(i);
      const t = (await it.innerText().catch(() => '')) || '';
      if (!t.split('\n')[0].replace(/[*\s]/g, '').startsWith('费用名称')) continue;
      const sel = it.locator('.el-select').first();
      if (await sel.count() === 0) continue;
      await sel.click({ timeout: 10000 });
      await sleep(900);
      // 精确匹配选项文本（可能带空格）
      const opt = fr.locator('.el-select-dropdown:visible .el-select-dropdown__item').filter({ hasText: new RegExp('^\\s*' + feeName + '\\s*$') }).first();
      if (await opt.count() === 0) {
        // 退化：包含匹配
        const opt2 = fr.locator('.el-select-dropdown:visible .el-select-dropdown__item').filter({ hasText: feeName }).first();
        if (await opt2.count()) { await opt2.click({ timeout: 8000 }); picked = true; }
      } else {
        await opt.click({ timeout: 8000 }); picked = true;
      }
      break;
    }
    await sleep(1500);
    log(`选择费用名称=${feeName} picked=${picked}`);

    // 读 结算流向 的选项
    const flow = await dumpSelectOptions('结算流向');
    R.feeFlow[feeName] = { picked, flow };
    log(`  → 结算流向选项:`, JSON.stringify(flow.options));
    await page.keyboard.press('Escape').catch(() => {});
    await sleep(800);
  }

  // 截图留证
  try { await page.screenshot({ path: '/tmp/pp_probe_fee_flow.png', fullPage: false }); R.shot = '/tmp/pp_probe_fee_flow.png'; } catch (_) {}
  fs.writeFileSync(OUT, JSON.stringify(R, null, 2));
  console.log('=== RESULT ===');
  console.log(JSON.stringify(R.feeFlow, null, 2));
  process.exit(0);
})().catch(e => {
  R.error = e.message;
  try { fs.writeFileSync(OUT, JSON.stringify(R, null, 2)); } catch (_) {}
  console.error('FATAL', e.message);
  process.exit(1);
});

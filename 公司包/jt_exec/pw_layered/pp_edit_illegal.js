/**
 * 决定性验证：编辑弹框打开「业务管理费+总部收操作仓」存量记录时，结算流向显示什么？
 * 若显示=总部收操作仓 → 联动只在"新建选择"时生效，存量可为非法态（组合是有效系统状态）
 * 若显示被重置/为空 → 联动是硬约束，非法态无法维持
 */
const { chromium } = require('playwright');
const fs = require('fs');
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9335', { timeout: 15000 });
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  const captured = [];
  page.on('response', async r => {
    if (/getDetail|getPageList|settFLowActivity/.test(r.url())) {
      try { captured.push({ url: r.url().replace('http://gateway-ll.test.ztoeco.com', ''), body: await r.json() }); } catch (_) {}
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
  await sleep(3000);

  // 用报价编码精确查询 PTF092157（业务管理费+总部收操作仓 存量记录）
  const codeInput = fr.locator('.modelItem input[placeholder*="请输入"]').first();
  await codeInput.fill('PTF092157').catch(e => console.log('fill 失败:', e.message.slice(0, 60)));
  await sleep(800);
  await fr.locator('button', { hasText: /^查询$/ }).first().click({ timeout: 10000 });
  await sleep(4000);

  // 读该行
  const rowData = await fr.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('.el-table__body tbody tr'));
    return rows.map(tr => Array.from(tr.querySelectorAll('td')).map(td => (td.innerText || '').trim()).filter(Boolean));
  });
  console.log('=== 查询结果行 ===');
  console.log(JSON.stringify(rowData, null, 1).slice(0, 1200));

  // 找该行的「编辑」按钮并点击
  const editBtn = fr.locator('.el-table__body tbody tr').first().locator('button:has-text("编辑"), span:has-text("编辑"), a:has-text("编辑")').first();
  const cnt = await editBtn.count();
  console.log('\n编辑按钮 count =', cnt);
  if (cnt === 0) {
    // 退化：列出该行所有可点元素
    const btns = await fr.evaluate(() => {
      const tr = document.querySelector('.el-table__body tbody tr');
      return Array.from(tr?.querySelectorAll('button, a, span[class*=link]') || []).map(b => (b.innerText || '').trim()).filter(Boolean);
    });
    console.log('行内可点元素:', JSON.stringify(btns));
    process.exit(0);
  }
  await editBtn.click({ timeout: 15000 });
  await sleep(4000);

  // 读编辑弹框里 费用名称 / 结算流向 的值
  const dlgVals = await fr.evaluate(() => {
    const dlg = Array.from(document.querySelectorAll('.el-dialog')).find(d => {
      const st = getComputedStyle(d);
      return st.display !== 'none' && ['新增', '编辑', '修改'].includes((d.querySelector('.el-dialog__title')?.innerText || '').trim());
    });
    if (!dlg) return { err: 'no dialog' };
    const sels = Array.from(dlg.querySelectorAll('.el-select'));
    return {
      title: (dlg.querySelector('.el-dialog__title')?.innerText || '').trim(),
      selCount: sels.length,
      sels: sels.map((s, i) => ({ i, txt: (s.innerText || '').trim() })),
      // 名称输入框
      nameInput: dlg.querySelector('input[placeholder*="报价名称"]')?.value,
    };
  });
  console.log('\n=== 编辑弹框字段值 ===');
  console.log(JSON.stringify(dlgVals, null, 1));

  console.log('\n=== 弹框标题 ==='); console.log(JSON.stringify(dlgVals.title));
  console.log('\n=== 捕获的接口（settFLowActivity 请求体最关键）===');
  captured.filter(c => /settFLowActivity/.test(c.url)).forEach(c => console.log('  ', c.url));
  const detail = captured.find(c => /getDetail/.test(c.url));
  if (detail) {
    const d = detail.body?.data || {};
    console.log('\n=== getDetail 返回关键字段 ===');
    console.log(JSON.stringify({ costName: d.costName, costCode: d.costCode, settFlow: d.settFlow, settFlowName: d.settFlowName, quoteCode: d.quoteCode }, null, 1));
  }

  await page.screenshot({ path: '/tmp/pp_edit_illegal.png' });
  console.log('\n截图: /tmp/pp_edit_illegal.png');
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

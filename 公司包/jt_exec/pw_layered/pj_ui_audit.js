/**
 * pj_ui_audit.js — UI 勾选+审核按钮过审（D3A 试验）
 */
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.connectOverCDP('http://127.0.0.1:9334', { timeout: 6000 });
  const p = await b.contexts()[0].newPage();
  await p.goto('http://jt-ll.test.ztoeco.com/app/#/phecda/quote/basePrice1', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  let f = null;
  for (let w = 0; w < 18; w++) {
    await new Promise(r => setTimeout(r, 2000));
    for (const fr of p.frames()) {
      if (fr.url().includes('basePrice1')) {
        const n = await fr.locator('button:has-text("查询")').count().catch(() => 0);
        if (n) { f = fr; break; }
      }
    }
    if (f) break;
  }
  if (!f) { console.log('页面未就绪'); process.exit(0); }
  const nameInput = f.locator('input').first();
  await nameInput.fill('PJTEST-D3A').catch(() => {});
  await f.locator('button:has-text("查询")').first().click().catch(() => {});
  await new Promise(r => setTimeout(r, 4000));
  const row = f.locator('.el-table__body tr').first();
  const cb = row.locator('.el-checkbox').first();
  if (await cb.count()) { await cb.click().catch(e => console.log('勾选 err', String(e).slice(0, 40))); }
  await new Promise(r => setTimeout(r, 800));
  const auditBtn = f.locator('button:has-text("审核")').first();
  if (await auditBtn.count()) {
    await auditBtn.click().catch(e => console.log('审核点击 err', String(e).slice(0, 40)));
    await new Promise(r => setTimeout(r, 3000));
    const confirm = f.locator('.el-message-box button:has-text("确认"), .el-message-box button:has-text("确定")').first();
    if (await confirm.count()) { await confirm.click().catch(() => {}); await new Promise(r => setTimeout(r, 2500)); }
    const msg = await f.locator('.el-message').allInnerTexts().catch(() => []);
    console.log('UI 审核提示:', JSON.stringify(msg.slice(0, 3)));
  } else { console.log('审核按钮未找到'); }
  await f.locator('button:has-text("查询")').first().click().catch(() => {});
  await new Promise(r => setTimeout(r, 3000));
  const rows = await f.locator('.el-table__body tr').allInnerTexts().catch(() => []);
  console.log('查询后首行:', (rows[0] || '').replace(/\n/g, '|').slice(0, 130));
  await p.close();
  await b.close();
  process.exit(0);
})().catch(e => { console.log('ERR', e.message.slice(0, 50)); process.exit(1); });

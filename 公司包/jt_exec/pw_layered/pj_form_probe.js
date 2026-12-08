/**
 * pj_form_probe.js — 新增表单 DOM 结构探针：点新增→dump 表单 label/控件结构（修定位器用）
 */
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.connectOverCDP('http://127.0.0.1:9334', { timeout: 6000 });
  const p = await b.contexts()[0].newPage();
  await p.goto('http://jt-ll.test.ztoeco.com/app/#/phecda/quote/basePrice1', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  let f = null;
  for (let w = 0; w < 20; w++) {
    await new Promise(r => setTimeout(r, 2000));
    for (const fr of p.frames()) {
      if (fr.url().includes('basePrice1') && await fr.locator('button:has-text("新增")').count().catch(() => 0)) { f = fr; break; }
    }
    if (f) break;
  }
  if (!f) { console.log('列表页未就绪'); process.exit(0); }
  await f.locator('button:has-text("新增")').first().click();
  await new Promise(r => setTimeout(r, 30000));
  // dump：所有含「小票/费用/派件」文本的元素及其结构路径
  const struct = await f.evaluate(() => {
    const out = [];
    const walk = (el, path) => {
      if (!el || el.children.length > 60) return;
      const t = (el.childNodes.length === 1 && el.textContent) ? el.textContent.trim().slice(0, 10) : '';
      if (t && /小票|费用名称|费用类型/.test(t)) {
        out.push({ text: t, tag: el.tagName, cls: String(el.className).slice(0, 30), path: path.slice(0, 6) });
      }
      for (const c of el.children) walk(c, path.concat(el.tagName + '.' + String(el.className).split(' ')[0]));
    };
    walk(document.body, []);
    return out.slice(0, 12);
  }).catch(() => []);
  console.log('结构:', JSON.stringify(struct, null, 1));
  // 表单容器是什么
  const formInfo = await f.evaluate(() => {
    const dlg = document.querySelector('.el-dialog, .el-drawer, [class*=dialog], [class*=modal]');
    const forms = document.querySelectorAll('.el-form');
    return { dialog: dlg ? String(dlg.className).slice(0, 40) : null, formCount: forms.length, bodyLen: document.body.innerText.length };
  }).catch(() => ({}));
  console.log('容器:', JSON.stringify(formInfo));
  const drawerTxt = await f.evaluate(() => {
    const d = document.querySelector('.el-drawer, [class*=drawer]');
    return d ? d.innerText.slice(0, 600) : '(drawer 未找到)';
  }).catch(() => '(err)');
  console.log('drawer文本:', String(drawerTxt).replace(/\n/g, '⏎'));
  await p.screenshot({ path: '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/派件费分章/evidence/ADD_新增drawer_30s.png' }).catch(() => {});
  const drawerTxt2 = await f.evaluate(() => {
    const d = document.querySelector('.el-drawer, [class*=drawer]');
    return d ? d.innerText.slice(0, 800) : '(无)';
  }).catch(() => '(err)');
  console.log('drawer文本30s:', String(drawerTxt2).replace(/\n/g, '⏎').slice(0, 400));
  await p.close();
  await b.close();
  process.exit(0);
})().catch(e => { console.log('ERR', e.message.slice(0, 60)); process.exit(1); });

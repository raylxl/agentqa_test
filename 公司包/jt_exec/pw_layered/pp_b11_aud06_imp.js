/**
 * B11 补证 · P3：TC-AUD-06 导入产数据 modifyBy 取证（v3）
 *
 * 关键修正：
 *  1. 页面混入「提工单」frame(10.7.76.161:3000)，会遮住点击 → 先按业务 frame 定位并按 Escape 关浮层
 *  2. 导入弹框是 el-modal-dialog + el-dialog，文件输入框隐藏在 el-upload 内，
 *     不能靠 .el-dialog input[type=file] 直接选（弹框打开时机/层级不稳）
 *  3. 用 DOM 原生 click 打开弹框 + page.setInputFiles 到 document 内唯一 file input
 */
const { chromium } = require('playwright');
const fs = require('fs');
const PORT = process.env.CDP_PORT || '9334';
const GW = 'http://gateway-ll.test.ztoeco.com';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const OUTDIR = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/evidence';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TS = Date.now().toString().slice(-6);
const KEEP = ['id', 'quoteCode', 'quoteName', 'auditStatus', 'auditBy', 'auditTime',
  'modifyBy', 'modifyTime', 'createBy', 'createTime', 'costCode', 'settFlow'];
const pick = o => { if (!o) return null; const r = {}; for (const f of KEEP) if (f in o) r[f] = o[f]; return r; };
const NM = process.env.IMP_NAME || 'B11导入IMPTEST';

(async () => {
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`, { timeout: 60000 });
  const ctx = b.contexts()[0];
  const page = ctx.pages().find(p => p.url().includes('platformPrice')) || await ctx.newPage();
  await page.bringToFront().catch(() => { });
  if (!page.url().includes('platformPrice')) {
    await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 60000 }); await sleep(14000);
  }
  const token = await page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
  if (!token) { console.error('无 token'); process.exit(3); }

  const call = (p, body) => page.evaluate(async ({ u, bb, tt }) => {
    const r = await fetch(u, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: tt, authtoken: tt, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' },
      body: JSON.stringify(bb),
    });
    return await r.text();
  }, { u: GW + p, bb: body, tt: token });

  const detail = async id => {
    try { const d = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id })); return d && d.data ? d.data : null; } catch (e) { return null; }
  };
  const out = { at: new Date().toISOString(), ts: TS, evidence_for: 'TC-AUD-06 导入产数据 B11 补证', import_name: NM, steps: {} };

  // 业务 frame
  let f0 = null;
  for (const fr of page.frames()) {
    const has = await fr.evaluate(() => Array.from(document.querySelectorAll('button'))
      .some(x => x.textContent.trim() === '导入')).catch(() => false);
    if (has) { f0 = fr; break; }
  }
  if (!f0) { console.error('无业务 frame'); process.exit(7); }
  console.log('业务 frame:', f0.url().slice(0, 70));

  // 关遮挡浮层
  await page.keyboard.press('Escape').catch(() => { });
  await sleep(600);

  // 打开导入弹框（DOM 原生 click，避开遮挡）
  const opened = await f0.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('button')).find(x => x.textContent.trim() === '导入');
    if (!btn) return false;
    btn.click();
    return true;
  });
  await sleep(3000);
  const dlgState = await f0.evaluate(() => {
    const dlgs = document.querySelectorAll('.el-dialog');
    const inputs = document.querySelectorAll('input[type=file]');
    return { dlgs: dlgs.length, inputs: inputs.length, txt: dlgs.length ? (dlgs[0].textContent || '').slice(0, 60) : null };
  });
  console.log('弹框状态:', JSON.stringify(dlgState));
  out.steps.dialog = dlgState;
  if (!dlgState.dlgs) { console.error('弹框未开'); out.steps.result = 'no_dialog'; fs.writeFileSync(`${OUTDIR}/B11_补证_AUD06导入_${TS}.json`, JSON.stringify(out, null, 2)); process.exit(8); }

  // 上传文件（file input 可能隐藏，setInputFiles 仍可用）
  try {
    const fi = f0.locator('input[type=file]').first();
    await fi.setInputFiles('/tmp/b11_imp.xlsx', { timeout: 20000 });
    await sleep(3000);
    console.log('文件已选');
    out.steps.upload = 'ok';
  } catch (e) {
    console.log('选文件异常:', e.message.slice(0, 120));
    out.steps.upload = 'err: ' + e.message.slice(0, 120);
  }

  // 点确定（坐标点击，规避遮挡）
  const pos = await f0.evaluate(() => {
    const dlgs = Array.from(document.querySelectorAll('.el-dialog'));
    for (const d of dlgs) {
      const btn = Array.from(d.querySelectorAll('button')).find(x => x.textContent.trim() === '确定');
      if (btn) { const r = btn.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    }
    return null;
  });
  if (pos) {
    await page.mouse.click(pos.x, pos.y);
    await sleep(6000);
    console.log('已点确定');
    out.steps.confirm = 'clicked';
  } else {
    console.log('未找到确定按钮');
    out.steps.confirm = 'not_found';
  }

  // 导入提醒 → 取消
  await f0.evaluate(() => {
    const m = document.querySelector('.el-overlay-message-box');
    if (m) { const c = Array.from(m.querySelectorAll('button')).find(x => x.textContent.trim() === '取消'); if (c) c.click(); }
  }).catch(() => { });
  await sleep(2500);

  // 导入记录
  try {
    const rec = JSON.parse(await call('/phecda/api/phecda/wbasic/import/findImportFileList', { pageNum: 1, pageSize: 3 }));
    const lst = (rec.data && (rec.data.list || rec.data.records)) || [];
    out.steps.import_rec = lst.slice(0, 3).map(x => ({ id: x.id, status: x.status, desc: x.statusDesc, lines: x.importLineSize, err: (x.errorInfo || '').slice(0, 80) }));
    console.log('导入记录:', JSON.stringify(out.steps.import_rec));
  } catch (e) { }

  // 找导入行
  const qf = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 100, quoteName: NM }));
  const rows = (qf && qf.data && qf.data.items) || [];
  const row = rows.find(x => (x.quoteName || '').indexOf(NM) >= 0) || rows[0];
  out.steps.found_rows = rows.map(x => ({ id: x.id, code: x.quoteCode, name: x.quoteName, audit: x.auditStatus }));

  if (!row) {
    console.log('未找到导入行');
    out.steps.result = 'no_row_after_import';
  } else {
    out.steps.before_audit = { id: row.id, f: pick(await detail(row.id)) };
    console.log('导入行审核前:', JSON.stringify(out.steps.before_audit.f));

    const ar = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditStatus: 1, auditIds: [row.id] }));
    out.steps.audit = { code: ar.statusCode || ar.code, msg: ar.message };
    console.log('审核:', ar.statusCode || ar.code, ar.message);
    await sleep(1500);
    out.steps.after_audit = { id: row.id, f: pick(await detail(row.id)) };
    console.log('导入行审核后:', JSON.stringify(out.steps.after_audit.f));

    const bf = out.steps.before_audit.f, af = out.steps.after_audit.f;
    out.verdict = {
      modifyBy_after: af.modifyBy, modifyTime_after: af.modifyTime, auditBy: af.auditBy,
      audit_not_overwrote: bf.modifyBy === af.modifyBy,
      matches_manual_new: af.modifyBy === null,
      conclusion: (bf.modifyBy === af.modifyBy)
        ? (af.modifyBy === null
          ? '导入行审核后 modifyBy=null，与手工新增完全一致（B11 口径成立）'
          : '导入行审核后 modifyBy=' + af.modifyBy + '（与手工新增不一致，需记录）')
        : '审核改写了 modifyBy（B11 口径被推翻）',
    };
    console.log('\n判定:', JSON.stringify(out.verdict, null, 2));
  }

  const p = `${OUTDIR}/B11_补证_AUD06导入_${TS}.json`;
  fs.writeFileSync(p, JSON.stringify(out, null, 2), 'utf8');
  console.log('==== 完成 ====', p);
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });

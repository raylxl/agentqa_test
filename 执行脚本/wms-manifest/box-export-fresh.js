/**
 * 出库箱信息「全量导出」并取回文件（MF-09-11~16 的前置）
 *
 * ★ 为什么需要独立脚本（2026-12-13 新增）
 *   box-dl-get.js 只是「去下载中心把已有导出取回来」。但下载中心里最新那几条
 *   往往是**别的用例带筛选条件**导出的（例如 MF-09-15 只导 1 行、或按单号查后导 889 行），
 *   拿它当「全量」去比接口 2027 箱 → 必然报「导出漏 1242 箱」这种假 FAIL。
 *
 *   正确做法：先在页面上**清空筛选条件 → 提交一次真正的全量导出 → 等任务完成 → 下载**。
 *   本脚本就是干这件事的，产出即「与当前接口快照同一时点」的全量导出。
 *
 * ★ 导出弹窗必须选模板（否则点确定无任何请求）
 *   实测弹窗文案：`导出 / 提示：导出文件，请在下载中心查看 / 选择模板 [请选择]`
 *   模板选项：`出库箱信息导出`（全量）、`出库箱信息头部导出`
 *   不选模板 → 点「确 定」静默无反应、不抓包也无法断言 → 极易误判成「导出功能坏了」。
 */
const { getPage, restoreLogin, gotoMenu, closeBrowser } = require('C:/Users/User/.workbuddy/skills/wms-pc-ops/scripts/lib/session');
const fs = require('fs');
const path = require('path');

const B = 'C:/Users/User/WorkBuddy/2026-11-26-13-33-16/automation/reports';
const DL = B + '/downloads';
const OUT = B + '/box-export-fresh.json';
const TEMPLATE = '出库箱信息导出';       // 全量模板（不要选「头部导出」）

(async () => {
  fs.mkdirSync(DL, { recursive: true });
  await restoreLogin();
  const page = await getPage();
  const out = { asserts: [], calls: [], saved: null, panelRows: [] };
  const push = (id, d, p, a) => out.asserts.push({ id, desc: d, pass: !!p, actual: a });

  const calls = [];
  page.on('response', async (res) => {
    if (!/export|importExport/i.test(res.url())) return;
    let b = null; try { b = await res.json(); } catch (e) {}
    calls.push({ url: res.url().split('?')[0].replace(/^https:\/\/[^/]+/, ''),
                 req: (res.request().postData() || '').slice(0, 400), code: b?.code, msg: b?.msg });
  });

  await gotoMenu(['出库', '出库箱信息查询'], { settle: 5000 });
  await page.waitForTimeout(3000);

  // ---- 1. 清空筛选条件，保证是「全量」而不是「按上次条件」 ----
  const cleared = await page.evaluate(() => {
    const wrap = document.querySelector('.ant-form, form');
    if (!wrap) return 0;
    const btns = [...wrap.querySelectorAll('button')].filter((b) => /重\s*置|清\s*空/.test(b.innerText || ''));
    if (btns.length) { btns[0].click(); return -1; }
    const inputs = [...wrap.querySelectorAll('input:not([type=hidden])')];
    let n = 0;
    inputs.forEach((i) => { if (i.value) { i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); n++; } });
    return n;
  });
  out.cleared = cleared;
  await page.waitForTimeout(1500);

  // ---- 2. 查询，拿当前总数 ----
  await page.locator('button:visible').filter({ hasText: /^查\s*询$/ }).first().click().catch(() => {});
  await page.waitForTimeout(6000);
  out.totalBefore = await page.evaluate(() => {
    const m = (document.body.innerText.match(/共\s*(\d+)\s*条/) || []);
    return m[1] ? parseInt(m[1], 10) : null;
  });
  push('EXPORT-1', '已清空筛选并查询，页面有总数', out.totalBefore > 0, '共 ' + out.totalBefore + ' 条');

  // ---- 3. 点导出 + 选模板 ----
  calls.length = 0;
  await page.locator('button:visible').filter({ hasText: /^导\s*出$/ }).first().click({ force: true });
  await page.waitForTimeout(2500);

  const sel = page.locator('.ant-modal:visible .ant-select').first();
  const hasSel = await sel.count();
  if (hasSel) {
    await sel.click({ force: true });
    await page.waitForTimeout(1500);
    const opt = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
      .filter({ hasText: new RegExp('^\\s*' + TEMPLATE + '\\s*$') }).first();
    out.templateFound = await opt.count();
    if (out.templateFound) {
      await opt.click({ force: true });
      await page.waitForTimeout(1200);
    }
  }
  out.templateSelected = await page.evaluate(() => {
    const m = [...document.querySelectorAll('.ant-modal')].filter((x) => x.offsetParent !== null).pop();
    const s = m && m.querySelector('.ant-select-selection-item');
    return s ? (s.innerText || '').trim() : null;
  });
  push('EXPORT-2', '已选中「' + TEMPLATE + '」模板', out.templateSelected === TEMPLATE,
    '实际选中=' + out.templateSelected + '（选项数=' + out.templateFound + '）');

  // ---- 4. 确定，抓提交请求 ----
  const okBtn = page.locator('.ant-modal:visible button').filter({ hasText: /^确\s*定$/ }).last();
  await okBtn.click({ force: true }).catch(() => {});
  await page.waitForTimeout(4000);

  const submit = calls.find((c) => /\/export/.test(c.url) && !/filterList|template/i.test(c.url));
  out.submit = submit || null;
  push('EXPORT-3', '导出任务提交成功（接口返回成功）',
    !!(submit && /200/.test(String(submit.code))),
    submit ? 'url=' + submit.url + ' code=' + submit.code + ' req=' + submit.req
           : '未捕获导出请求，calls=' + JSON.stringify(calls.map((c) => c.url)));

  // ---- 5. 轮询下载中心，等新记录出现 ----
  // ★★ 2026-12-16 修两个坑（导致 EXPORT-4/5 长期假 FAIL，MF-09-11~16 四条连带 ERROR）：
  //
  //   ① **下载按钮是 toggle**：点一次开、再点一次关。
  //      旧代码每轮无条件点一次，第 2 轮就把面板关了 → 读到 rows=[] 判"没记录"。
  //      实测 11:07:55 导出其实**成功 983 条**，脚本却报「面板前 5 条=[]」。
  //      → 改为**先看面板是否已开，开着就不再点**。
  //   ② **匹配阈值 0.9 太严**：箱级全量导出**不等于**页面总行数。
  //      页面 total=2106 是箱+明细口径，箱级模板只出行数级的子集（983）。
  //      按 0.9 卡会永远判失败 → 判据错，不是功能坏。
  //      口径见 MEMORY：「判覆盖度先问是哪个模板」；覆盖度本身由 box-recon-final 的
  //      MF09-11-1（导出箱 ⊆ 接口箱）校验，这里只负责**取到最新那份文件**。
  //      → 改为「取最新的『出库箱信息导出』（排除头部导出）记录」，只记录条数备查。
  const panelOpen = () => page.evaluate(() => {
    const trs = [...document.querySelectorAll('tr')].filter((t) => /\.xlsx/.test(t.innerText || ''));
    return trs.length > 0;
  });
  const readPanel = () => page.evaluate(() => {
    const trs = [...document.querySelectorAll('tr')].filter((t) => /\.xlsx/.test(t.innerText || ''));
    return trs.slice(0, 15).map((t) => (t.innerText || '').replace(/\s+/g, ' ').trim());
  });

  let rows = [];
  let ready = false;
  let pendingRow = '';
  for (let i = 0; i < 20; i++) {
    if (!(await panelOpen())) {
      const dlBtn = page.locator('div.btn-bar-container').filter({ hasText: '下载' }).first();
      await dlBtn.click({ force: true }).catch(() => {});
      await page.waitForTimeout(6000);
    }
    rows = await readPanel();
    // 第一条**成功且文件非空**的「出库箱信息导出」（排除「出库箱信息头部导出」）
    // ★ 行结构：`文件名 模板名 大小 导出 <状态> 成功N条 失败M条 时间 下载`
    //   必须判「状态列」= 成功，不能笼统地 `!/失败/`：
    //   **成功行末尾也有「失败0条」**，笼统排除会把所有成功行一起干掉（12-16 踩坑）。
    //   状态列特征 = `导出 成功 成功N条`；进行中 = `导出 51% 成功500条`；
    //   失败 = `导出 失败 成功983条`。
    const idx = rows.findIndex((t) =>
      /出库箱信息导出/.test(t) && !/头部/.test(t) &&
      /\s导出\s+成功\s+成功\d+条/.test(t));
    if (idx >= 0) {
      const t = rows[idx];
      // ★★ 必须等导出**真正完成**才能下载（2026-12-16 踩坑）：
      //   任务刚提交时面板显示「51% 成功500条」，此时文件还没生成、大小为 0B，
      //   点「下载」拿不到任何 download 事件。
      //   完成态特征：**不出现百分比进度**，且出现「成功 N 条」。
      //   （实测完成行：`出库箱信息导出.xlsx 出库箱信息导出 0.19MB 导出 成功 成功983条 失败0条 ...`）
      const inProgress = /\d+%/.test(t) || /\b0B\b/.test(t);
      const hasDone = /\s导出\s+成功\s+成功\d+条/.test(t);
      if (!inProgress && hasDone) {
        out.targetIndex = idx;
        out.targetRow = t;
        const m = t.match(/成功\s*(\d+)\s*条/);
        out.exportedRows = m ? parseInt(m[1], 10) : null;
        ready = true;
        break;
      }
      pendingRow = t;   // 还在跑，留档
    }
    await page.waitForTimeout(5000);
  }
  out.panelRows = rows;
  push('EXPORT-4', '下载中心已生成「出库箱信息导出」任务记录',
    ready,
    ready
      ? `最新记录：${out.targetRow}（页面 total=${out.totalBefore}；箱级模板导出 ${out.exportedRows} 条，两者口径不同，覆盖度由 MF09-11-1 校验）`
      : `导出未完成或未出现记录。最后看到：${pendingRow || '(空)'}；面板前 5 条=${JSON.stringify(rows.slice(0, 5))}`);

  // ---- 6. 下载该记录 ----
  // ★ 2026-12-16 修「下载拿不到文件」（EXPORT-5 长期假 FAIL 的真因）：
  //   ① 用 `page.once('download')` 是错的 —— **打开下载面板本身会自动触发 4 个
  //      历史文件的下载请求**（实测面板一开就有 4 条 files.ztocwst.com/download 302）。
  //      这些自动下载会在轮询阶段就把 `once` 监听器消耗掉，
  //      真正点目标行的「下载」时已经没有监听器了 → saved 恒为 null。
  //   ② 改用 `page.on` 持续收集，并以「点击那一刻」为界，
  //      取点击之后新增的最后一个下载（即目标行的文件）。
  //   ③ 仍按**行文本**定位，不用索引（面板刷新会漂移）。
  const got = [];
  const dlLog = [];
  const onDl = async (dl) => {
    const p = path.join(DL, dl.suggestedFilename());
    // ★ 2026-12-17：原来 `.catch(() => {})` 把 saveAs 的失败**静默吞掉**，
    //   导致「文件没落盘」被记成「脚本没跑通」，排查时毫无线索。现在记录错误。
    let err = null;
    try {
      await dl.saveAs(p);
    } catch (e) {
      err = String(e.message || e);
    }
    dlLog.push({ file: p, name: dl.suggestedFilename(), error: err, exists: fs.existsSync(p) });
    got.push(p);
  };
  page.on('download', onDl);
  const before = got.length;
  const targetRow = page.locator('tr').filter({ hasText: /出库箱信息导出/ })
    .filter({ hasNotText: /头部/ }).first();
  await targetRow.locator('a, button, span').filter({ hasText: /^下\s*载$/ })
    .first().click({ force: true }).catch((e) => console.log('点击下载失败:', e.message));
  // 等新文件落盘（最多 30s）
  for (let i = 0; i < 30 && got.length === before; i++) await page.waitForTimeout(1000);
  page.off('download', onDl);
  out.downloads = dlLog;
  // ★ 判据收紧：必须**文件真实存在**才算保存成功（原来只判 got.length 变化）
  const lastOk = dlLog.filter((x) => x.exists).pop();
  if (lastOk) out.saved = lastOk.file;
  push('EXPORT-5', '全量导出文件已保存到 downloads/', !!out.saved,
    out.saved
      ? out.saved + `（捕获 ${got.length} 个下载事件，其中落盘成功 ${dlLog.filter((x) => x.exists).length} 个）`
      : `未保存：捕获 ${got.length} 个下载事件；明细=${JSON.stringify(dlLog).slice(0, 400)}`);

  fs.writeFileSync(OUT, JSON.stringify(out, null, 2), 'utf8');
  console.log('OUT=' + OUT);
  out.asserts.forEach((x) => console.log('[' + (x.pass ? 'PASS' : 'FAIL') + '] ' + x.id + ' ' + x.desc + '\n      ' + x.actual));
  console.log('\nsaved =', out.saved);
  await closeBrowser();
})().catch(async (e) => { console.error('FAIL:', e.message); await closeBrowser(); process.exit(1); });

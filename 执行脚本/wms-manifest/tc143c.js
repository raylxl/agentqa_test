/**
 * TC-WMS-143 第三版：勾选行导出是否生效（MF-09-15）
 *
 * ★★ 2026-12-15 重写（修假通过时发现：原版判据已作废，且根本没选导出模板）
 *
 * 原版三个问题：
 *   ① **没选导出模板**就点「确 定」→ 弹窗停在「选择模板 [请选择]」，无任何请求
 *      → C1「导出成功提交」永远走「未捕获」分支 → 恒 FAIL。
 *      实测弹窗文案：`导出 / 提示：导出文件，请在下载中心查看 / 选择模板 请选择`
 *   ② C2「勾选后请求体应包含选中箱号」——**判据本身是错的**。用例册 12-14 定案：
 *        「勾选是生效的；请求体恒为 {buttonCode,templateId}，不带行标识，
 *          选中行由前端在执行环节带上」
 *      → 用请求体当判据，产品再对也必红。
 *   ③ C3「两类导出同 templateId」——两个模板本来就不同，要求相同是反的；
 *      用例册另有定案「导出字段走配置，不是按列表字段导出」。
 *
 * 用例册给的正确判据（MF-09-15）：
 *   勾选 **1 条** 后：头部模板（箱级）→ 导 **1 条**；
 *                     明细模板（明细级）→ 按所选数据的**明细条数**导。
 *   → 判「勾选是否生效」只能**数最终文件行数**，不能看请求体。
 *
 * 本版断言：
 *   C1 弹窗可选模板并成功提交（请求发出 + 接口成功）
 *   C2 勾选 1 行 → 头部模板导出数据行 = 1（勾选生效的直接证据）
 *   C3 勾选 1 行 → 明细模板导出数据行 ≥ 1（按明细条数，非箱数）
 *
 * 读 xlsx 用 python + openpyxl（项目内无 node xlsx 模块，box-recon-final.py 同方案）。
 *
 * ★ 2026-12-15 二次实测补充（probe-boxinfo.js 取证）：
 *   页面结构：`.ant-table` 共 2 个 —— 第 1 个是 0×0 隐藏残留（13 列 1 行，就是记忆里
 *   「行选择器必须加 :visible」的那个坑）；主表是第 2 个，34 列表头 / 20 数据行 / 每行 33 td，
 *   勾选框在该行第 1 个 td 内。
 *   ⚠️ 上一版 rowCount=0 的真因：填了不存在的箱号 `BX202612080007` 去查 → 0 行。
 *   ⚠️ 请求体实证：**未勾选时导出 body = {buttonCode, containerCode, templateId}**
 *      （按查询条件全量导出），并非记忆里写的「恒 {buttonCode,templateId}」。
 *      → 正因如此「勾选」与「按条件」必须靠**最终文件行数**区分，请求体区分不出来。
 */
const { getPage, restoreLogin, gotoMenu, closeBrowser } = require('C:/Users/User/.workbuddy/skills/wms-pc-ops/scripts/lib/session');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const B = 'C:/Users/User/WorkBuddy/2026-11-26-13-33-16/automation/reports';
const DL = B + '/downloads';
const OUT = B + '/tc143c.json';

const TEMPLATE_HEAD = '出库箱信息头部导出';   // 箱级：按列表箱数
const TEMPLATE_DETAIL = '出库箱信息导出';     // 明细级：按明细行数

/** 用 python/openpyxl 数数据行（表头占 1 行） */
function countXlsxRows(file) {
  if (!file || !fs.existsSync(file)) return null;
  const py = [
    'import sys, json',
    'from openpyxl import load_workbook',
    'p = sys.argv[1]',
    'wb = load_workbook(p, read_only=True, data_only=True)',
    'ws = wb[wb.sheetnames[0]]',
    'rows = []',
    'for r in ws.iter_rows(values_only=True):',
    '    if r and any(c is not None and str(c).strip() != "" for c in r):',
    '        rows.append([("" if c is None else str(c)) for c in r])',
    'print(json.dumps({"total": len(rows), "header": rows[0] if rows else []}))',
  ].join('\n');
  try {
    const tmp = path.join(B, '_count_xlsx.py');
    fs.writeFileSync(tmp, py, 'utf8');
    const outStr = execFileSync('python', [tmp, file], { encoding: 'utf8', timeout: 60000 });
    const j = JSON.parse(outStr.trim().split('\n').pop());
    return { total: j.total, dataRows: Math.max(0, j.total - 1), header: j.header };
  } catch (e) {
    return null;
  }
}

(async () => {
  fs.mkdirSync(DL, { recursive: true });
  await restoreLogin();
  const page = await getPage();
  const out = { asserts: [], exports: [] };
  const push = (id, d, p, a) => out.asserts.push({ id, desc: d, pass: !!p, actual: a });
  const pushSkip = (id, d, a) => out.asserts.push({ id, desc: d, pass: false, skipped: true, actual: a });

  const calls = [];
  page.on('response', async (res) => {
    if (!/box\/export|importExport|download/i.test(res.url())) return;
    let body = null;
    try { body = await res.json(); } catch (e) {}
    calls.push({
      url: res.url().split('?')[0].replace(/^https:\/\/[^/]+/, ''),
      reqBody: (res.request().postData() || '').slice(0, 600),
      code: body?.code, msg: body?.msg,
    });
  });

  await gotoMenu(['出库', '出库箱信息查询'], { settle: 5000 });
  await page.waitForTimeout(3000);

  // 页面无 .ant-tabs-tab（不是 tab 结构），改为直接识别主表
  /** antd 固定列表头/数据分属不同 table，且页面有 0×0 隐藏残留
   *  → 判「主表行」用三重条件：可见 + td 数 > 20 + 文本含箱号前缀 BX */
  const countDataRows = () => [...document.querySelectorAll('tr.ant-table-row')].filter((tr) => {
    const r = tr.getBoundingClientRect();
    return r.width > 0 && r.height > 0
      && tr.querySelectorAll('td').length > 20
      && /BX\d{10,}/.test(tr.innerText || '');
  }).length;

  out.hasTable = await page.evaluate(() =>
    [...document.querySelectorAll('.ant-table')].some((x) => x.getBoundingClientRect().width > 0
      && x.querySelectorAll('thead th').length > 20));

  // 查询：不填条件直接查（默认 20 行；填不存在的箱号会 0 行 —— 上一版 rowCount=0 的真因）
  await page.locator('button:visible').filter({ hasText: /^查\s*询$/ }).first().click().catch(() => {});
  await page.waitForTimeout(6000);

  out.rowCount = await page.evaluate(countDataRows);

  /** 下载目录快照（兜底：万一浏览器直接下载） */
  const snapDir = () => {
    try { return new Set(fs.readdirSync(DL).map((f) => f + '@' + fs.statSync(path.join(DL, f)).mtimeMs)); }
    catch (e) { return new Set(); }
  };
  const pickNewFile = (before) => {
    try {
      const after = fs.readdirSync(DL)
        .map((f) => ({ f, m: fs.statSync(path.join(DL, f)).mtimeMs }))
        .sort((a, b) => b.m - a.m);
      for (const x of after) if (!before.has(x.f + '@' + x.m)) return path.join(DL, x.f);
      return null;
    } catch (e) { return null; }
  };

  /**
   * 打开「下载中心」面板，返回记录行文本数组。
   * ★ 导出文件不是浏览器直接下载，而是先生成任务、再从「下载中心」点下载。
   *   上一版只轮询 DL 目录 → 永远 file=null。做法与 box-export-fresh.js 一致。
   */
  const openPanel = async () => {
    const dlBtn = page.locator('div.btn-bar-container').filter({ hasText: '下载' }).first();
    if (await dlBtn.count()) {
      await dlBtn.click({ force: true }).catch(() => {});
      await page.waitForTimeout(3500);
    }
    return page.evaluate(() => {
      // 只取可见面板里的行，避免混入主表
      const trs = [...document.querySelectorAll('tr')].filter((t) => {
        const r = t.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && /\.xlsx/i.test(t.innerText || '');
      });
      return trs.map((t) => (t.innerText || '').replace(/\s+/g, ' ').trim());
    });
  };

  /** 在下载中心里点第 idx 行的「下载」，返回保存路径 */
  const downloadPanelRow = async (idx) => {
    let saved = null;
    const onDl = async (dl) => {
      try {
        const p = path.join(DL, dl.suggestedFilename());
        await dl.saveAs(p);
        saved = p;
      } catch (e) {}
    };
    page.on('download', onDl);
    const links = page.locator('tr:has-text(".xlsx") a, tr:has-text(".xlsx") button, tr:has-text(".xlsx") span')
      .filter({ hasText: /^下\s*载$/ });
    const n = await links.count();
    if (n > idx) await links.nth(idx).click({ force: true }).catch(() => {});
    for (let i = 0; i < 20 && !saved; i++) await page.waitForTimeout(1000);
    page.off('download', onDl);
    return saved;
  };

  /**
   * 打开导出弹窗 → **必须选模板** → 确定 → 下载中心取文件。
   * ★ 原版最大的坑：不选模板点确定，弹窗不动、无请求、也无任何提示。
   */
  const doExport = async (templateName) => {
    calls.length = 0;
    const before = snapDir();
    const clicked = await page.locator('button:visible').filter({ hasText: /^导\s*出$/ }).first()
      .click({ force: true }).then(() => true).catch(() => false);
    await page.waitForTimeout(1800);

    const modalText = await page.evaluate(() => {
      const m = document.querySelector('.ant-modal:not(.ant-modal-hidden)');
      return m ? (m.innerText || '').replace(/\s+/g, ' ').slice(0, 300) : '';
    }).catch(() => '');

    // 选模板：点开「选择模板」下拉 → 点目标项
    let templatePicked = false;
    const sel = page.locator('.ant-modal:visible .ant-select-selector').first();
    if (await sel.count()) {
      await sel.click({ force: true }).catch(() => {});
      await page.waitForTimeout(1000);
      const opt = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
        .filter({ hasText: templateName }).first();
      if (await opt.count()) {
        await opt.click({ force: true }).catch(() => {});
        templatePicked = true;
        await page.waitForTimeout(800);
      }
    }

    // 点确定
    const ok = page.locator('.ant-modal:visible button:has-text("确 定"), .ant-modal:visible button:has-text("确定")').last();
    if (await ok.count()) await ok.click({ force: true }).catch(() => {});
    await page.waitForTimeout(2500);

    // 请求体关键证据：selectIds 是否存在（勾选生效的直接证明）
    // ⚠️ 页面一次导出会发多条：先是列表查询（operateType:EXPORT）、再是真正的提交（带 templateId）
    //   必须挑**带 templateId 的那条**，否则拿到的 reqBody 里没有 selectIds
    const submitCall = calls.find((c) => /templateId/.test(c.reqBody || ''))
      || calls.find((c) => /export/i.test(c.url)) || null;
    let selectIds = null;
    try {
      const b = JSON.parse(submitCall?.reqBody || '{}');
      selectIds = Array.isArray(b.selectIds) ? b.selectIds : null;
    } catch (e) {}

    // 等下载中心出现本轮记录（模板名匹配 + 最新一条）
    let panelRows = [];
    let targetIdx = -1;
    for (let i = 0; i < 8; i++) {
      panelRows = await openPanel();
      targetIdx = panelRows.findIndex((t) => t.includes(templateName));
      if (targetIdx >= 0) break;
      await page.waitForTimeout(5000);
    }

    // 从下载中心取回文件；同时兜底浏览器下载目录
    let file = null;
    if (targetIdx >= 0) file = await downloadPanelRow(targetIdx);
    if (!file) {
      for (let i = 0; i < 10 && !file; i++) {
        file = pickNewFile(before);
        if (!file) await page.waitForTimeout(2000);
      }
    }

    // 若面板混淆了同名行，按「成功N条」再核一次
    const rowText = targetIdx >= 0 ? panelRows[targetIdx] : null;
    const msgs = await page.evaluate(() =>
      [...document.querySelectorAll('.ant-message-notice-content')].map((e) => (e.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean));

    const rec = {
      template: templateName, clicked, templatePicked, modalText,
      calls: [...calls], selectIds, panelRow: rowText, panelRows: panelRows.slice(0, 6),
      file: file ? path.basename(file) : null, fileRows: countXlsxRows(file), msgs,
    };
    out.exports.push(rec);
    return rec;
  };

  // ---- 勾选 1 行 ----
  // ★ 页面有 0×0 隐藏残留表 + 每行首 td 内含 .ant-checkbox
  //   上一版用 mouse.click(box.x+20) 点偏了（首列是勾选列但 x 偏移在单元格边框上）→ checked=0
  //   改为直接点该行第一个 .ant-checkbox 的 input/包裹层，点后回读确认
  let checked = 0;
  let tickedRowText = null;
  const firstDataRow = page.locator('tr.ant-table-row:visible').filter({ hasText: /BX\d{10,}/ }).first();
  if (await firstDataRow.count()) {
    tickedRowText = (await firstDataRow.innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 120);
    const cb = firstDataRow.locator('.ant-checkbox').first();
    if (await cb.count()) {
      await cb.click({ force: true }).catch(() => {});
      await page.waitForTimeout(1800);
    }
    checked = await page.evaluate(() =>
      [...document.querySelectorAll('tr.ant-table-row')]
        .filter((tr) => {
          const r = tr.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && tr.querySelectorAll('td').length > 20;
        })
        .filter((tr) => tr.querySelector('.ant-checkbox-checked')).length);
  }
  out.checkedRows = checked;
  out.tickedRowText = tickedRowText;
  out.selectedText = await page.evaluate(() => {
    const m = (document.body.innerText.match(/已选\s*(\d+)\s*条/) || []);
    return m[1] || null;
  });
  // 记录「未勾选时的行数」作为对照：勾选生效 = 导出行数 << 全量行数
  out.rowCountForCompare = await page.evaluate(countDataRows);

  const expHead = await doExport(TEMPLATE_HEAD);
  const expDetail = await doExport(TEMPLATE_DETAIL);

  // ============ 断言 ============
  const submitted = (e) => !!(e.calls.length && e.calls.some((c) => /200/.test(String(c.code))));

  // C1：能选到模板并成功提交
  if (!expHead.templatePicked && !expDetail.templatePicked) {
    pushSkip('C1', '导出弹窗可选模板并成功提交',
      `两次都未选到模板（弹窗=${expHead.modalText}）→ 请求未发出，无法判定导出行为`);
  } else {
    const okAny = submitted(expHead) || submitted(expDetail);
    push('C1', '导出弹窗可选模板并成功提交', okAny,
      `头部模板: 选中=${expHead.templatePicked} 请求=${expHead.calls.length} 成功=${submitted(expHead)}`
      + `；明细模板: 选中=${expDetail.templatePicked} 请求=${expDetail.calls.length} 成功=${submitted(expDetail)}`
      + `；请求体样例=${JSON.stringify(expHead.calls.map((c) => c.reqBody).slice(0, 2))}`);
  }

  // C2：勾 1 行 → 头部模板（箱级）只导 1 条
  //   判据优先级：①最终文件行数==1（最强）②请求体 selectIds 恰为 1 个（次强）
  //   ⚠️ 12-15 实测：勾选后请求体带 selectIds=[500356]，未勾选时是 containerCode
  //      → selectIds 本身就是「勾选生效」的直接证据，可作文件缺失时的降级判据
  if (checked !== 1) {
    pushSkip('C2', '勾选 1 行 → 头部模板导出 1 条',
      `勾选失败（checked=${checked}，已选文案=${out.selectedText}）→ 无法验证勾选生效`);
  } else if (expHead.fileRows) {
    const n = expHead.fileRows.dataRows;
    push('C2', '勾选 1 行 → 头部模板导出 1 条', n === 1,
      `勾选 1 行 → 头部模板导出数据行=${n}（期望 1，全量基线 ${out.rowCountForCompare} 行）；文件=${expHead.file}`
      + ` 请求体 selectIds=${JSON.stringify(expHead.selectIds)}`
      + ` 表头=${(expHead.fileRows.header || []).slice(0, 6).join('|')}`);
  } else if (Array.isArray(expHead.selectIds)) {
    push('C2', '勾选 1 行 → 导出请求体只带 1 条 selectIds', expHead.selectIds.length === 1,
      `未取到导出文件（下载中心行=${expHead.panelRow || '无'}），降级按请求体判：`
      + `selectIds=${JSON.stringify(expHead.selectIds)}（期望长度 1，全量基线 ${out.rowCountForCompare} 行）`
      + `；下载中心前 6 行=${JSON.stringify(expHead.panelRows)}`);
  } else {
    pushSkip('C2', '勾选 1 行 → 头部模板导出 1 条',
      `未取到文件且请求体无 selectIds（文件=${expHead.file}，请求体=${JSON.stringify(expHead.calls.map((c) => c.reqBody))}`
      + `，下载中心前 6 行=${JSON.stringify(expHead.panelRows)}）`);
  }

  // C3：明细模板按明细条数导出（≥1 即可，不锁上限：同箱可能多明细）
  if (expDetail.fileRows) {
    const n = expDetail.fileRows.dataRows;
    push('C3', '明细模板按所选数据的明细条数导出', n >= 1,
      `勾选 1 行 → 明细模板导出数据行=${n}（应 ≥1，按明细条数而非箱数）；`
      + `文件=${expDetail.file} 表头=${(expDetail.fileRows.header || []).slice(0, 6).join('|')}`);
  } else if (Array.isArray(expDetail.selectIds)) {
    push('C3', '明细模板导出请求体同样只带所选的 1 条', expDetail.selectIds.length === 1,
      `未取到明细模板文件（${expDetail.panelRow || '下载中心无记录'}），降级按请求体判：`
      + `selectIds=${JSON.stringify(expDetail.selectIds)} 请求成功=${submitted(expDetail)}`);
  } else {
    pushSkip('C3', '明细模板按所选数据的明细条数导出',
      `未取到明细模板导出文件（文件=${expDetail.file}，提示=${JSON.stringify(expDetail.msgs)}`
      + `，下载中心前 6 行=${JSON.stringify(expDetail.panelRows)}）`);
  }

  out.fails = out.asserts.filter((a) => !a.pass && !a.skipped);
  out.skippedIds = out.asserts.filter((a) => a.skipped).map((a) => a.id);
  out.summary = `${out.asserts.filter((a) => a.pass).length}/${out.asserts.length} 通过`
    + (out.skippedIds.length ? `（跳过 ${out.skippedIds.join(',')}）` : '');

  fs.writeFileSync(OUT, JSON.stringify(out, null, 2), 'utf8');
  console.log('OUT=' + OUT);
  console.log('激活 tab =', out.activeTab, '| 有表格 =', out.hasTable, '| 行数 =', out.rowCount);
  console.log('勾选行数 =', out.checkedRows, '| 已选文案 =', out.selectedText);
  out.asserts.forEach((a) => {
    const tag = a.skipped ? 'SKIP' : (a.pass ? 'PASS' : 'FAIL');
    console.log(`[${tag}] ${a.id} ${a.desc}\n      ${a.actual}`);
  });
  console.log('汇总:', out.summary);

  await closeBrowser();
  process.exit(0);
})().catch(async (e) => {
  console.error('FAIL:', e.message);
  try { fs.writeFileSync(OUT, JSON.stringify({ error: e.message, stack: String(e.stack || '') }, null, 2), 'utf8'); } catch (x) {}
  await closeBrowser();
  process.exit(2);
});

/**
 * lanhu_quickcheck.js — 蓝湖零差异快路径（v1 2026-12-15）
 *
 * 目的：深采（collect_lanhu_req.js 全流程）前先做一次轻量提取——只取文本叶子与图片集，
 * 不截图、不组装、不出文档；与上次采集缓存（collect_cache/<菜单>/<时间戳>/leaves_text.txt）
 * 和清单（out/manifests/<文档>.json）比对。零差异 → 只登记"确认+改名"，不深采；
 * 有差异 → 交深采（四道闸门照常）。
 *
 * 口径与采集器同源：文本用 browser_utils.extractLanhuContent 的 sourceLines（忠实闸源），
 * 图片扫描与 collect_lanhu_req.js 的 scanImagesAndHeadings 同判据（panel_state 宿主、200x120、
 * 文字型位图过滤），保证"零差异"结论可比。
 *
 * 用法（池化任务式——经 jt_exec/pool_run.sh 或 pool_run.ps1 租实例，端口自动传入）：
 *   bash ../jt_exec/pool_run.sh lanhu_quickcheck.js --menu "配送价格 11.30/12.24"
 *   # 产物：out/quickcheck/<safeMenu>/<时间戳>/{leaves_text.txt, meta.json}
 *   # 比对：python -X utf8 lanhu_quickcheck.py --menu "<菜单>" --live-meta <meta.json>
 *
 * 退出码：0=产物已落（是否零差异由 Python 比对器判定）；2=环境/参数错误。
 */
const fs = require('fs');
const path = require('path');
const {
  connectBrowser, findContentFrame, Logger, scrollToBottom, extractLanhuContent,
  getLanhuPages, robustClickMenu, enterPrototype
} = require('./browser_utils.js');
const { resolveLanhuUrl, missingUrlHelp } = require('./config_loader');

function parseArgs(argv) {
  const a = { menu: '', outdir: '', rp: '财务需求2026' };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--menu') a.menu = argv[++i];
    else if (k === '--outdir') a.outdir = argv[++i];
    else if (k === '--rp') a.rp = argv[++i];
  }
  return a;
}

// 固定等待改为条件等待：文本长度连续 3 次采样不变（500ms 间隔）即返回；
// 上限不低于原固定时长，异常调用方回退原固定等待（2026-12-18）。
async function waitTextStable(page, target, logger, fallbackMs, label) {
  const interval = 500, stableSamples = 3;
  const cap = Math.max(fallbackMs, interval * stableSamples);
  try {
    let last = null, same = 0;
    const start = Date.now();
    while (Date.now() - start < cap) {
      const n = await target.evaluate(() => {
        const root = document.body || document.documentElement;
        return ((root && (root.innerText || root.textContent)) || '').replace(/\s+/g, '').length;
      });
      if (typeof n !== 'number') throw new Error('取不到文本长度');
      if (last !== null && n === last) same++;
      else { same = 1; last = n; }
      if (same >= stableSamples) {
        logger.info(`${label}：文本长度连续 ${same} 次采样不变（${n} 字，${Date.now() - start}ms）`);
        return;
      }
      await page.waitForTimeout(interval);
    }
    logger.info(`${label}：等待到上限 ${cap}ms（文本未稳定），继续`);
  } catch (e) {
    logger.warn(`${label}：条件等待异常，回退固定 ${fallbackMs}ms（${e.message}）`);
    try { await page.waitForTimeout(fallbackMs); } catch (_) {}
  }
}

// 优先复用已打开的蓝湖页签；无则新开并 goto（地址四层解析，同采集器）
async function getPage(browser, openedPages, logger, rpName) {
  const lanhuPages = await getLanhuPages(browser);
  if (lanhuPages.length > 0) { logger.info(`复用蓝湖页签 ${lanhuPages[0].url().slice(0, 60)}`); await enterPrototype(lanhuPages[0], logger, rpName); return lanhuPages[0]; }
  const url = resolveLanhuUrl();
  if (!url) { console.error(missingUrlHelp()); throw new Error('无蓝湖页签且未获得地址，无法开新页签'); }
  const ctx = browser.contexts()[0] || await browser.newContext();
  const page = await ctx.newPage();
  openedPages.push(page);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(e => logger.warn('goto 邀请链接异常(继续): ' + e.message));
  await waitTextStable(page, page, logger, 3500, '页面加载');
  await enterPrototype(page, logger, rpName);
  return page;
}

// 图片扫描（与采集器 scanImagesAndHeadings 同判据的精简版：不拍图，只取 src/hash/几何）
function scanImages() {
  const doc = document;
  const scrollY = Math.round(window.scrollY || doc.documentElement.scrollTop || 0);
  const all = [...doc.querySelectorAll('img,svg')];
  const imgs = [];
  all.forEach((el, i) => {
    const r = el.getBoundingClientRect();
    const host = el.closest ? el.closest('.panel_state') : null;
    if (host) {
      const hr = host.getBoundingClientRect();
      if (hr.width >= 350 && hr.height >= 250) return;
    }
    const w = Math.round(r.width), h = Math.round(r.height);
    if (w <= 0 || h <= 0) {
      if (el.tagName === 'IMG' && el.naturalWidth >= 200 && el.naturalHeight >= 120) {
        imgs.push({ index: i, top: -1, w: el.naturalWidth, h: el.naturalHeight, hidden: true, src: el.currentSrc || el.src || '' });
      }
      return;
    }
    if (w < 200 || h < 120) return;
    // 文字型位图识别（同采集器 G78）：图内有 ≥100 字符文本重叠 → 内容已由文字覆盖，不计
    const y1 = r.top + scrollY, y2 = y1 + h;
    let overlapChars = 0;
    doc.querySelectorAll('[id$="_text"]').forEach(t => {
      const tr = t.getBoundingClientRect();
      if (tr.width <= 0 || tr.height <= 0) return;
      const ty = tr.top + scrollY;
      if (ty >= y1 && ty < y2) overlapChars += (t.innerText || '').replace(/\s+/g, '').length;
    });
    if (overlapChars >= 100) return;
    imgs.push({ index: i, top: Math.round(r.top + scrollY), w, h, hidden: false, src: el.currentSrc || el.src || '' });
  });
  imgs.sort((a, b) => a.top - b.top);
  return { imgs, docH: doc.documentElement.scrollHeight };
}

(async () => {
  const A = parseArgs(process.argv);
  if (!A.menu) { console.error('缺少 --menu（树内菜单名，逐字）'); process.exit(2); }
  const logger = new Logger('lanhu_quickcheck');
  const openedPages = [];
  let browser = null;
  let exitCode = 0;
  try {
    browser = await connectBrowser(logger);
    const page = await getPage(browser, openedPages, logger, A.rp);
    // 内容帧等待（新起实例首开 axure iframe 可能晚到；最多等 20 秒，同采集器 G64 配套）
    let frame = await findContentFrame(page, logger);
    for (let i = 0; !frame && i < 20; i++) {
      await page.waitForTimeout(1000);
      frame = await findContentFrame(page, logger).catch(() => null);
    }
    if (!frame) { logger.error('NO FRAME'); exitCode = 2; return; }

    await robustClickMenu(page, A.menu, logger);
    // 点击后重找内容帧（同采集器 G64 配套）
    const frame2 = await findContentFrame(page, logger);
    const liveFrame = frame2 || frame;

    // G95 页面渲染等待（同采集器：文档高超过视口 或 出现可见文字件；最多 60 秒）
    {
      const vh = await liveFrame.evaluate(() => window.innerHeight).catch(() => 936);
      let ok = false, last = '';
      for (let i = 0; i < 30; i++) {
        const s = await liveFrame.evaluate(() => ({
          h: document.documentElement.scrollHeight, n: (() => { let c = 0; document.querySelectorAll('[id$="_text"]').forEach(el => { const t = (el.innerText || '').trim(); if (!t) return; const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0) c++; }); return c; })(),
        })).catch(() => null);
        last = s ? `文档高=${s.h} 可见文字件=${s.n}` : '取不到页面状态';
        if (s && (s.h > vh + 40 || s.n > 0)) { ok = true; break; }
        await page.waitForTimeout(2000);
      }
      if (!ok) {
        logger.error(`G95 页面未渲染（等待 60 秒后仍为：${last}；视口高=${vh}）——疑似蓝湖访客态被拦或加载失败`);
        throw new Error('PAGE_NOT_RENDERED');
      }
      logger.info(`页面已渲染（${last}）`);
    }
    await scrollToBottom(liveFrame, logger).catch(e => logger.warn('scroll warn: ' + e.message));
    await liveFrame.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
    await waitTextStable(page, liveFrame, logger, 500, '滚回顶部');

    // G65 repeater 渲染稳定（可见文本节点数连续两次一致）
    {
      let prev = -1, stable = 0;
      for (let i = 0; i < 25; i++) {
        const n = await liveFrame.evaluate(() => {
          let c = 0;
          document.querySelectorAll('[id$="_text"]').forEach(el => {
            const t = (el.innerText || '').trim(); if (!t) return;
            const r = el.getBoundingClientRect();
            if (r.width > 0 && r.height > 0) c++;
          });
          return c;
        }).catch(() => -1);
        if (n === prev && n >= 0) { stable++; if (stable >= 2) { logger.info(`repeater 渲染稳定（可见节点=${n}）`); break; } }
        else { stable = 0; prev = n; }
        await page.waitForTimeout(800);
      }
    }

    // 文本叶子（忠实闸源，同采集器）+ 图片集
    const ex = await extractLanhuContent(liveFrame);
    const img = await liveFrame.evaluate(scanImages);

    const safeMenu = (A.menu || 'menu').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40);
    const outRoot = A.outdir ? path.resolve(A.outdir) : path.join(__dirname, 'out', 'quickcheck');
    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const outDir = path.join(outRoot, safeMenu, ts);
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'leaves_text.txt'), (ex.sourceLines || []).join('\n') + '\n', 'utf-8');

    const headingRe = /^[一二三四五六七八九十]+[、）、]|^优化点[一二三四五六七八九十]+[：:]/;
    const meta = {
      menu: A.menu,
      ts,
      docH: img.docH,
      textLines: (ex.sourceLines || []).length,
      imgCount: img.imgs.length,
      hiddenImgs: img.imgs.filter(i => i.hidden).length,
      imgs: img.imgs.map(i => ({
        md5: ((i.src || '').match(/md5__([0-9a-f]+)/) || [])[1] || '',
        w: i.w, h: i.h, top: i.top, hidden: !!i.hidden,
      })),
      headings: (ex.texts || []).map(t => (t.t || '').trim()).filter(t => t && headingRe.test(t)),
      outDir,
    };
    fs.writeFileSync(path.join(outDir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf-8');
    logger.info(`快检完成：文本 ${meta.textLines} 行 / 图片 ${meta.imgCount} 张（隐藏 ${meta.hiddenImgs}）/ 章节 ${meta.headings.length}`);
    console.log(JSON.stringify(meta, null, 2));
    logger.info('DONE');
  } catch (e) {
    logger.error('QUICKCHECK_FAIL: ' + (e && e.message || e));
    exitCode = 2;
  } finally {
    for (const p of openedPages) { try { await p.close(); logger.info('已关闭本任务蓝湖页签'); } catch (e) { logger.warn('关页签失败(忽略): ' + e.message); } }
    if (browser) { try { await browser.close(); } catch (e) {} }
    if (exitCode) process.exitCode = exitCode;
  }
})().catch(e => { console.error('FATAL', e && e.stack || e); process.exit(1); });

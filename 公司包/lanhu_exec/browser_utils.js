/**
 * browser_utils.js - 浏览器和蓝湖操作公共模块
 * 
 * 功能：
 * - 统一的端口检查和浏览器启动
 * - CDP连接管理
 * - 蓝湖页面查找
 * - 重试机制
 * - 智能等待
 * - 日志系统
 */

const { chromium } = require('playwright');
const net = require('net');
const fs = require('fs');
const path = require('path');

// ==================== 配置 ====================
// 端口解析序（池化）：命令行第一个纯数字参数（pool_run.sh 以 $PORT 传入）→ env CDP_PORT → 无（连接时报错）
// 本模块不自启浏览器：实例由 jt_exec/browser_pool.js 统一租借/释放（任务式，采完关蓝湖页签再 release）
function resolveCdpPort() {
  const argvPort = process.argv.slice(2).map(s => parseInt(s, 10)).find(n => Number.isInteger(n) && n > 0 && String(n) === process.argv.slice(2).find(a => parseInt(a, 10) === n));
  if (argvPort) return argvPort;
  if (process.env.CDP_PORT) return parseInt(process.env.CDP_PORT, 10);
  return null;
}
const DEFAULT_CONFIG = {
  cdpPort: resolveCdpPort(),
  lanhuBaseUrl: 'https://lanhuapp.com',
  timeouts: {
    portCheck: 2000,
    waitForPort: 15000,
    pageLoad: 30000,
    contentWait: 5000,
    moduleExpand: 1500
  },
  retry: {
    maxRetries: 2,
    retryDelay: 1000
  }
};

// ==================== 日志系统 ====================
class Logger {
  constructor(scriptName) {
    this.scriptName = scriptName;
    this.logDir = path.join(__dirname, 'logs');
    this.logFile = path.join(this.logDir, `${scriptName}.log`);
    this._ensureLogDir();
  }

  _ensureLogDir() {
    if (!fs.existsSync(this.logDir)) {
      fs.mkdirSync(this.logDir, { recursive: true });
    }
  }

  _log(level, message, data = null) {
    const timestamp = new Date().toISOString();
    const dataStr = data ? ' ' + JSON.stringify(data) : '';
    const logEntry = `[${timestamp}] [${level}] [${this.scriptName}] ${message}${dataStr}`;
    
    console.log(logEntry);
    
    try {
      fs.appendFileSync(this.logFile, logEntry + '\n');
    } catch (err) {
      // 日志写入失败不影响主流程
    }
  }

  info(message, data) { this._log('INFO', message, data); }
  warn(message, data) { this._log('WARN', message, data); }
  error(message, data) { this._log('ERROR', message, data); }
  debug(message, data) { this._log('DEBUG', message, data); }
}

// ==================== 端口和浏览器管理 ====================

/**
 * 检查端口是否可连接
 * @param {number} port - 端口号
 * @returns {Promise<boolean>}
 */
function isPortOpen(port = DEFAULT_CONFIG.cdpPort) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(DEFAULT_CONFIG.timeouts.portCheck);
    
    const cleanup = () => {
      socket.removeAllListeners();
      socket.destroy();
    };
    
    socket.once('connect', () => { cleanup(); resolve(true); });
    socket.once('timeout', () => { cleanup(); resolve(false); });
    socket.once('error', () => { cleanup(); resolve(false); });
    
    socket.connect(port, '127.0.0.1');
  });
}

/**
 * 检查实例端口与租借前置（不自启浏览器，池化后由 browser_pool 管实例）
 * @param {Logger} logger - 日志实例
 * @returns {Promise<boolean>}
 */
async function startBrowser(logger) {
  const log = logger || new Logger('browser_utils');
  
  if (await isPortOpen()) {
    log.info('实例端口在监听');
    return true;
  }
  
  throw new Error(
    `CDP 端口 ${DEFAULT_CONFIG.cdpPort} 未监听：本模块不自启浏览器。` +
    `请走池化入口：bash jt_exec/pool_run.sh lanhu_exec/<脚本>.js [脚本参数]（自动 acquire 传端口），` +
    `或 node browser_pool.js acquire "蓝湖采集" 取端口后设 CDP_PORT 再跑。`
  );
}

/**
 * 连接到浏览器（CDP模式）
 * @param {Logger} logger - 日志实例
 * @returns {Promise<Browser>}
 */
async function connectBrowser(logger) {
  const log = logger || new Logger('browser_utils');
  if (!DEFAULT_CONFIG.cdpPort) {
    throw new Error('未指定 CDP 端口：经 pool_run.sh 运行（自动传入）或设 CDP_PORT 环境变量');
  }
  await startBrowser(log);
  
  log.info(`连接到CDP端口 ${DEFAULT_CONFIG.cdpPort}...`);
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${DEFAULT_CONFIG.cdpPort}`);
  log.info('CDP连接成功');
  
  return browser;
}

/**
 * 查找蓝湖页面
 * @param {Browser} browser - 浏览器实例
 * @returns {Promise<Page[]>}
 */
async function getLanhuPages(browser) {
  const pages = [];
  for (const ctx of browser.contexts()) {
    for (const page of ctx.pages()) {
      if (page.url().includes('lanhuapp.com')) {
        pages.push(page);
      }
    }
  }
  return pages;
}

/**
 * 获取或创建蓝湖页面
 * @param {Browser} browser - 浏览器实例
 * @param {Logger} logger - 日志实例
 * @returns {Promise<Page>}
 */
async function getOrCreateLanhuPage(browser, logger) {
  const log = logger || new Logger('browser_utils');
  
  const lanhuPages = await getLanhuPages(browser);
  if (lanhuPages.length > 0) {
    log.info(`找到 ${lanhuPages.length} 个蓝湖页面`);
    return lanhuPages[0];
  }
  
  log.info('未找到蓝湖页面，创建新页面...');
  const context = browser.contexts()[0] || await browser.newContext();
  const page = await context.newPage();
  // 地址四层解析：--url 参数 → LANHU_URL env → 本机 lanhu_config.json（config_loader）
  const { resolveLanhuUrl } = require('./config_loader');
  await page.goto(resolveLanhuUrl(process.argv), { 
    waitUntil: 'domcontentloaded',
    timeout: DEFAULT_CONFIG.timeouts.pageLoad 
  });
  
  return page;
}

/**
 * 进入原型视图（2026-11-18 适配：访客邀请态被"用户状态变化"降级到项目总览页时，
 * 需点击 rp 文件进入原型树；"请重新登录"横幅不阻断——R11：唯一就绪判据=内容可见）
 * @param {Page} page - 蓝湖页面
 * @param {Logger} logger - 日志实例
 * @param {string} rpName - rp 文件名（模糊包含匹配，默认"财务需求2026"）
 * @returns {Promise<boolean>} 菜单树是否可见
 */
async function enterPrototype(page, logger, rpName = '财务需求2026') {
  const log = logger || new Logger('browser_utils');
  for (let i = 0; i < 12; i++) {
    const tree = await page.evaluate(() => document.querySelectorAll('.tree-item-wrapper').length).catch(() => 0);
    if (tree > 0) {
      // 2026-12-21 fix: existing tree does not mean the requested rp file is active. Click exact rp filename to switch/confirm.
      let clicked = false;
      try {
        const rpLoc = page.getByText(rpName, { exact: true }).first();
        if (await rpLoc.count() && await rpLoc.isVisible()) {
          await rpLoc.click({ timeout: 5000 });
          await page.waitForTimeout(3000);
          clicked = true;
          log.info(`当前已有原型树；已点击 rp 文件「${rpName}」切换/确认`);
        } else {
          log.warn(`已有原型树但未见可点击 rp 文件「${rpName}」，无法确认当前文件`);
        }
      } catch (e) { log.warn(`已有树时切换 rp 文件失败: ${e.message}`); }
      const treeNow = await page.evaluate(() => document.querySelectorAll('.tree-item-wrapper').length).catch(() => 0);
      if (!treeNow) { log.warn('点击 rp 文件后暂无树，继续等待'); }
      else { log.info(`原型树已就绪（${treeNow} 节点，rp=${rpName}，clicked=${clicked}）`); return true; }
    }
    if (i === 3) { // 等了 ~3 轮仍无树，尝试点击 rp 文件（项目总览页形态）
      try {
        const clicked = await page.evaluate((name) => {
          const els = Array.from(document.querySelectorAll('*'));
          const el = els.find(e => e.children.length === 0 && (e.textContent || '').includes(name));
          if (el) { el.click(); return (el.textContent || '').trim().slice(0, 40); }
          return null;
        }, rpName);
        if (clicked) log.info(`已点击 rp 文件「${clicked}」，等待原型树…`);
        else log.warn(`未见 rp 文件「${rpName}」（可能已在原型页或列表未渲染）`);
      } catch (e) { log.warn('点击 rp 文件异常(继续等待): ' + e.message); }
    }
    await page.waitForTimeout(2500);
  }
  log.error('enterPrototype 超时：菜单树未出现');
  return false;
}

// ==================== 菜单导航（采集器与对账器共用——G64：验证方必须与被测同构） ====================

/**
 * 精确点击左侧树菜单（真鼠标事件链才能触发蓝湖 SPA 导航；朴素 evaluate click 不导航）
 * @param {Page} page - 蓝湖页面
 * @param {string} menuName - 树内真实菜单名（一字不差；问号形态由树侧自然匹配）
 * @param {Logger} logger
 */
async function robustClickMenu(page, menuName, logger) {
  const log = logger || new Logger('browser_utils');
  await page.evaluate(() => {
    const s = document.querySelector('.prototype-sidebar');
    if (s) {
      s.style.setProperty('overflow-y', 'auto', 'important');
      s.style.setProperty('overflow', 'auto', 'important');
    }
  });
  const item = await page.evaluateHandle((nm) => {
    const els = [...document.querySelectorAll('.tree-item-wrapper,.tree-name,[class*="tree-item"]')];
    // G80：三级归一匹配（R2 全/半角问号 + 去空格——v45 表"保证金） 1.27"vs 活树"保证金）1.27"空格差异实证）
    const norm = (s) => (s || '').replace(/？/g, '?').replace(/\s+/g, '').trim();
    return els.find(x => norm(x.textContent) === norm(nm))
        || els.find(x => norm(x.textContent).includes(norm(nm)))
        || els.find(x => (x.textContent || '').trim().includes(nm)) || null;
  }, menuName);
  const el = item.asElement ? item.asElement() : null;
  if (!el) { log.error('菜单未找到: ' + menuName); throw new Error('MENU_NOT_FOUND'); }
  for (let k = 0; k < 80; k++) {
    const box = await el.boundingBox().catch(() => null);
    if (box && box.y >= 60 && box.y <= 680 && box.height > 0) break;
    await page.evaluate((nm) => {
      const s = document.querySelector('.prototype-sidebar');
      if (!s) return;
      const els = [...document.querySelectorAll('.tree-item-wrapper,.tree-name,[class*="tree-item"]')];
      const e = els.find(x => (x.textContent || '').trim() === nm)
             || els.find(x => (x.textContent || '').trim().includes(nm));
      if (!e) return;
      const r = e.getBoundingClientRect();
      s.scrollTop += (r.top + r.height / 2) - 400;
    }, menuName);
    await page.waitForTimeout(100);
  }
  await el.click({ timeout: 9000 }).catch(e => { throw new Error('CLICK_FAIL: ' + e.message); });
  log.info('已点击菜单: ' + menuName);
  await page.waitForTimeout(1800);
}

// ==================== 重试机制 ====================


/**
 * 带重试的函数执行
 * @param {Function} fn - 要执行的函数
 * @param {Object} options - 配置选项
 * @returns {Promise<any>}
 */
async function withRetry(fn, options = {}) {
  const { 
    maxRetries = DEFAULT_CONFIG.retry.maxRetries, 
    retryDelay = DEFAULT_CONFIG.retry.retryDelay, 
    onRetry,
    logger 
  } = options;
  const log = logger || new Logger('browser_utils');
  
  for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (attempt <= maxRetries) {
        log.warn(`尝试 ${attempt}/${maxRetries + 1} 失败: ${error.message}，${retryDelay}ms后重试...`);
        if (onRetry) await onRetry(error, attempt);
        await new Promise(r => setTimeout(r, retryDelay));
      } else {
        log.error(`所有 ${maxRetries + 1} 次尝试均失败`);
        throw error;
      }
    }
  }
}

// ==================== 智能等待 ====================

/**
 * 等待元素可见
 * @param {Page} page - 页面实例
 * @param {string} selector - 选择器
 * @param {number} timeout - 超时时间
 * @returns {Promise<boolean>}
 */
async function waitForElement(page, selector, timeout = DEFAULT_CONFIG.timeouts.contentWait) {
  try {
    await page.waitForSelector(selector, { timeout, state: 'visible' });
    return true;
  } catch {
    return false;
  }
}

/**
 * 等待页面内容稳定（不再变化）
 * @param {Page} page - 页面实例
 * @param {Object} options - 配置选项
 * @returns {Promise<boolean>}
 */
async function waitForStableContent(page, options = {}) {
  const { 
    interval = 500, 
    maxWait = 10000, 
    stableCount = 3,
    selector = 'body'
  } = options;
  
  let lastContent = '';
  let stable = 0;
  const start = Date.now();
  
  while (Date.now() - start < maxWait) {
    const content = await page.textContent(selector).catch(() => '');
    if (content === lastContent) {
      stable++;
      if (stable >= stableCount) return true;
    } else {
      stable = 0;
    }
    lastContent = content;
    await page.waitForTimeout(interval);
  }
  
  return false;
}

/**
 * 等待iframe加载
 * @param {Page} page - 页面实例
 * @param {string} frameSelector - iframe选择器
 * @param {number} timeout - 超时时间
 * @returns {Promise<Frame|null>}
 */
async function waitForFrame(page, frameSelector = 'iframe', timeout = DEFAULT_CONFIG.timeouts.contentWait) {
  try {
    const frameElement = await page.waitForSelector(frameSelector, { timeout });
    const frame = await frameElement.contentFrame();
    return frame;
  } catch {
    return null;
  }
}

// ==================== 蓝湖专用工具 ====================

/**
 * 查找包含需求内容的frame
 * @param {Page} page - 页面实例
 * @param {Logger} logger - 日志实例
 * @returns {Promise<Frame|null>}
 */
async function findContentFrame(page, logger) {
  const log = logger || new Logger('browser_utils');
  const contentKeywords = ['一、业务背景价值', '业务背景', '需求背景', '功能说明', '一、', '优化点', '迭代版本', '新增查询条件'];
  
  // 方法1：优先通过URL查找axure-file.lanhuapp.com的frame
  const frames = page.frames();
  log.info(`页面中有 ${frames.length} 个frame`);
  
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    const frameUrl = frame.url();
    
    // 优先检查axure-file.lanhuapp.com的frame
    if (frameUrl && frameUrl.includes('axure-file.lanhuapp.com')) {
      log.info(`找到axure-file.lanhuapp.com的frame (Frame ${i})`);
      return frame;
    }
  }
  
  // 方法2：通过frame URL查找（排除主页面和空白页）
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    const frameUrl = frame.url();
    
    if (!frameUrl || frameUrl === 'about:blank' || frameUrl.includes('lanhuapp.com/web/')) {
      continue;
    }
    
    try {
      // 检查更多内容（前2000个字符），因为需求内容可能不在最前面
      const text = await frame.evaluate(() => {
        return document.body?.innerText?.substring(0, 2000) || '';
      });
      
      if (contentKeywords.some(kw => text.includes(kw))) {
        log.info(`找到包含需求内容的frame (Frame ${i})`);
        return frame;
      }
    } catch {
      // 跨域错误，忽略
    }
  }
  
  // 方法3：通过iframe元素查找
  log.info('通过frame URL未找到，尝试查找iframe元素...');
  
  const iframeElements = await page.$$('iframe');
  log.info(`找到 ${iframeElements.length} 个iframe元素`);
  
  for (const iframe of iframeElements) {
    const frame = await iframe.contentFrame();
    if (!frame) continue;
    
    try {
      // 检查更多内容（前2000个字符）
      const text = await frame.evaluate(() => {
        return document.body?.innerText?.substring(0, 2000) || '';
      });
      
      if (contentKeywords.some(kw => text.includes(kw))) {
        log.info('通过iframe元素找到内容frame');
        return frame;
      }
    } catch {
      // 忽略错误
    }
  }
  
  return null;
}

/**
 * 检测表格数据并格式化为Markdown表格
 * @param {Array} rows - 表格行数据
 * @returns {string} Markdown表格字符串
 */
function formatTableAsMarkdown(rows) {
  if (rows.length < 2) return rows.join('\n');
  
  // 检查是否是表格数据（所有行的列数相同）
  const firstRowCols = rows[0].split('\t').length;
  const isTable = rows.every(row => {
    const cols = row.split('\t');
    return cols.length === firstRowCols && cols.length > 1;
  });
  
  if (!isTable) return rows.join('\n');
  
  // 格式化为Markdown表格
  let markdown = '';
  
  // 表头
  markdown += '| ' + rows[0].split('\t').join(' | ') + ' |\n';
  markdown += '| ' + rows[0].split('\t').map(() => '---').join(' | ') + ' |\n';
  
  // 数据行
  for (let i = 1; i < rows.length; i++) {
    markdown += '| ' + rows[i].split('\t').join(' | ') + ' |\n';
  }
  
  return markdown;
}

/**
 * 统一的内容提取函数
 * 结合单个提取和批量提取的优点：
 * - 使用 [id$="_text"] 选择器（更精确）
 * - 按位置排序（保留视觉顺序）
 * - 完整的UI元素过滤规则
 * - 清理连续空行
 * - 智能检测表格数据并格式化为Markdown表格
 *
 * @param {Frame} frame - 内容frame
 * @returns {Promise<string>}
 */

/**
 * 滚动到页面底部，确保所有内容加载完成
 * @param {Frame} frame - 内容frame
 * @param {Logger} logger - 日志实例
 * @returns {Promise<void>}
 */
async function scrollToBottom(frame, logger) {
  const log = logger || new Logger('browser_utils');
  log.info('开始滚动到页面底部（循环至稳定）...');

  try {
    // 2026-11-18 修（G64）：11.30 原型懒加载加深，旧版"一遍滚+单次增长续滚"只见到部分高度
    // （实测存储账单：旧法 3703px/4453字符 vs 真相 12365px/10222字符）。
    // 新法：整轮全容器滚动，高度仍在长就再来一整轮，至多 8 轮；稳定后全容器回顶。
    const heights = await frame.evaluate(async () => {
      const growthLog = [];
      const findAll = () => Array.from(document.querySelectorAll('*')).filter(el => {
        const s = getComputedStyle(el);
        return (s.overflowY === 'scroll' || s.overflowY === 'auto') && el.scrollHeight > el.clientHeight;
      });
      const onePass = async (step, wait) => {
        let els = findAll();
        if (!els.length) els = [document.documentElement];
        for (const el of els) {
          for (let y = 0; y <= el.scrollHeight; y += step) {
            el.scrollTop = y;
            await new Promise(r => setTimeout(r, wait));
          }
        }
      };
      let prev = document.documentElement.scrollHeight;
      growthLog.push(prev);
      for (let round = 0; round < 8; round++) {
        await onePass(250, 120);
        await new Promise(r => setTimeout(r, 900));
        const cur = document.documentElement.scrollHeight;
        growthLog.push(cur);
        if (cur <= prev) break;   // 高度稳定，收工
        prev = cur;
      }
      // G73：横向扫掠——axure 右半内容懒渲染（对客报价 kg 弹窗实证：新鲜页 DOM 右界 1823，
      // 横向滚过一次后 4980 宽内容才物化），纵向滚稳定后必须左右扫到 scrollWidth 稳定
      for (let hr = 0; hr < 6; hr++) {
        const hcands = [document.documentElement, document.body, ...document.querySelectorAll('*')]
          .filter(el => el && el.scrollWidth > el.clientWidth + 4 && el.clientWidth > 300);
        const hcont = hcands.sort((a, b) => (b.scrollWidth - b.clientWidth) - (a.scrollWidth - a.clientWidth))[0];
        if (!hcont) break;
        const prevW = document.documentElement.scrollWidth;
        const hmax = hcont.scrollWidth - hcont.clientWidth;
        for (let x = 0; x <= hmax; x += 250) { hcont.scrollLeft = x; if (hcont === document.documentElement || hcont === document.body) window.scrollTo(x, window.scrollY); await new Promise(r => setTimeout(r, 90)); }
        hcont.scrollLeft = 0; if (hcont === document.documentElement || hcont === document.body) window.scrollTo(0, window.scrollY);
        await new Promise(r => setTimeout(r, 600));
        if (document.documentElement.scrollWidth <= prevW) break;
      }
      // 稳定后全容器回顶（提取用 viewport 坐标，回顶=坐标最小且负值最少）
      const els = findAll();
      (els.length ? els : [document.documentElement]).forEach(el => { el.scrollTop = 0; el.scrollLeft = 0; });
      window.scrollTo(0, 0);
      await new Promise(r => setTimeout(r, 600));
      return growthLog;
    });
    log.info('滚动完成（高度增长曲线: ' + heights.join('→') + '）');
    return true;
  } catch (err) {
    log.warn('滚动警告(继续提取): ' + err.message);
    return false;
  }
}

async function extractLanhuContent(frame) {
  return frame.evaluate(async () => {
    const textElements = [];
    const allElements = document.querySelectorAll('[id$="_text"]');

    allElements.forEach(el => {
      const text = el.innerText?.trim();
      if (text && text.length > 0) {
        const rect = el.getBoundingClientRect();
        // 过滤零尺寸元素
        if (rect.width > 0 && rect.height > 0) {
          textElements.push({
            text,
            top: Math.round(rect.top),
            left: Math.round(rect.left),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            _el: el // G86：元素引用（几何入格/遮挡识别用；返回前只取纯字段，不序列化）
          });
        }
      }
    });

    // 按位置排序（从上到下，从左到右）
    textElements.sort((a, b) => {
      const topDiff = a.top - b.top;
      if (Math.abs(topDiff) > 10) return topDiff;
      return a.left - b.left;
    });

    // ══════════════════ G86 几何预扫描（2026-11-24 税务信息维护复盘）══════════════════
    // 旧法只按文字坐标±阈值猜版面，四道闸门全绿却留下四类错：
    //  ① 行距 20px 的联系人表（31 行）两行挤进一行（行距 < 行阈值 25）；
    //  ② 迭代表（版本↔条目两列网格）散成文字，读起来"第4条属于 07.02"，实为 11.？（版本归属错位）；
    //  ③ 流程图（节点矩形+连接线）被当成表格，菱形/分支/箭头全丢；
    //  ④ 叠放格与控件值：列表"操作"列（冻结覆盖列）叠在"纳税人资质"列上——旧法把两个表头挤进一格、
    //     行操作按钮（值在 input 上，不是文字件）整列丢失。
    // 新法：先按几何识别"表格 / 图示"，其内文字按"中心点落在哪个格子"入表（叠放格取最上层）；
    //       图内文字按阅读序逐条成行（结构以截图为准）；其余文字照旧走原流程（无几何件的页面零行为变化）。
    const geo = { tables: [], diagrams: [] };
    const inputItems = [];
    try {
      /* ---------- 1) 候选矩形：连接线 / 箭头头 / 单元格(节点) ---------- */
      const shown = (el) => { try { if (el.checkVisibility) return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true, opacityProperty: true, visibilityProperty: true }); } catch (e) {} return true; };
      const cand = [];
      const ML = document.querySelectorAll('img,svg');
      for (let i = 0; i < ML.length; i++) {
        const el = ML[i], r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0 || !shown(el)) continue;
        const mn = Math.min(r.width, r.height), mx = Math.max(r.width, r.height);
        if (mn <= 14 && mx >= 24 && mx <= 1400) cand.push({ el, x: r.left, y: r.top, w: r.width, h: r.height, kind: 'line' });
        else if (r.width >= 16 && r.width <= 32 && r.height >= 16 && r.height <= 32) cand.push({ el, x: r.left, y: r.top, w: r.width, h: r.height, kind: 'dot' });
        else if (r.width >= 30 && r.width <= 900 && r.height >= 14 && r.height <= 140) cand.push({ el, x: r.left, y: r.top, w: r.width, h: r.height, kind: 'cell' });
      }
      {
        // 带边框的形状件：axure 流程图节点/部分表格的外框是 div 描边而非图片；表单类控件框不算
        const DL = document.querySelectorAll('[id$="_div"]');
        for (let i = 0; i < DL.length; i++) {
          const el = DL[i], r = el.getBoundingClientRect();
          if (r.width < 30 || r.width > 900 || r.height < 14 || r.height > 140 || !shown(el)) continue;
          const cs = getComputedStyle(el);
          if (!(parseFloat(cs.borderTopWidth) > 0 && parseFloat(cs.borderLeftWidth) > 0 && cs.borderTopStyle !== 'none')) continue;
          const rc = el.closest('.ax_default');
          if (rc && /text_field|droplist|text_area|html_button|list_box|checkbox|radio_button/.test(rc.className)) continue;
          cand.push({ el, x: r.left, y: r.top, w: r.width, h: r.height, kind: 'cell' });
        }
      }
      // order=文档序（叠放时后者画在上层）
      cand.sort((a, b) => a.el === b.el ? 0 : ((a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1));
      cand.forEach((c, i) => { c.order = i; });

      /* ---------- 2) 邻接聚类：贴合即同件（格↔格 1.5px 防相邻两表误并；线/箭头↔节点 14px 容箭头缝隙） ---------- */
      const nC = cand.length, par = cand.map((_, i) => i);
      const find = (i) => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
      for (let i = 0; i < nC; i++) {
        for (let j = i + 1; j < nC; j++) {
          const a = cand[i], b = cand[j];
          const t = (a.kind !== 'cell' || b.kind !== 'cell') ? 14 : 1.5;
          if (a.x - t < b.x + b.w && b.x - t < a.x + a.w && a.y - t < b.y + b.h && b.y - t < a.y + a.h) { const ri = find(i), rj = find(j); if (ri !== rj) par[ri] = rj; }
        }
      }

      /* ---------- 3) G87 表单控件值（按钮/下拉选中项/占位/默认值）——"操作"列的按钮是 input，值不在文字件里 ---------- */
      {
        const FL = document.querySelectorAll('input,select,textarea,button');
        for (const el of FL) {
          const r = el.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) continue;
          const ty = (el.type || '').toLowerCase();
          if (el.tagName === 'INPUT' && (ty === 'checkbox' || ty === 'radio' || ty === 'hidden')) continue;
          let t = '';
          if (el.tagName === 'SELECT') t = el.selectedIndex >= 0 ? el.options[el.selectedIndex].text : '';
          else t = el.value || el.placeholder || '';
          t = (t || '').replace(/[\r\n]+/g, ' ').trim();
          if (!t) continue;
          inputItems.push({ text: t, top: Math.round(r.top), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height), _el: el });
        }
        // 同一行相邻的表单控件视为一个"控件组"（如操作列的 详情/编辑/复制/修改记录）——归格时按整组算
        inputItems.sort((a, b) => a.top - b.top || a.left - b.left);
        let grp = null;
        for (const t of inputItems) {
          const r = t.left + t.width;
          if (grp && Math.abs(t.top - grp.top) <= 6 && t.left - grp.r <= 12) grp.r = Math.max(grp.r, r);
          else grp = { top: t.top, l: t.left, r };
          t._g = grp;
        }
      }

      /* ---------- 4) 组件分型 + 文字入格 ---------- */
      const clusterVals = (vals, tol) => { const s = [...vals].sort((a, b) => a - b), out = []; for (const v of s) { if (!out.length || v - out[out.length - 1] > tol) out.push(v); } return out; };
      const nearestIdx = (arr, v) => { let bi = 0, bd = Infinity; for (let i = 0; i < arr.length; i++) { const d = Math.abs(arr[i] - v); if (d < bd) { bd = d; bi = i; } } return bi; };
      const comps = new Map();
      for (let i = 0; i < nC; i++) { const r = find(i); if (!comps.has(r)) comps.set(r, []); comps.get(r).push(cand[i]); }
      for (const rects of comps.values()) {
        const cells = rects.filter(r => r.kind === 'cell');
        if (cells.length < 2) continue;
        const rowTop = clusterVals(cells.map(c => c.y), 4);
        const rowsArr = rowTop.map(() => []);
        cells.forEach(c => rowsArr[nearestIdx(rowTop, c.y)].push(c));
        let tiled = 0; // 行内格子首尾相接（无缝隙）= 铺砖行
        for (const rs of rowsArr) {
          rs.sort((a, b) => a.x - b.x);
          let ok = rs.length >= 2;
          for (let k = 1; k < rs.length; k++) if (rs[k].x > rs[k - 1].x + rs[k - 1].w + 4) { ok = false; break; }
          if (ok) tiled++;
        }
        const bb = { x: Math.min(...rects.map(c => c.x)), y: Math.min(...rects.map(c => c.y)), r: Math.max(...rects.map(c => c.x + c.w)), b: Math.max(...rects.map(c => c.y + c.h)) };
        if (tiled >= 2 && rowTop.length >= 2) {
          // —— 表格：行列边界取自格子矩形，文字按中心点入格 ——
          const colLeft = clusterVals(cells.map(c => c.x), 4);
          const tb = { top: bb.y, bottom: bb.b, left: bb.x, right: bb.r, grid: rowTop.map(() => colLeft.map(() => [])), rowTop, colLeft, items: [] };
          // G87 隐形格：同一滚动容器内、被文档序更靠后的同行格子盖住 ≥90% 的格子=页面上看不见（产品改版留下的旧件——
          // 仓内作业价格列表的"操作"列整列压在"特殊属性/客户"两列下面，整表截图上根本没有它）。
          // 冻结在滚动容器"外"的覆盖列不算盖（税务信息维护：冻结的"操作"列盖住可横向滚动出来的"纳税人资质"列，滚动即露出）。
          const hostOf = (c) => c.el.closest('.panel_state') || null;
          const hidden = new Set();
          for (const c of cells) {
            const segs = [];
            for (const o of cells) {
              if (o === c || o.order <= c.order || Math.abs(o.y - c.y) > 6 || Math.abs(o.h - c.h) > 6) continue;
              if (hostOf(c) !== hostOf(o)) continue;
              const a = Math.max(o.x, c.x), b = Math.min(o.x + o.w, c.x + c.w);
              if (b > a) segs.push([a, b]);
            }
            segs.sort((p, q) => p[0] - q[0]);
            let cov = 0, cur = null;
            for (const s of segs) { if (cur && s[0] <= cur[1]) cur[1] = Math.max(cur[1], s[1]); else { cur = [s[0], s[1]]; cov += s[1] - s[0]; } }
            if (cov >= c.w * 0.9) hidden.add(c);
          }
          tb.hidden = hidden;
          // G94（2026-11-24 全量重采·报价时效查询实证）：罩在表格上方的"巨型文本框"不得按中心点入格。
          // 页面上一段 10 行的正文是一个高 539px、宽 1136px 的文本框（y=491~1030），把下方 y=709~829 的小表整个罩住；
          // 它的中心点(y≈760)恰好落在某一格里，旧判据"中心点在格内即入格"把两大段正文塞进了那一格
          //（文档里"优化点一…优化点二…"成了表格单元格的内容；旧法不按几何入格，无此问题——几何法引入的退化）。
          // 判据（两条都须满足才入格）：①文字件高度 ≤ 格高的 3 倍（格内多行内容最多两三行；本例 18 倍）；
          //                             ②文字件矩形的上下沿不出表格包围盒 ±一个格高（本例上沿高出 218px、下沿低出 200px）。
          const fitsCell = (t, h) => t.height <= h.h * 3 + 2
            && t.top >= bb.y - h.h - 2 && t.top + t.height <= bb.b + h.h + 2;
          const put = (t) => {
            const cx = t.left + t.width / 2, cy = t.top + t.height / 2;
            if (cx < bb.x - 1 || cx > bb.r + 1 || cy < bb.y - 1 || cy > bb.b + 1) return false;
            const hit = cells.filter(c => cx >= c.x - 1 && cx <= c.x + c.w + 1 && cy >= c.y - 1 && cy <= c.y + c.h + 1);
            if (!hit.length) return false;
            let c0 = null;
            if (t._g) {
              // 表单控件：归给"能把整组包得最全"的格子。叠放列在文档里的先后因页而异（税务的"操作"列在后、仓内作业价格的在前），不能按先后取
              let best = -Infinity;
              for (const h of hit) {
                const cov = (Math.min(h.x + h.w, t._g.r) - Math.max(h.x, t._g.l)) / Math.max(1, t._g.r - t._g.l);
                const sc = cov + h.order * 1e-7;
                if (sc > best) { best = sc; c0 = h; }
              }
            } else {
              // 与格同宽的文本框按"左右沿贴合度"归格（叠放列各归各列）；其余窄件归文档序最靠后的格
              let bestFit = Infinity;
              for (const h of hit) {
                if (t.width < h.w * 0.6) continue;
                const fit = Math.abs(h.x - t.left) + Math.abs(h.x + h.w - (t.left + t.width));
                if (fit < bestFit) { bestFit = fit; c0 = h; }
              }
              if (!c0) { c0 = hit[0]; for (const h of hit) if (h.order > c0.order) c0 = h; }
            }
            // G94：文字件须"装得进"它命中的格子（罩在表上的巨型文本框不算表内容，留给正文路径）
            if (c0 && !t._g && !fitsCell(t, c0)) return false;
            t._cell = c0;
            tb.grid[nearestIdx(rowTop, c0.y)][nearestIdx(colLeft, c0.x)].push(t);
            return true;
          };
          for (const t of textElements) { if (t._consumed) continue; if (put(t)) { t._consumed = true; tb.items.push(t); } }
          for (const t of inputItems) { if (t._consumed) continue; if (put(t)) { t._consumed = true; tb.items.push(t); } }
          geo.tables.push(tb);
          continue;
        }
        if (rects.filter(r => r.kind === 'line').length >= 2) {
          // —— 图示（流程图等）：节点+连接线；文字只保阅读序，结构由截图承担 ——
          const dg = { top: bb.y - 10, bottom: bb.b + 10, left: bb.x - 10, right: bb.r + 10, items: [],
            // G91：拓扑重建用的几何明细（纯字段）——节点框 / 线段 / 箭头小图；图片件带 src
            //（采集器据此取 SVG 源码：Axure 原生连接器导出的箭头小图里带整条连线路径）
            geo: {
              cells: rects.filter(r => r.kind === 'cell').map(c => ({ x: c.x, y: c.y, w: c.w, h: c.h, tag: c.el.tagName, radius: c.el.tagName === 'DIV' ? getComputedStyle(c.el).borderTopLeftRadius : '', src: c.el.currentSrc || c.el.src || '' })),
              lines: rects.filter(r => r.kind === 'line').map(c => ({ x: c.x, y: c.y, w: c.w, h: c.h })),
              dots: rects.filter(r => r.kind === 'dot').map(c => ({ x: c.x, y: c.y, w: c.w, h: c.h, src: c.el.currentSrc || c.el.src || '' }))
            } };
          // 文字按"矩形相交"划入（分支标签常压在包围盒外沿，如流程图顶部的"查询日期存在…"）；章节标题类文字不划入
          for (const t of textElements) {
            if (t._consumed) continue;
            if (/^[一二三四五六七八九十]+[、）、]|^优化点[一二三四五六七八九十]+[：:]/.test(t.text.trim())) continue;
            if (t.left < dg.right && t.left + t.width > dg.left && t.top < dg.bottom && t.top + t.height > dg.top) { t._consumed = true; dg.items.push(t); }
          }
          // 包围盒把划入的文字标签一并框住（标签可高出线条区 30px+）——截图范围以此为准，固定留白会切掉标签首行
          for (const it of dg.items) {
            dg.top = Math.min(dg.top, it.top - 4); dg.bottom = Math.max(dg.bottom, it.top + it.height + 4);
            dg.left = Math.min(dg.left, it.left - 4); dg.right = Math.max(dg.right, it.left + it.width + 4);
          }
          geo.diagrams.push(dg);
        }
      }
      geo.tables.sort((a, b) => a.top - b.top); // 组件按发现序（并查集根）排列，这里回到画布序
      geo.diagrams.sort((a, b) => a.top - b.top);

      /* ---------- 6) 成表 / 成图 ---------- */
      const escCell = (s) => s.replace(/\|/g, '&#124;');
      const cellText = (cell) => {
        const s = cell.filter(t => !t._hidden).slice().sort((a, b) => a.top - b.top || a.left - b.left);
        const grp = []; let cur = null, cy = 0;
        for (const t of s) { const y = t.top + t.height / 2; if (cur && Math.abs(y - cy) <= 8) cur.push(t); else { cur = [t]; cy = y; grp.push(cur); } }
        // 控件内的显式换行保留为 <br>（不能留裸换行——会把 MD 表格行拆断，G66c）；同格多件按上下行、再按左右
        const one = (t) => String(t.text).split(/\n+/).map(s => s.trim()).filter(Boolean).map(escCell).join('<br>');
        return grp.map(g => g.sort((a, b) => a.left - b.left).map(one).join(' ')).join('<br>');
      };
      // 隐形格里的文字/控件值：页面上看不见 → 不进表、不进正文、不进忠实闸源（登记进 hidden 备查，对账器同步豁免）
      for (const tb of geo.tables) for (const t of tb.items) if (t._cell && tb.hidden.has(t._cell)) t._hidden = true;
      for (let i = geo.tables.length - 1; i >= 0; i--) {
        const tb = geo.tables[i];
        const rowsTxt = tb.grid.map(r => r.map(cellText));
        const keepCol = rowsTxt[0].map((_, c) => rowsTxt.some(r => r[c]));      // 去全空列（勾选框列/隐形列）
        const rows2 = rowsTxt.map(r => r.filter((_, c) => keepCol[c])).filter(r => r.some(Boolean)); // 去全空行
        if (rows2.length < 2) { // 不足"表头+1 行数据"不成表：文字归还旧法
          tb.items.forEach(t => { delete t._consumed; delete t._hidden; delete t._cell; });
          geo.tables.splice(i, 1);
          continue;
        }
        tb.mdLines = ['| ' + rows2[0].join(' | ') + ' |', '| ' + rows2[0].map(() => '---').join(' | ') + ' |'].concat(rows2.slice(1).map(r => '| ' + r.join(' | ') + ' |'));
        tb.headerCells = rows2[0].filter(Boolean);
        tb.firstDataRowCells = rows2[1] ? rows2[1].filter(Boolean) : [];
        tb.dataRows = rows2.length - 1;
      }
      for (const dg of geo.diagrams) {
        dg.lines = dg.items.slice().sort((a, b) => a.top - b.top || a.left - b.left).map(t => t.text.replace(/[\r\n]+/g, ' '));
      }
    } catch (e) {
      // 几何预扫描异常=退化旧行为（文字全部归还），不影响主流程
      textElements.forEach(t => { delete t._consumed; delete t._hidden; delete t._cell; });
      geo.tables.length = 0; geo.diagrams.length = 0;
    }

    // 完整的UI元素过滤正则
    const uiFilterRegex = /^(img|arrow|folder|search|button|input|icon|确定|取消|关闭|保存|提交|返回|上一步|下一步|ESC|即可退出演示模式|额，好像没有权限|知道啦|移出团队通知|你已被|移出当前团队，你可创建新的团队|创建团队|🎉|知道了|正在加载|Created with Sketch\.|sheji2|wenzi2|暂无搜索结果|more_vert|chevron_right|上传产品文档|团队共享|上传文件|支持 Word|Axure 文档上传|下载蓝湖客户端|添加文档链接|支持添加任意网页链接|在区域内点击|财务需求\d+\.rp)$/i;

    // 第1步：按行分组（Y坐标阈值25px，蓝湖表格行间距约31px）
    const ROW_THRESHOLD = 25;
    const COL_THRESHOLD = 80;
    const MIN_TABLE_ROWS = 3; // 至少3行才算表格（1表头+2数据）
    const MIN_TABLE_COLS = 2; // G66（11-18）：3→2——迭代版本/迭代内容等 2列小表（3行×2列）被拦致退化为纯文本（货量考核实证）；列对齐由 colPositions 聚类兜底

    const rows = [];
    let currentRow = [];
    let currentRowTop = -1;

    textElements.forEach(el => {
      if (el._consumed) return; // G86：已入表格/图示的文字不再参与行分组
      if (uiFilterRegex.test(el.text)) return;

      if (currentRowTop === -1 || Math.abs(el.top - currentRowTop) > ROW_THRESHOLD) {
        if (currentRow.length > 0) {
          rows.push({ top: currentRowTop, cells: currentRow });
        }
        currentRow = [{ text: el.text, left: el.left, top: el.top, height: el.height }]; // top/height：G96 判断"同一行里的两件是并排还是上下叠放"用
        currentRowTop = el.top;
      } else {
        currentRow.push({ text: el.text, left: el.left, right: el.left + el.width, top: el.top, height: el.height });
      }
    });
    if (currentRow.length > 0) {
      rows.push({ top: currentRowTop, cells: currentRow });
    }

    // G75：mockup 面板检测——axure 的弹窗 mockup = .panel_state（panel_state_content 有内容、尺寸 ≥350×250；
    // 边框画在内部线条非 CSS border，对客报价解剖实证 u142_state0=新增报价 835x534）。
    // 模型（用户拍板）：每个弹窗一张完整图；按 y 带混拼多弹窗/多状态是错的。
    const panels = [];
    {
      const docW = document.documentElement.scrollWidth;
      const sy0 = window.scrollY || 0;
      document.querySelectorAll('.panel_state').forEach(el => {
        const r = el.getBoundingClientRect();
        if (r.width < 350 || r.height < 250) return; // 隐藏 state（display:none）rect=0 自动排除
        if (r.width >= docW * 0.95) return; // 全画布底板排除
        for (const p of panels) {
          if (r.left >= p.left - 2 && r.right <= p.right + 2 && r.top + sy0 >= p.top - 2 && r.bottom + sy0 <= p.bottom + 2) return; // 嵌套跳过
        }
        let title = '';
        // G89：面板名优先取动态面板的产品命名（data-label，如"列表明细"），退回旧法"顶部首个短文字"（会取到"序号"这类表头字）
        const pl = el.parentElement && el.parentElement.getAttribute('data-label');
        if (pl && pl.trim() && !/^State\s*\d*$|^状态|^面板$/.test(pl.trim())) title = pl.trim().slice(0, 16);
        if (!title) for (const t of textElements) {
          const tt = t.text.trim();
          if (t.left >= r.left - 4 && t.left < r.right && t.top >= r.top - 4 && t.top < r.top + 60 && tt.length >= 2 && tt.length <= 16) { title = tt; break; }
        }
        panels.push({ top: Math.round(r.top + sy0), left: Math.round(r.left), right: Math.round(r.right), bottom: Math.round(r.bottom + sy0), title: title || '面板', scrollW: el.scrollWidth, clientW: el.clientWidth, scrollH: el.scrollHeight, clientH: el.clientHeight });
      });
      panels.sort((a, b) => a.top - b.top);
    }

    // 第2步：识别表格区域
    // 策略：连续的多列(>=3)行构成表格区域
    // 蓝湖表格因合并单元格导致列数不一致(3-8)，所以不用列数一致性判断
    const tableRegions = [];
    let regionStart = -1;

  for (let i = 0; i < rows.length; i++) {
    // G70：单元格>80字的"长段行"禁入表区（段落与邻行被误聚成表，仓内"基本信息：1）报价名称…"实证）——归文本
    const isMultiCol = rows[i].cells.length >= MIN_TABLE_COLS && rows[i].cells.every(c => (c.text || '').length <= 80);
      if (isMultiCol) {
        if (regionStart === -1) regionStart = i;
      } else {
        if (regionStart !== -1) {
          const regionLength = i - regionStart;
          if (regionLength >= MIN_TABLE_ROWS) {
            tableRegions.push({ start: regionStart, end: i });
          }
          regionStart = -1;
        }
      }
    }
    // 处理末尾区域
    if (regionStart !== -1) {
      const regionLength = rows.length - regionStart;
      if (regionLength >= MIN_TABLE_ROWS) {
        tableRegions.push({ start: regionStart, end: rows.length });
      }
    }

    // 第3步：块级生成输出（text/table 块），供浮层精确内联使用
    const blocks = []; // {type:'text'|'table', top, bottom, lines?|mdLines?}
    const tableBands = []; // G69：查询条件带（表格前导控件区），collect 据此截图
    // G75：tableFulls（y 带全景）废弃——y 带把并排弹窗/重复状态混拼（用户点破"重复头部"）；改为 panels 面板级截图（声明在检测块）
    const TEXT_GAP = 200; // 垂直间隙超过该值视为独立块（浮层/弹窗 mockup 与正文间的画布间隙）

    const pushTextRows = (startIdx, endIdx) => {
      let sub = null;
      const flush = () => {
        if (sub && sub.lines.length) blocks.push({ type: 'text', top: sub.top, bottom: sub.bottom, lines: sub.lines, fixed: sub.fixed });
        sub = null;
      };
      for (let i = startIdx; i < endIdx; i++) {
        const row = rows[i];
        const rowText = row.cells.map(c => c.text).join(' ');
        if (!rowText.trim()) continue;
        // G88：同一行有 ≥2 个"多行文本件"（左右两栏并排的说明）→ 逐格分段输出。
        // 旧法空格拼接会把右栏标题粘到左栏末句后面（税务信息维护"…识别结果支持人工修改。 2）存在审核通过记录…"实证）。
        const multi = row.cells.filter(c => c.text.split(/\n+/).map(s => s.trim()).filter(Boolean).length >= 2);
        if (row.cells.length >= 2 && multi.length >= 2) {
          for (const c of row.cells) {
            const ls = []; let gap = false; // 控件内的段落空行保留（连续多个压成一个），与单栏多行文本件的呈现一致
            for (const s0 of c.text.split('\n')) { const s = s0.trim(); if (!s) { if (ls.length) gap = true; continue; } if (gap) ls.push(''); gap = false; ls.push(s); }
            if (!ls.length) continue;
            flush();
            // fixed=两栏块：并排整体，禁搬、也不作锚点——否则"浮层内联"会把一栏塞进另一栏中间
            //（仓内作业价格实证：左栏"基本信息"被塞进右栏"4、数据权限"的 PS 行之后，右栏被劈成两截）
            sub = { top: row.top, bottom: row.top + 25, lines: ls, fixed: true };
          }
          flush();
          continue;
        }
        if (!sub || row.top - sub.bottom > TEXT_GAP) {
          flush();
          sub = { top: row.top, bottom: row.top + 25, lines: [] };
        }
        // 注（2026-11-24）：曾在此处按"中心点 y 相近"把一个 row 再拆成多个视觉行，想解决行距小于聚行阈值时上下两行被并成一行；
        // 实测正文路径里它只把查询条件工具栏拆成两行（分页器 y=306 与下拉框文字 y=320 是同一条工具栏），没有修到任何已知问题——已撤。
        // 该问题实际都发生在表格路径（同一列里上下叠放的两件），见表格构建处的分行规则。
        sub.lines.push(rowText);
        sub.bottom = row.top + 25;
      }
      flush();
    };

    let lastRowEnd = 0;

    for (const region of tableRegions) {
      // 表格区域之前的文本行
      if (region.start > lastRowEnd) pushTextRows(lastRowEnd, region.start);

      // 格式化表格区域
      const tableRows = rows.slice(region.start, region.end);
      // G69：查询条件带识别——表头行之前的"前导行区"（下拉枚举/按钮排/输入框标签拼行）若含查询控件信号
      //（查询/重置/全部/请选择/导出等），该带是控件而非文字：文本侧由 junk 过滤清掉，视觉侧由 collect 截一张图。
      const filledCells = (r) => r.cells.filter(c => c.text && !/^[\s\-—–]+$/.test(c.text)).length;
      // 表头行判据强化（G69b）：枚举聚合行/按钮行填充率高但不是表头——先剔出前导带
      const rowText = (r) => r.cells.map(c => c.text).join(' ');
      const isEnumRow = (r) => { const t = rowText(r); return ((t.match(/未审核|审核通过|审核驳回|未生效|生效中|已失效/g) || []).length >= 3) && !/[。；;，]/.test(t); };
      const isBtnRow = (r) => r.cells.every(c => !c.text || /^(查询|重置|查\s*询|重\s*置|新\s*增|删\s*除|导\s*入|导\s*出|审核通过|审核驳回|批量日期修改|复制|编辑|详情|修改记录)$/.test(c.text.trim())) && r.cells.some(c => c.text);
      let headerIdx = 0;
      while (headerIdx < tableRows.length) {
        const r = tableRows[headerIdx];
        const filledOk = filledCells(r) >= Math.max(3, r.cells.length * 0.7);
        if (filledOk && !isEnumRow(r) && !isBtnRow(r)) break;
        headerIdx++;
      }
      let qBand = null;
      if (headerIdx > 0 && headerIdx < tableRows.length) {
        const lead = tableRows.slice(0, headerIdx);
        const leadText = lead.map(r => r.cells.map(c => c.text).join(' ')).join(' ');
        if (/查询|重置|请选择|全部|导出|导入|新增/.test(leadText)) {
          const xs = lead.flatMap(r => r.cells.map(c => c.left)).filter(x => x > 0);
          const xr = lead.flatMap(r => r.cells.map(c => c.right)).filter(x => x > 0);
          if (xs.length && xr.length) {
            qBand = { top: lead[0].top, bottom: tableRows[headerIdx].top, left: Math.min(...xs), right: Math.max(...xr) };
          }
        }
      }
      if (qBand) { qBand.idx = tableBands.length; qBand.anchors = (tableRows[headerIdx] ? tableRows[headerIdx].cells.map(c => c.text.trim()).filter(t => t && t.length <= 14).slice(0, 4) : []); tableBands.push(qBand); }
      // G75：tableFulls（y 带全景）废弃——y 带把并排弹窗/重复状态混拼一张（用户点破"重复头部"）；改 panels 面板级截图

      // 收集所有列位置并聚类
      const allLefts = [];
      tableRows.forEach(r => r.cells.forEach(c => allLefts.push(c.left)));
      const sortedLefts = [...new Set(allLefts)].sort((a, b) => a - b);

      const colPositions = [];
      let currentCol = sortedLefts[0];
      for (let i = 1; i < sortedLefts.length; i++) {
        if (sortedLefts[i] - currentCol > COL_THRESHOLD) {
          colPositions.push(currentCol);
          currentCol = sortedLefts[i];
        }
      }
      colPositions.push(currentCol);

      // 构建表格数据
      let tableData = tableRows.map(row => {
        const rowData = new Array(colPositions.length).fill('');
        const colLast = new Array(colPositions.length).fill(undefined); // G96：该列已放入的上一件（判断并排/叠放）
        row.cells.forEach(cell => {
          // G66c：axure 单元格 innerText 折行含换行，直接 join 会把一行拆成两行（税务信息维护迭代表实证）
          cell.text = cell.text.replace(/[\r\n]+/g, ' ').trim();
          let minDist = Infinity;
          let colIndex = 0;
          colPositions.forEach((colPos, idx) => {
            const dist = Math.abs(cell.left - colPos);
            if (dist < minDist) {
              minDist = dist;
              colIndex = idx;
            }
          });
          // 如果同一列已有内容，追加（处理同行多元素映射到同列的情况）
          if (rowData[colIndex]) {
            // G96（2026-11-24 全量重采·对客报价 4.28/11.30 实证）：同一列里"上下叠放"的两件是页面上的上下两行，须分行。
            // 行分组按"y 相差 ≤25px 归一行"，行距 23px 的版式（"结算重量*单价…元/kg" 与 "首价…元/kg" 上下两组）
            // 会被并成一行，两件落到同一列后旧法用空格接成一行——页面上本是两行。
            // 判"叠放"看**顶边**：第二件的顶边比第一件低 15px 以上 = 另起一行，用 <br> 接（与几何表格内分行写法一致）。
            // 实测顶边差：同一行并排的件 0~7（盒子高度可以不同，如日期框 y=892 与同格文字 y=899）→ 空格；
            //            查询工具栏里分页器与下拉框文字 14 → 空格（同一条工具栏，保持原样）；
            //            真正的上下两行 16~25（公式格 1751→1774、报表核对工具 539→564、最低收费行 4164→4187）→ <br>。
            // 不拿中心点、不设高度条件：中心点会被盒子高度带偏（"最低收费…元"盒子高 51 只有一行字，中心点比上一行低 38px 是对的；
            // 而按"两件都须单行高度"去保护矮标签旁的高文本框，会把这个合法的叠放挡在外面）。
            const last = colLast[colIndex];
            const stacked = last !== undefined && last.top !== undefined && cell.top !== undefined && cell.top - last.top > 15;
            rowData[colIndex] += (stacked ? '<br>' : ' ') + cell.text;
          } else {
            rowData[colIndex] = cell.text;
          }
          colLast[colIndex] = cell;
        });
        return rowData;
      });

      // 生成Markdown表格
      // G66：表级清理——丢弃全空/纯横线行（mockup 边框装饰混入表头实证）与"查询/重置"按钮行（UI chrome）
      const cellFilled = (c) => c && !/^[\s|\-—–]+$/.test(c);
      const isBtnCell = (c) => /^(查询|重置|查\s*询|重\s*置|新\s*增|删\s*除|导\s*入|导\s*出|复制|编辑|详情|修改记录|批量日期修改|审核通过|审核驳回)$/.test((c || '').trim()); // G70：扩全按钮集合——工具栏行（批量日期修改等）不成表
      // G66b：mockup 查询条件区的下拉枚举聚合行（"99+ 未审核 审核通过 审核驳回 全部 未生效 生效中 已失效"）
      // 会被行分组当成表头→生成横线分隔行→又被 cleanResidue 行过滤删掉→留下双孤儿分隔行（货量考核实证）。
      // 判据：行内状态枚举词≥3 且无 CJK 标点（真实数据行只含1-2个词+日期/编码，不会命中）。
      const isEnumAggRow = (row) => {
        const t = row.join(' ');
        const n = (t.match(/未审核|审核通过|审核驳回|未生效|生效中|已失效/g) || []).length;
        return n >= 3 && !/[。；;，]/.test(t);
      };
      tableData = tableData.filter(row =>
        row.some(cellFilled) &&
        !row.every(c => !c || isBtnCell(c)) &&
        !isEnumAggRow(row)
      );
      if (tableData.length > 0) {
        // 表头
        const mdLines = ['| ' + tableData[0].join(' | ') + ' |'];
        mdLines.push('| ' + tableData[0].map(() => '---').join(' | ') + ' |');
        // 数据行
        for (let i = 1; i < tableData.length; i++) {
          mdLines.push('| ' + tableData[i].join(' | ') + ' |');
        }
        blocks.push({ type: 'table', top: tableRows[0].top, bottom: tableRows[tableRows.length - 1].top + 25, mdLines, bandIdx: qBand ? qBand.idx : -1 });
      }

      lastRowEnd = region.end;
    }

    // 表格区域之后的文本行
    if (lastRowEnd < rows.length) pushTextRows(lastRowEnd, rows.length);

    // G86：几何表/图示的查询条件带——表头上方的表单控件与按钮行（控件值不在文字件里，旧法带从"查询/重置"文字行起算，
    // 截不到上面的查询条件行——税务信息维护实证：带顶 1798，而首行查询控件在 1695）。遇正文行即止，最高 420px。
    {
      const BTN = /^(查询|重置|查\s*询|重\s*置|新\s*增|删\s*除|导\s*入|导\s*出|搜\s*索|展开|收起|批量[^\n。；，]{0,8}|设置|复制|筛选)$/;
      for (const tb of geo.tables) {
        const above = []; // 表头上方 420px 内、横向范围附近的文字件与表单控件，自下而上扫
        const addC = (t, isInput) => {
          if (t._consumed || t.top >= tb.top - 4 || t.top + t.height <= tb.top - 420) return;
          if (t.left < tb.left - 80 || t.left > tb.left + Math.min(tb.right - tb.left, 1400) + 200) return;
          const s = t.text.trim();
          above.push({ y: t.top, left: t.left, right: t.left + t.width, txt: s, btn: BTN.test(s), input: isInput });
        };
        for (const t of textElements) addC(t, false);
        for (const t of inputItems) addC(t, true);
        above.sort((a, b) => b.y - a.y);
        let top = null, left = Infinity, right = -Infinity, nCtl = 0, nForm = 0, signal = false;
        for (const c of above) {
          if (!(c.input || c.btn || c.txt.length <= 6)) break; // 正文行=带的边界
          top = c.y; left = Math.min(left, c.left); right = Math.max(right, c.right); nCtl++;
          if (c.input) nForm++;
          if (c.btn) signal = true;
        }
        // 须有查询类信号或 ≥2 个表单控件才认"查询条件带"（防把表上方普通短行卷进来）
        if (!nCtl || !(signal || nForm >= 2)) continue;
        const bd = { top, bottom: tb.top, left, right };
        bd.idx = tableBands.length;
        bd.anchors = tb.headerCells ? tb.headerCells.filter(x => x.length <= 14).slice(0, 4) : [];
        tableBands.push(bd);
        tb.bandIdx = bd.idx;
      }
    }

    // G86：几何块（表格/图示）并入块序列（按画布 y 稳定排序，原块相对序不变）
    for (const tb of geo.tables) if (tb.mdLines) blocks.push({ type: 'table', top: tb.top, bottom: tb.bottom, mdLines: tb.mdLines, bandIdx: typeof tb.bandIdx === 'number' ? tb.bandIdx : -1 });
    geo.diagrams.forEach((dg, fi) => blocks.push({ type: 'text', top: dg.top, bottom: dg.bottom, lines: dg.lines, geo: true, flow: fi })); // flow=图示序号：采集器据此把该块文字换成 Mermaid
    blocks.sort((a, b) => a.top - b.top);

    // 第4步：浮层/弹窗内容块精确内联
    // 背景：axure 画布上弹窗 mockup 画在正文下方，按画布顺序提取会被追加到章节末尾。
    // 策略：与前一块垂直间隙 > TEXT_GAP 的块视为浮层候选；取候选块内 ≤10 字的短标题行，
    //       在候选块之前的正文中找包含该关键词的行（命中次数 1~4 次），取离候选块最近者
    //       作为触发点锚点，将整块移动到锚点行之后（精确内联）。
    //       找不到锚点时保留原位并加 ⚠️ 标记（转人工精修，不静默错位）。
    for (let round = 0; round < 6; round++) {
      let moved = false;
      for (let i = 1; i < blocks.length; i++) {
        const cand = blocks[i];
        const prev = blocks[i - 1];
        if (cand.top - prev.bottom <= TEXT_GAP) continue;
        // G68（11-18）：表格块禁搬——画布底部的表格 mockup（含"使用记录"标签+表）按短标题找锚点必错位
        //（"使用记录"在优化点二"3、使用记录"处命中→标签被搬到中部、原表前反空，货量考核实证）。
        // 表格留在画布原位=视觉忠实；浮层内联只对纯文字块生效。
        if (cand.type === 'table') continue;
        // G86：图示块（流程图节点标签）禁搬——标签是图形的一部分，画布位即其位
        if (cand.geo || cand.fixed) continue; // 图示块/两栏块禁搬
        // G68b：紧邻后随表格块的短文本块=表格标签行（如"使用记录"），同样禁搬——它属于那张表
        const nextBlk = blocks[i + 1];
        if (nextBlk && nextBlk.type === 'table' && nextBlk.top - cand.bottom <= TEXT_GAP) continue;
        // G81：候选块含章节标题（一、/优化点N：等）禁搬——标题必须留在画布 y 位
        //（进项账单实证：优化点二整块被锚进更早块→文档标题序 21 颠覆画布序 123）
        const candLinesForHead = cand.type === 'table' ? cand.mdLines : cand.lines;
        if ((candLinesForHead[0] || '').match(/^[一二三四五六七八九十]+[、）、]|^优化点[一二三四五六七八九十]+[：:]/)) continue;
        const candLines = cand.type === 'table' ? cand.mdLines : cand.lines;
        const cands = candLines
          .filter(l => l.trim().length >= 2 && l.trim().length <= 10 && !l.trim().startsWith('|'))
          .sort((a, b) => b.trim().length - a.trim().length);
        let anchor = null;
        for (const kw0 of cands) {
          const kw = kw0.trim();
          const hits = [];
          for (let j = 0; j < blocks.length; j++) {
            if (blocks[j] === cand || blocks[j].geo || blocks[j].fixed) continue; // G86：图示块内的标签不作锚点（"其它机构""开始"等短词会误命中）；两栏块同理
            const ls = blocks[j].type === 'table' ? blocks[j].mdLines : blocks[j].lines;
            ls.forEach((l, li) => { if (l.includes(kw)) hits.push({ blockIdx: j, lineIdx: li }); });
          }
          // 只认候选块之前的命中（触发点在弹窗之前），取最近一块；命中过多(>4)视为太泛弃用
          const above = hits.filter(h => blocks[h.blockIdx].top <= cand.top);
          if (above.length >= 1 && above.length <= 4) {
            above.sort((a, b) => blocks[b.blockIdx].top - blocks[a.blockIdx].top);
            anchor = { kw, ...above[0] };
            break;
          }
        }
        if (!anchor) {
          // G67（11-18 撤除）：不再写"⚠️【浮层内容块】"警告行——R22 采集忠实（疑点只在对话里说，禁编辑性标记落文档）。
          // 未锚住的块保留原位（内容不丢）；多余/错位由 lanhu_reconcile 反向检查（doc→live）机器把关。
          continue;
        }
        // 在锚点行后切分锚点块并插入候选块
        const tb = blocks[anchor.blockIdx];
        const tl = tb.type === 'table' ? tb.mdLines : tb.lines;
        const before = tl.slice(0, anchor.lineIdx + 1);
        const after = tl.slice(anchor.lineIdx + 1);
        const mk = (lines) => ({ type: tb.type, top: tb.top, bottom: tb.bottom, [tb.type === 'table' ? 'mdLines' : 'lines']: lines });
        const rebuilt = [];
        for (const bl of blocks) {
          if (bl === cand) continue;
          if (bl === tb) {
            if (before.length) rebuilt.push(mk(before));
            rebuilt.push(cand);
            if (after.length) rebuilt.push(mk(after));
          } else rebuilt.push(bl);
        }
        blocks.length = 0;
        blocks.push(...rebuilt);
        moved = true;
        break; // 重建后重新扫描
      }
      if (!moved) break;
    }

    // G97（2026-11-24 全量重采·漏采审计实证）：「没人管的控件簇」也拍一张查询条件带截图。
    // 现有查询条件带都以下方紧挨着的表格为锚点。两类控件因此既没文字也没截图（旧文档同样没有）：
    //   ① 工具栏下面没有表格的页面（报价计算 7.14：5 个输入框 + 查询/重置，下方直接是正文——"查询 重置"被当按钮行清掉，又没有截图承载）；
    //   ② 不在任何表格/面板/图示里的复选·单选选项（报表准确性核对工具 9.28 旧版 64 项、新版 5 项）。
    // 做法：未被任何区域消费的可见表单控件，两两判"相邻"后用并查集连通成块（一块 ≥2 个控件才拍，零星单个不拍）：
    //         相邻 = 垂直间隙 ≤130px 且 水平间隙 ≤450px（表单里同一行的输入框之间隔着字段标签，实测间隙 ~440px）。
    //         报价计算 7.14 的整张输入表单（4 行 × 4 列，y 628~898）因此连成一块、出一张完整截图；
    //         报表核对工具每个小节顶部的页签栏（"手工稽核/稽核规则"+"冷链快运/冷链云仓/冷链智运"）各自成块，小节之间间距 >600px 不相连。
    //       （曾用"只往最后一个簇里合并"的单链聚类：多行多列的表单后面几行接不上前面的簇，被切成碎块、漏下十来个控件——已换。）
    //       块内及下方 56px 内、横向范围内的按钮文字（查询/重置等）一并框入。介质忠实：控件 → 截图，不出文字（文字输出零变化）。
    {
      const sy = window.scrollY || 0;
      const inRect = (t, r) => t.left + t.width / 2 >= r.left - 2 && t.left + t.width / 2 <= r.right + 2 && t.top + t.height / 2 >= r.top - 2 && t.top + t.height / 2 <= r.bottom + 2;
      const regions = [
        ...tableBands.map(b => ({ top: b.top, bottom: b.bottom, left: b.left, right: b.right })),
        ...panels.map(p => ({ top: p.top - sy, bottom: p.bottom - sy, left: p.left, right: p.right })),
        ...geo.tables.map(t => ({ top: t.top, bottom: t.bottom, left: t.left, right: t.right })),
        ...geo.diagrams.map(d => ({ top: d.top, bottom: d.bottom, left: d.left, right: d.right })),
      ];
      const loose = inputItems.filter(t => !t._consumed && !t._hidden && !regions.some(r => inRect(t, r)))
        .sort((a, b) => a.top - b.top || a.left - b.left);
      const par = loose.map((_, i) => i);
      const find = (i) => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
      for (let i = 0; i < loose.length; i++) for (let j = i + 1; j < loose.length; j++) {
        const a = loose[i], b = loose[j];
        const dy = Math.max(a.top - (b.top + b.height), b.top - (a.top + a.height), 0);
        const dx = Math.max(a.left - (b.left + b.width), b.left - (a.left + a.width), 0);
        if (dy <= 130 && dx <= 450) { const ri = find(i), rj = find(j); if (ri !== rj) par[ri] = rj; }
      }
      const byRoot = new Map();
      loose.forEach((t, i) => {
        const r = find(i);
        if (!byRoot.has(r)) byRoot.set(r, { items: [], top: Infinity, bottom: -Infinity, left: Infinity, right: -Infinity });
        const c = byRoot.get(r);
        c.items.push(t);
        c.top = Math.min(c.top, t.top); c.bottom = Math.max(c.bottom, t.top + t.height);
        c.left = Math.min(c.left, t.left); c.right = Math.max(c.right, t.left + t.width);
      });
      const clusters = [...byRoot.values()].sort((a, b) => a.top - b.top || a.left - b.left);
      const looseSingles = [];                                   // 零星单个控件（有意不拍）——登记备查，漏采审计据此豁免
      for (const c of clusters) {
        if (c.items.length < 2) { looseSingles.push({ t: c.items[0].text, y: c.items[0].top, x: c.items[0].left }); continue; }
        let bottom = c.bottom;
        for (const t of textElements) { // 簇内及下方 56px 内的按钮文字一并框入——这些行会被残留清理当按钮行删掉，须有截图承载
          if (t._consumed) continue;
          const cy = t.top + t.height / 2;
          if (cy > c.top && cy <= c.bottom + 56 && t.left >= c.left - 20 && t.left <= c.right + 260) {
            bottom = Math.max(bottom, t.top + t.height); c.left = Math.min(c.left, t.left); c.right = Math.max(c.right, t.left + t.width);
          }
        }
        const bd = { top: c.top - 8, bottom: bottom + 8, left: c.left - 8, right: c.right + 8 };
        bd.idx = tableBands.length; bd.anchors = []; bd.loose = true; bd.controls = c.items.length;
        tableBands.push(bd);
      }
      geo.looseSingles = looseSingles;
    }

    // 第5步：输出（带 bandIdx 的表块前插 @@TBAND:i@@ 标记——collect 据此替换为查询条件带截图）
    // G76：parts=块级 {top,bottom,text}（浮层内联重排后的最终块序）——collect 按画布 y 把图内联到对应文字块之间
    const parts = blocks
      .filter(b => (b.type === 'table' ? b.mdLines : b.lines).length)
      .map(b => ({ type: b.type, top: b.top, bottom: b.bottom, text: (b.type === 'table' ? b.mdLines : b.lines).join('\n'), flow: b.flow }));
    const outputParts = [];
    // G97：控件簇截图的标记——落在"簇下方第一个块"之前（按画布位置插入；没有后续块的放末尾）
    const loosePending = tableBands.filter(b => b.loose);
    for (const b of blocks) {
      const ls = b.type === 'table' ? b.mdLines : b.lines;
      if (ls.length) {
        while (loosePending.length && loosePending[0].bottom <= b.top + 4) outputParts.push('@@TBAND:' + loosePending.shift().idx + '@@');
        if (b.type === 'table' && typeof b.bandIdx === 'number' && b.bandIdx >= 0) outputParts.push('@@TBAND:' + b.bandIdx + '@@');
        outputParts.push(ls.join('\n'));
      }
    }
    for (const b of loosePending) outputParts.push('@@TBAND:' + b.idx + '@@');

    // G86：纯字段汇总（供对账器同源取数 / 忠实闸供源）——不带元素引用
    const extra = {
      tables: geo.tables.map(tb => ({ top: tb.top, bottom: tb.bottom, left: tb.left, right: tb.right, headerCells: tb.headerCells, firstDataRowCells: tb.firstDataRowCells, dataRows: tb.dataRows })),
      // 诊断用（只读、纯字段）：每张几何表的格子矩形（视口坐标）与落入的文字件/控件值矩形——"正文被吞进表格"排障
      tableShapes: geo.tables.map(tb => ({ top: tb.top, bottom: tb.bottom,
        cells: [...new Set(tb.items.map(t => t._cell))].filter(Boolean).map(c => ({ x: c.x, y: c.y, w: c.w, h: c.h })),
        items: tb.items.map(t => ({ x: t.left, y: t.top, w: t.width, h: t.height, text: String(t.text).slice(0, 24), cellY: t._cell ? t._cell.y : null, cellH: t._cell ? t._cell.h : null })) })),
      // G91：diagrams 带 geo（节点框/线段/箭头几何）与图内文字件矩形——采集器据此重建拓扑出 Mermaid；对账器同源复核
      diagrams: geo.diagrams.map(dg => ({ top: dg.top, bottom: dg.bottom, left: dg.left, right: dg.right, texts: dg.lines.length, geo: dg.geo,
        items: dg.items.map(t => ({ x: t.left, y: t.top, w: t.width, h: t.height, text: t.text })) })),
      texts: textElements.map(t => ({ t: t.text, y: t.top, x: t.left, w: t.width })),
      consumed: textElements.filter(t => t._consumed).map(t => ({ t: t.text, y: t.top, x: t.left })),
      hidden: textElements.filter(t => t._hidden).map(t => ({ t: t.text, y: t.top, x: t.left })),
      hiddenInputs: inputItems.filter(t => t._hidden).map(t => ({ t: t.text, y: t.top, x: t.left })), // G97：被盖住看不见的控件值（漏采审计据此豁免）
      looseSingles: geo.looseSingles || [],                                                            // G97：零星单个控件，有意不拍（漏采审计据此豁免）
      sourceLines: textElements.filter(t => !t._hidden).reduce((acc, t) => {
        String(t.text).split(/\n+/).map(s => s.trim()).filter(Boolean).forEach((ln, i) => acc.push(`${t.top + i * 16}|${t.left}|span|||${ln}`));
        return acc;
      }, []).concat(inputItems.filter(t => !t._hidden).map(t => `${t.top}|${t.left}|input|||${t.text}`))
    };

    // 如果没有识别到表格区域，按普通文本输出
    if (tableRegions.length === 0 && geo.tables.length === 0 && geo.diagrams.length === 0) {
      const resultLines = [];
      let lastTop = -1;
      const looseTail = tableBands.filter(b => b.loose); // G97：控件簇截图标记——落在簇下方第一个文字件之前，没有则放末尾
      textElements.forEach(el => {
        if (el._consumed) return; // G86：已入表格/图示的文字不重复输出
        if (uiFilterRegex.test(el.text)) return;
        while (looseTail.length && el.top >= looseTail[0].bottom - 4) { resultLines.push('@@TBAND:' + looseTail.shift().idx + '@@', ''); lastTop = -1; }
        if (lastTop !== -1 && Math.abs(el.top - lastTop) > 10) {
          resultLines.push('');
        }
        resultLines.push(el.text);
        lastTop = el.top;
      });
      for (const b of looseTail) resultLines.push('', '@@TBAND:' + b.idx + '@@');

      // 清理连续空行
      const cleanedLines = [];
      let lastLineEmpty = false;
      for (const line of resultLines) {
        const isEmpty = line.length === 0;
        if (isEmpty && lastLineEmpty) continue;
        cleanedLines.push(line);
        lastLineEmpty = isEmpty;
      }
      return Object.assign({ md: cleanedLines.join('\n'), bands: tableBands }, extra);
    }

    return Object.assign({ md: outputParts.join('\n\n'), bands: tableBands, panels, parts }, extra);
  });
}

/**
 * 从页面中提取模块和菜单名称
 * @param {Page} page - 页面实例
 * @returns {Promise<{module: string, menu: string}>}
 */
async function extractMenuInfo(page) {
  try {
    return await page.evaluate(() => {
      const selectedItem = document.querySelector('.tree-item.selected, .menu-item.selected, .ant-menu-item-selected');
      if (!selectedItem) return { module: '', menu: '' };
      
      const menuText = selectedItem.textContent?.trim() || '';
      let moduleElement = selectedItem.closest('.tree-item-wrapper, .menu-submenu, .ant-menu-submenu');
      
      if (moduleElement) {
        const moduleText = moduleElement.querySelector('.tree-item-title, .menu-submenu-title, .ant-menu-submenu-title')?.textContent?.trim() || '';
        return { module: moduleText, menu: menuText };
      }
      
      return { module: '', menu: menuText };
    });
  } catch {
    return { module: '', menu: '' };
  }
}

/**
 * 展开蓝湖模块
 * @param {Page} page - 页面实例
 * @param {Locator} moduleItem - 模块元素
 * @param {Logger} logger - 日志实例
 */
async function expandModule(page, moduleItem, logger) {
  const log = logger || new Logger('browser_utils');
  
  try {
    // 蓝湖展开按钮：img[slot="expend-icon"] 或 img.icon-arrow
    // 旋转 -90deg = 折叠，0deg/无旋转 = 展开
    const expandBtn = moduleItem.locator('img[slot="expend-icon"], img.icon-arrow').first();
    if (await expandBtn.count() > 0) {
      const style = await expandBtn.getAttribute('style');
      if (style && style.includes('rotate(-90deg)')) {
        await expandBtn.click();
        log.info('点击展开按钮');
        await page.waitForTimeout(DEFAULT_CONFIG.timeouts.moduleExpand);
      }
    }
  } catch (err) {
    log.warn('展开模块失败', err.message);
  }
}

/**
 * 查找蓝湖菜单项
 * @param {Page} page - 页面实例
 * @param {string} menuName - 菜单名称
 * @param {Logger} logger - 日志实例
 * @returns {Promise<Locator|null>}
 */
async function findLanhuMenuItem(page, menuName, logger) {
  const log = logger || new Logger('browser_utils');

  // 1. 尝试精确匹配（增加超时到3000ms）
  const directMatch = page.locator(`text="${menuName}"`).first();
  if (await directMatch.isVisible({ timeout: 3000 }).catch(() => false)) {
    log.info(`精确找到菜单: ${menuName}`);
    return directMatch;
  }

  // 2. 尝试使用 :has-text() 匹配（更宽松）
  const hasTextMatch = page.locator(`.tree-item-wrapper:has-text("${menuName}")`).first();
  if (await hasTextMatch.isVisible({ timeout: 2000 }).catch(() => false)) {
    log.info(`使用 has-text 找到菜单: ${menuName}`);
    return hasTextMatch;
  }

  // 3. 尝试清理菜单名称后匹配（去掉版本号）
  const cleanMenuName = menuName.replace(/\s+\d+(\.\d+)*(\.\d+)*$/, '').trim();
  if (cleanMenuName !== menuName) {
    log.info(`尝试清理后的菜单名: ${cleanMenuName}`);
    const cleanMatch = page.locator(`.tree-item-wrapper:has-text("${cleanMenuName}")`).first();
    if (await cleanMatch.isVisible({ timeout: 2000 }).catch(() => false)) {
      log.info(`使用清理后的名称找到菜单: ${cleanMenuName}`);
      return cleanMatch;
    }
  }

  // 4. 尝试正则匹配
  const regexPattern = menuName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const regexMatch = page.locator(`.tree-item-wrapper:has-text(/${regexPattern}/)`).first();
  if (await regexMatch.isVisible({ timeout: 2000 }).catch(() => false)) {
    log.info(`使用正则匹配找到菜单: ${menuName}`);
    return regexMatch;
  }

  log.warn(`未找到菜单: ${menuName}`);
  return null;
}

/**
 * 等待页面导航完成
 * @param {Page} page - 页面实例
 * @param {Function} action - 触发导航的操作
 * @param {Object} options - 配置选项
 * @returns {Promise<boolean>}
 */
async function waitForNavigation(page, action, options = {}) {
  const { timeout = DEFAULT_CONFIG.timeouts.pageLoad, waitUntil = 'domcontentloaded' } = options;
  
  try {
    await Promise.all([
      page.waitForNavigation({ timeout, waitUntil }),
      action()
    ]);
    return true;
  } catch {
    return false;
  }
}

// ==================== 连接池 ====================
class BrowserPool {
  constructor() {
    this.browser = null;
    this.lastUsed = 0;
    this.maxIdleTime = 60000; // 1分钟空闲后断开
    this.logger = new Logger('browser_pool');
  }
  
  async getBrowser() {
    if (this.browser && Date.now() - this.lastUsed < this.maxIdleTime) {
      this.lastUsed = Date.now();
      this.logger.debug('复用现有浏览器连接');
      return this.browser;
    }
    
    if (this.browser) {
      this.logger.info('释放空闲连接');
      // connectOverCDP 语义：close()=断开 CDP 连接，不关浏览器进程（禁关浏览器红线）
      await this.browser.close().catch(() => {});
    }
    
    this.browser = await connectBrowser(this.logger);
    this.lastUsed = Date.now();
    return this.browser;
  }
  
  async release() {
    if (this.browser) {
      this.logger.info('释放浏览器连接');
      // 同上：仅断连；蓝湖页签须由调用方收尾自行 close 后再 browser_pool release
      await this.browser.close().catch(() => {});
      this.browser = null;
    }
  }
  
  async healthCheck() {
    try {
      const browser = await this.getBrowser();
      const pages = browser.contexts()[0]?.pages() || [];
      return { healthy: true, pageCount: pages.length };
    } catch (error) {
      return { healthy: false, error: error.message };
    }
  }
}

// ==================== 导出 ====================
module.exports = {
  // 配置
  DEFAULT_CONFIG,
  
  // 类
  Logger,
  BrowserPool,
  
  // 端口和浏览器
  isPortOpen,
  startBrowser,
  connectBrowser,
  getLanhuPages,
  getOrCreateLanhuPage,
  enterPrototype,
  robustClickMenu,
  
  // 重试
  withRetry,
  
  // 等待
  waitForElement,
  waitForStableContent,
  waitForFrame,
  waitForNavigation,
  
  // 蓝湖专用
  expandModule,
  findLanhuMenuItem,
  findContentFrame,
  extractLanhuContent,
  extractMenuInfo,
  scrollToBottom
};

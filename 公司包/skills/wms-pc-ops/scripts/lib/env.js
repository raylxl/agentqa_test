/**
 * 环境与依赖解析
 * - 定位 playwright（优先本地 node_modules，回退到已装环境）
 * - 读取 config.json（不存在则用默认值 + 环境变量覆盖）
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

const SKILL_ROOT = path.resolve(__dirname, '..', '..');
const RUNTIME = path.join(SKILL_ROOT, 'runtime');
// 浏览器 profile 体积大（200MB+），放技能目录外，避免打包膨胀
const PROFILE_HOME = process.env.WMS_HOME || path.join(os.homedir(), '.workbuddy', 'wms-pc-ops');

const DEFAULTS = {
  baseUrl: 'https://platform-main.test.ztoeco.com',
  // PC 后台任意业务页作为「菜单导航起点」，直接 goto 业务路由会停在欢迎页
  entryPath: '/#/ofc/warehouse/management/base/PDAConfig',
  browserProfile: path.join(PROFILE_HOME, 'browser-profile'),
  storageSnapshot: path.join(PROFILE_HOME, 'storage.json'),
  headless: false,
  channel: 'chrome',
  viewport: { width: 1800, height: 1150 },
  defaultOwner: '北京测试货主2号',
  defaultSalesPlatform: '淘宝',
  defaultDocType: '其他出库',
  defaultCarrier: '中通冷链',
  defaultConsignee: '卢传奇测试',
  defaultTelephone: '13764213409',
  defaultAddress: '1111111',
  defaultRegion: ['中国', '安徽', '合肥', '包河'],
  defaultWaveRule: '卢传奇波次规则-标准',
  outputDir: path.join(RUNTIME, 'reports'),
  shotsDir: path.join(RUNTIME, 'shots'),
};

function loadConfig() {
  const cfgPath = path.join(RUNTIME, 'config.json');
  let user = {};
  if (fs.existsSync(cfgPath)) {
    try { user = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); } catch (e) {
      throw new Error('runtime/config.json 解析失败: ' + e.message);
    }
  }
  const cfg = Object.assign({}, DEFAULTS, user);
  // 环境变量覆盖（便于 CI / 临时切换）
  if (process.env.WMS_BASE_URL) cfg.baseUrl = process.env.WMS_BASE_URL;
  if (process.env.WMS_PROFILE) cfg.browserProfile = process.env.WMS_PROFILE;
  if (process.env.WMS_STORAGE) cfg.storageSnapshot = process.env.WMS_STORAGE;
  if (process.env.WMS_HEADLESS === '1') cfg.headless = true;
  if (process.env.WMS_OUT) cfg.outputDir = process.env.WMS_OUT;
  cfg.baseUrl = cfg.baseUrl.replace(/\/+$/, '');
  fs.mkdirSync(cfg.outputDir, { recursive: true });
  fs.mkdirSync(cfg.shotsDir, { recursive: true });
  return cfg;
}
function resolvePlaywright() {
  const candidates = [
    'playwright',
    path.join(SKILL_ROOT, 'node_modules', 'playwright'),
    // 本机已有安装：用 NODE_PATH 注入，禁止写死他人机器路径
    ...(process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean).map((p) => path.join(p, 'playwright')),
  ];
  for (const c of candidates) {
    try { return require(c); } catch (e) { /* next */ }
  }
  throw new Error(
    '未找到 playwright。请在技能目录执行 `npm i playwright` 并 `npx playwright install chrome`，'
    + '或设置 NODE_PATH 指向已安装 playwright 的 node_modules。'
  );
}

module.exports = { loadConfig, resolvePlaywright, SKILL_ROOT, RUNTIME, DEFAULTS };

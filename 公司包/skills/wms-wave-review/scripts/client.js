/**
 * WMS 按波次复核 · 共享客户端
 * 依据：references/07-接口契约与自动化.md（真实抓包契约）
 *
 * 职责：统一请求头、统一错误处理、统一响应解析。
 * 不在此处硬编码凭据，全部从 config.json 读取。
 */
'use strict';

const https = require('https');
const fs = require('fs');
const path = require('path');

const CONFIG_PATH = path.join(__dirname, 'config.json');

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    throw new Error(
      '缺少 config.json。请先执行：\n' +
      '  cp config.example.json config.json\n' +
      '然后填入 authorization / token / traffic（从 PC 端 F12 Network 取）。'
    );
  }
  const cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  const need = ['gateway', 'gatewayPrefix', 'btnId', 'headers'];
  for (const k of need) {
    if (cfg[k] === undefined) throw new Error(`config.json 缺少字段: ${k}`);
  }
  const h = cfg.headers;
  for (const k of ['Authorization', 'token', 'traffic']) {
    if (!h[k] || String(h[k]).startsWith('<')) {
      throw new Error(`config.json 的 headers.${k} 未填写（当前是占位符）`);
    }
  }
  if (String(h.Authorization).startsWith('Bearer ')) {
    throw new Error('headers.Authorization 不能带 "Bearer " 前缀（见 05 F-04）');
  }
  return cfg;
}

let _cfg = null;
function cfg() {
  if (!_cfg) _cfg = loadConfig();
  return _cfg;
}

/** 底层 POST/GET，返回解析后的 JSON；网络层异常直接抛 */
function request(pathname, bodyObj, method) {
  const c = cfg();
  const body = bodyObj ? JSON.stringify(bodyObj) : null;
  const options = {
    hostname: c.gateway,
    path: c.gatewayPrefix + pathname,
    method: method || 'POST',
    timeout: 30000,
    headers: Object.assign({ 'Content-Type': 'application/json' }, c.headers),
  };
  return new Promise((resolve, reject) => {
    const req = https.request(options, (res) => {
      let raw = '';
      res.on('data', (chunk) => (raw += chunk));
      res.on('end', () => {
        let parsed;
        try {
          parsed = JSON.parse(raw);
        } catch (e) {
          return resolve({ success: false, _parseError: true, _raw: raw.slice(0, 500), _status: res.statusCode });
        }
        parsed._status = res.statusCode;
        resolve(parsed);
      });
    });
    req.on('timeout', () => { req.destroy(new Error('请求超时 30s')); });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

/** checkPack 系列接口路径前缀 */
const GW = '/ofc/task/v1/rf/checkPack';

const api = {
  /** 会话探活：成功时 result.id 为当前用户 id */
  rich: () => request('/scm/tenant/manager/v1/basics/user/rich', null, 'GET'),

  /** ① 扫单。scanCode 可传订单号/ERP单号/波次号，不区分大小写 */
  scanOrder: (scanCode) => request(GW + '/scan/order', { scanCode, btnId: cfg().btnId }),

  /** ② 扫商品。参数名必须是 skuBarcode + containerCode（见 05 F-05） */
  scanSku: (groupId, skuBarcode, containerCode) =>
    request(GW + '/scan/sku', { groupId, skuBarcode, containerCode }),

  /** ③ 提交满箱 */
  submit: (containerCode, groupId, groupKey, checkItems) =>
    request(GW + '/check/submit', { containerCode, groupId, groupKey, checkItems }),

  /** ④ 扫包材。注意 success:true 不代表命中，必须查 result 内容 */
  packMaterial: (scanCode, ownerId) =>
    request('/tenant/base/v1/rf/sku/packMaterial/scan', { scanCode, ownerId }),

  /** ⑤ 完成复核 */
  containerUpdate: (groupId, containerCode) =>
    request(GW + '/container/update', { groupId, containerCode, btnId: cfg().btnId }),
};

/** 统一的失败判定：业务 success 为真，且不是登录过期 */
function isOk(res) {
  if (!res || res.success !== true) return false;
  return true;
}

/** 登录过期识别（token 失效时所有接口都这么返回） */
function isSessionExpired(res) {
  return !!(res && /登录过期|重新登录/.test(String(res.msg || '')));
}

/** 包材接口专用判定：success 为真且 result 中命中目标 */
function packMaterialHit(res, target) {
  if (!res || res.success !== true || !Array.isArray(res.result)) return null;
  const t = String(target || '').toLowerCase();
  return res.result.find(
    (m) => String(m.barcode || '').toLowerCase() === t || String(m.code || '').toLowerCase() === t
  ) || null;
}

module.exports = { cfg, api, request, isOk, isSessionExpired, packMaterialHit, GW };

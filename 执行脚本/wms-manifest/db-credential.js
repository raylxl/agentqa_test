/**
 * 数据库凭据统一解析（2026-12-17 建立）
 *
 * 背景：原先进实战环境脚本里散落着明文密码，各脚本又从 `pda-db.js` 正则提取
 * 「`process.env.WMS_DB_PASSWORD || '<明文>'`」的兜底值 —— 一处明文改动会牵连所有脚本
 * （12-17 清明文后就出现过 `base-config-snapshot.js` / `sql.js` 取不到密码而报错）。
 *
 * 现在统一为**三级回退**：
 *   ① 环境变量 WMS_DB_PASSWORD / WMS_DB_HOST / WMS_DB_PORT / WMS_DB_USER
 *   ② 本机凭据文件 ~/.workbuddy/wms-pc-ops/db-credential.json（**不进仓库**）
 *   ③ 最后才回退到从 pda-db.js 正则提取（兼容尚未迁移的旧脚本）
 *
 * 用法：
 *   const { getDbConfig } = require('./db-credential');
 *   const CFG = getDbConfig();
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const CRED_PATH = path.join(os.homedir(), '.workbuddy', 'wms-pc-ops', 'db-credential.json');

/** 读本机凭据文件（不进仓库）；不存在/解析失败返回 {} */
function readCredFile() {
  try {
    if (!fs.existsSync(CRED_PATH)) return {};
    return JSON.parse(fs.readFileSync(CRED_PATH, 'utf8'));
  } catch (e) {
    return {};
  }
}

/** 从 pda-db.js 里提取连接信息（兼容旧脚本写的字面量） */
function fromPdaDb(dir) {
  try {
    const p = path.join(dir || __dirname, 'pda-db.js');
    if (!fs.existsSync(p)) return {};
    const src = fs.readFileSync(p, 'utf8');
    const g = (re) => (src.match(re) || [])[1];
    return {
      host: g(/host:\s*['"]([^'"]+)['"]/),
      port: Number(g(/port:\s*(\d+)/) || 0) || undefined,
      user: g(/user:\s*['"]([^'"]+)['"]/),
      // 旧格式兜底值；已清明的脚本这里取不到，属正常
      pass: g(/password:\s*process\.env\.WMS_DB_PASSWORD\s*\|\|\s*['"]([^'"]+)['"]/),
    };
  } catch (e) {
    return {};
  }
}

/**
 * 取数据库连接配置
 * @param {string} [dir] 查找 pda-db.js 的目录（默认本文件所在目录）
 * @returns {{host:string, port:number, user:string, pass:string, source:string}}
 */
function getDbConfig(dir) {
  const cred = readCredFile();
  const legacy = fromPdaDb(dir);
  const env = process.env;

  const host = env.WMS_DB_HOST || cred.host || legacy.host || '10.7.76.141';
  const port = Number(env.WMS_DB_PORT || cred.port || legacy.port || 3306);
  const user = env.WMS_DB_USER || cred.user || legacy.user || 'ztoccwms_rw';

  let pass = '';
  let source = '';
  if (env.WMS_DB_PASSWORD) {
    pass = env.WMS_DB_PASSWORD;
    source = 'env';
  } else if (cred.dbPassword) {
    pass = cred.dbPassword;
    source = 'credential-file:' + CRED_PATH;
  } else if (legacy.pass) {
    pass = legacy.pass;
    source = 'pda-db.js-legacy';
  }

  if (!pass) {
    throw new Error(
      '取不到数据库密码。请设置环境变量 WMS_DB_PASSWORD，'
      + `或写入 ${CRED_PATH} 的 dbPassword 字段（该文件不进仓库）`
    );
  }
  return { host, port, user, pass, source };
}

module.exports = { getDbConfig, readCredFile, CRED_PATH };

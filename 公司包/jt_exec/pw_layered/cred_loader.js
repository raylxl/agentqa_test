/**
 * cred_loader.js — 统一凭证加载器（2026-12-02 立）
 *
 * 唯一凭证来源：公司包/agent-secrets.json（git 忽略，永不入仓/包）。
 * 代码里禁止再写明文账号密码；需要账号时按名取：account('jt_login') / account('jt_login_2')。
 *
 * 查找顺序：AGENT_SECRETS / JT_SECRETS 环境变量 → 从本文件逐级上溯查
 *          agent-secrets.json 与 公司包/agent-secrets.json。
 * 覆盖顺序：JT_ACCOUNT / JT_SECRET / JT_DISPLAY 环境变量 > agent-secrets.json 对应键。
 *
 * 用法：
 *   const cred = require('./cred_loader.js');
 *   const a = cred.account();                 // { user, pass, display }
 *   cred.applyEnv();                          // 把账号写进 process.env（保留外部已设值）
 *   await cred.fillLogin(page);               // 填 input[name=username/password]
 */
const fs = require('fs');
const path = require('path');

function findSecrets() {
  for (const env of ['AGENT_SECRETS', 'JT_SECRETS']) {
    if (process.env[env] && fs.existsSync(process.env[env])) return process.env[env];
  }
  let dir;
  try { dir = fs.realpathSync(__dirname); } catch (e) { dir = __dirname; }
  for (let i = 0; i < 8; i++) {
    for (const rel of ['agent-secrets.json', '公司包/agent-secrets.json']) {
      const c = path.join(dir, rel);
      if (fs.existsSync(c)) return c;
    }
    const nd = path.dirname(dir);
    if (nd === dir) break;
    dir = nd;
  }
  return null;
}

function load() {
  const p = findSecrets();
  if (!p) throw new Error('未找到 agent-secrets.json（设 AGENT_SECRETS，或放到 公司包/ 下）');
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function account(key = 'jt_login') {
  const s = load()[key] || {};
  const user = process.env.JT_ACCOUNT || s.user || s['账号'];
  const pass = process.env.JT_SECRET || s.pass || s.password || s['密码'];
  const display = process.env.JT_DISPLAY || s.display || s['姓名'] || '';
  if (!user || !pass) {
    throw new Error(`agent-secrets.json 的 ${key} 缺 user/pass（可用 JT_ACCOUNT/JT_SECRET 覆盖）`);
  }
  return { user, pass, display };
}

function applyEnv(key = 'jt_login') {
  const a = account(key);
  if (!process.env.JT_ACCOUNT) process.env.JT_ACCOUNT = a.user;
  if (!process.env.JT_SECRET) process.env.JT_SECRET = a.pass;
  if (!process.env.JT_DISPLAY && a.display) process.env.JT_DISPLAY = a.display;
  return a;
}

async function fillLogin(page, key = 'jt_login') {
  const a = account(key);
  await page.fill('input[name="username"]', a.user);
  await page.fill('input[name="password"]', a.pass);
  return a;
}

module.exports = { findSecrets, load, account, applyEnv, fillLogin };

if (require.main === module) {
  const a = account();
  console.log(`[OK] cred_loader: user=${a.user} pass=<set> display=${a.display} source=${findSecrets()}`);
}

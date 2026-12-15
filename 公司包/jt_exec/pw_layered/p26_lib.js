/**
 * p26_lib.js — 26 条无效待重跑 · 公共库（R13）
 * 造数口径：册定客户 TESTQ8A 等系统不存在 → 按 PRE-02「或选定真实客户」等价替换
 *   客户：契约自测客户172 (CE2EMWVI5SX8)
 *   业务仓：成都直营仓 (ZTOCD001)；操作仓：西安直营仓 (ZTOXA001)
 * 判重维度等价：册是"费用+流向+特殊属性+客户+业务仓+操作仓+时间窗"六维+1耦合
 */
const GW = 'http://gateway-ll.test.ztoeco.com';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const D = 24 * 3600 * 1000;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function attach() {
  const { chromium } = require('playwright');
  const b = await chromium.connectOverCDP('http://127.0.0.1:9334', { timeout: 60000 });
  const ctx = b.contexts()[0];
  const page = ctx.pages().find(p => (p.url() || '').includes('platformPrice'));
  if (!page) throw new Error('no platformPrice page');
  const token = await page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
  if (!token) throw new Error('no token');
  const call = async (p, body) => {
    const t = await page.evaluate(async ({ u, bb, tt }) => {
      const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: tt, authtoken: tt, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify(bb) });
      return await r.text();
    }, { u: GW + p, bb: body, tt: token });
    try { return JSON.parse(t); } catch (e) { return { _raw: t }; }
  };
  return { b, page, token, call };
}

// 日期字符串 → 毫秒（当日 00:00:00 本机时区）
function ms(d) { return new Date(d + 'T00:00:00').getTime(); }

// 造一条报价（返回 {id, code, resp}）
async function mkQuote(call, name, o) {
  const body = {
    quoteName: name,
    costCode: o.costCode,           // W70|W80
    settFlow: o.settFlow,           // 370|360
    specialAttributes: o.specialAttributes ?? null,
    customerCode: o.customerCode ?? null,
    customerName: o.customerName ?? null,
    businessWhCode: o.businessWhCode ?? null,
    businessWhName: o.businessWhName ?? null,
    operateWhCode: o.operateWhCode ?? null,
    operateWhName: o.operateWhName ?? null,
    partnerCode: o.partnerCode ?? o.businessWhCode ?? null,
    startDate: ms(o.start), endDate: ms(o.end),
    detailModel: 'TIER',
    remark: o.remark || 'P26',
    quoteDetailList: o.detail || [{ unitPrice: 0.5, beginValue: 0, endValue: 100, minPrice: null, maxPrice: null, detailModel: 'TIER', orderIndex: 1 }],
  };
  const resp = await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', body);
  let row = null;
  if (resp && resp.code === '200' && resp.data) {
    const d = await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id: resp.data });
    row = d && d.data ? d.data : null;
  }
  return { resp, row };
}

async function findByName(call, name) {
  const q = await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 50, quoteName: name });
  const items = (q.data && q.data.items) || [];
  return items.find(x => x.quoteName === name) || items[0] || null;
}

async function audit(call, ids, status = 1) {
  return await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditIds: ids, auditStatus: status });
}

async function del(call, ids) {
  return await call('/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: ids });
}

// 查询
async function qry(call, cond) {
  const q = await call('/phecda/api/cwbms/quotePlatformFee/getPageList', Object.assign({ page: 1, pageSize: 20 }, cond));
  return q;
}

module.exports = { GW, SPA, D, sleep, attach, ms, mkQuote, findByName, audit, del, qry };

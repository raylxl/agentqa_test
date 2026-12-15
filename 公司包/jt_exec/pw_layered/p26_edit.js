/**
 * p26_edit.js — R13 LOG 链公共：过审后编辑保存产副本 → 副本过审顶替
 */
const L = require('./p26_lib.js');
const D0 = 86400000, fmt = d => d.toISOString().slice(0, 10);
const today = new Date('2026-12-15T00:00:00');
const day = n => fmt(new Date(today.getTime() + n * D0));
const ms = d => new Date(d + 'T00:00:00').getTime();

// 取详情
async function detail(call, id) { return (await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id })).data; }
// 列表
async function rows(call, name) {
  const q = await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 50, quoteName: name });
  return (q.data && q.data.items) || [];
}
// 修改记录
async function modrec(call, quoteCode) {
  const r = await call('/phecda/api/phecda/basic/dataChangeRecord/pageQueryList', { businessId: quoteCode, businessType: 'QUOTE_CLOUD_OTHER' });
  const items = (r.result && r.result.items) || [];
  const total = (r.result && r.result.total) || 0;
  return { total, items, raw: r };
}
// 修改记录详情
async function modDetail(call, recId) {
  const r = await call('/phecda/api/phecda/basic/dataChangeRecord/queryById', { id: recId, businessType: 'QUOTE_CLOUD_OTHER' });
  return r.result || r.data || r;
}
// 编辑保存（过审行 → 产副本）
async function editSave(call, id, mut) {
  const det = await detail(call, id);
  if (!det) throw new Error('detail null ' + id);
  const eb = JSON.parse(JSON.stringify(det));
  eb.auditStatus = 0;
  eb.partnerCode = det.businessWhCode;
  if (mut) mut(eb);
  const r = await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', eb);
  return r;
}
// 副本过审覆盖：编辑 → 找副本行（含"副本"）→ 过审
async function copyAudit(call, name, mut) {
  const list0 = await rows(call, name);
  const orig = list0.find(x => x.auditStatus === 1 || x.auditStatus === '1') || list0[0];
  if (!orig) throw new Error('no orig row ' + name);
  const er = await editSave(call, orig.id, mut);
  await L.sleep(900);
  const list1 = await rows(call, name);
  const cp = list1.find(x => (x.quoteName || '').includes('副本') && (x.id !== orig.id));
  if (!cp) return { er, cp: null, list1 };
  const au = await L.audit(call, [cp.id], 1);
  await L.sleep(1100);
  const list2 = await rows(call, name);
  return { er, cp, au, list1, list2 };
}
module.exports = { day, ms, detail, rows, modrec, modDetail, editSave, copyAudit, D0 };

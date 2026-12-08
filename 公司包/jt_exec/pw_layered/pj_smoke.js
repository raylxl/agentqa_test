/**
 * pj_smoke.js — 派件费 3.31 R1 环境冒烟（3 条：菜单可开+列头/查询可点/接口探活）
 * 单进程自包含：cdp_pool 起独占实例 → 登录 → 直连 basePrice1 → 断言 → 退出
 */
const PPL = require('./pj_exec_lib.js');
(async () => {
  const S = await PPL.setup({ purpose: '派件费R1冒烟' });
  // 冒烟1：菜单可开+「是否单件小票」列在表头
  const cols = await S.frame.evaluate(() => Array.from(document.querySelectorAll('.el-table__header th, [class*=table] th')).map(e => (e.innerText || '').trim()).filter(Boolean).slice(0, 25));
  const hasCol = cols.some(c => c.includes('是否单件小票'));
  const hasSendCol = cols.some(c => c.includes('送货方式'));
  console.log('[冒烟1] 表头列(前12):', cols.slice(0, 12).join('｜'));
  console.log('[冒烟1] 是否单件小票列:', hasCol, '；送货方式列:', hasSendCol);
  if (!hasCol) { console.log('[冒烟1][RED] 单件小票列不在表头'); process.exit(2); }
  // 冒烟2：查询按钮可点
  await S.frame.click('button:has-text("查询")').catch(e => { console.log('[冒烟2][RED] 查询按钮不可点:', e.message.slice(0, 60)); process.exit(2); });
  await new Promise(r => setTimeout(r, 3000));
  console.log('[冒烟2] 查询可执行 ✓');
  // 冒烟3：接口通道探活（页面上下文 fetch 桥）
  const api = await S.api('/phecda/api/quote/getBaseQuoteList', { pageNo: 1, pageSize: 10 });
  console.log('[冒烟3] getBaseQuoteList:', JSON.stringify(api));
  if (api.status !== 200) { console.log('[冒烟3][RED] 接口不通'); process.exit(2); }
  console.log('=== 冒烟 3/3 全通，可开批 ===');
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message.slice(0, 100)); process.exit(1); });

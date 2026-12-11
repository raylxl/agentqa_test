/**
 * 精确复核：audit(2) 是否真的把已审核记录改成"审核不通过"，改后能否删除
 * v1 教训：复核用 getPageList 首页 find(id) 会因记录不在首页而误判"未变"
 */
const { chromium } = require('playwright');
const fs = require('fs');
const PORT = process.env.CDP_PORT || '9334';
const GW = 'http://gateway-ll.test.ztoeco.com';
const SPA = 'http://jt-ll.test.ztoeco.com/app/#/warehouse-menu/quote/platformPrice';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TS = Date.now().toString().slice(-6);
const D = 24 * 3600 * 1000;

(async () => {
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`, { timeout: 20000 });
  const page = await (await b.contexts()[0]).newPage();
  page.setDefaultTimeout(60000);
  await page.goto(SPA, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(14000);
  const token = await page.evaluate(() => localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY'));
  const call = (p, body) => page.evaluate(async ({ u, bb, tt }) => {
    const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: tt, authtoken: tt, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify(bb) });
    return await r.text();
  }, { u: GW + p, bb: body, tt: token });
  const detail = async id => { const d = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getDetail', { id })); return d.data; };

  // 造一条 + 审核通过
  const q = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/getPageList', { page: 1, pageSize: 1 }));
  const tpl = await detail(q.data.items[0].id);
  const s = Date.now() + 5000 * D, e = s + 10 * D;
  const body = {
    ...tpl, id: null, quoteCode: null, quoteName: `ZZA2_${TS}`,
    auditStatus: 0, auditBy: null, auditTime: null, createBy: null, createTime: null, modifyBy: null, modifyTime: null,
    startDate: s, endDate: e, dateRange: `${new Date(s).toISOString().slice(0, 10)} 至 ${new Date(e).toISOString().slice(0, 10)}`,
    quoteDetailList: (tpl.quoteDetailList || []).map(d => ({ ...d, id: null, quoteId: null })),
  };
  const cr = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', body));
  const newId = cr.data;
  console.log('新增 id =', newId);
  await sleep(1500);
  console.log('新增后:', (await detail(newId)).auditStatus);

  // 审核通过
  await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditIds: [newId], auditStatus: 1 });
  await sleep(1500);
  const afterPass = await detail(newId);
  console.log('审核通过后 auditStatus =', afterPass.auditStatus);

  // 尝试直接删
  const del1 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: [newId] }));
  console.log('直接删 →', JSON.stringify({ code: del1.code, msg: del1.message }));
  const afterDel1 = await detail(newId).catch(() => null);
  console.log('  复核存在:', afterDel1 ? `是 (auditStatus=${afterDel1.auditStatus})` : '否');

  if (afterDel1) {
    // 试 audit(2) 审核不通过
    const a2 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/audit', { auditIds: [newId], auditStatus: 2 }));
    console.log('\naudit(2) →', JSON.stringify({ code: a2.code, msg: a2.message }));
    await sleep(1800);
    const afterA2 = await detail(newId);
    console.log('  复核 auditStatus =', afterA2 ? afterA2.auditStatus : '已消失');

    if (afterA2 && afterA2.auditStatus === 2) {
      const del2 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: [newId] }));
      console.log('  审核不通过后删 →', JSON.stringify({ code: del2.code, msg: del2.message }));
      await sleep(1200);
      const afterDel2 = await detail(newId).catch(() => null);
      console.log('    复核存在:', afterDel2 ? '仍是 !!' : '已删 ✅');
    }
  }

  // 再试：编辑回待审核？（auditStatus 是否能通过 addOrUpdate 改回 0）
  const still = await detail(newId).catch(() => null);
  if (still) {
    console.log('\n=== 试 addOrUpdate 改回 auditStatus=0 ===');
    const back = { ...still, auditStatus: 0 };
    const br = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/addOrUpdate', back));
    console.log('  →', JSON.stringify({ code: br.code, msg: br.message }));
    await sleep(1500);
    const afterBack = await detail(newId).catch(() => null);
    console.log('  复核 auditStatus =', afterBack ? afterBack.auditStatus : '已消失');
    if (afterBack) {
      const del3 = JSON.parse(await call('/phecda/api/cwbms/quotePlatformFee/delete', { deleteIds: [newId] }));
      console.log('  改回0后删 →', JSON.stringify({ code: del3.code, msg: del3.message }));
      await sleep(1200);
      const a3 = await detail(newId).catch(() => null);
      console.log('    复核存在:', a3 ? '仍是 !!' : '已删 ✅');
    }
  }

  const fin = await detail(newId).catch(() => null);
  console.log('\n=== 最终状态 ===', fin ? `仍存在 auditStatus=${fin.auditStatus}` : '已删除');
  fs.writeFileSync('/tmp/pp_a2_probe.json', JSON.stringify({ newId, final: fin ? 'exists' : 'deleted' }, null, 2));
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message, e.stack); process.exit(1); });

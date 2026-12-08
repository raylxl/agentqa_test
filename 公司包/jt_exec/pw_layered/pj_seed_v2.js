/**
 * pj_seed_v2.js — 底模造数 v2：A1 全量详情（已过审的完整体）为底模改字段重建"生效中"报价
 * 流程：底模→改 quoteName/isSingleSmallReceipt/日期窗/单价→createBase→立即 auditPass→列表终验
 */
const { chromium } = require('playwright');
const fs = require('fs');
const GW = 'http://gateway-ll.test.ztoeco.com';

async function api(f, path, body) {
  return f.evaluate(async ({ u, b }) => {
    const token = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
    const r = await fetch(u, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: token, authtoken: token, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' },
      body: JSON.stringify(b)
    });
    return await r.text();
  }, { u: GW + path, b: body });
}

(async () => {
  const tpl = JSON.parse(fs.readFileSync('/tmp/a1_template.json', 'utf8')).result;
  // 底模处理：去掉只读字段（id/quoteCode/createTime/audit*），明细改 quoteDetailList 键
  delete tpl.id; delete tpl.quoteCode; delete tpl.createTime; delete tpl.modifyTime;
  delete tpl.auditBy; delete tpl.auditByName; delete tpl.auditTime; delete tpl.auditStatus;
  delete tpl.straightLineName; delete tpl.straightModelName; delete tpl.straightOrgName;
  const details = tpl.quoteDetails || [];
  delete tpl.quoteDetails;
  // 明细：去只读字段，键改 quoteDetailList
  const newDetails = details.map(d => {
    const c = { ...d };
    delete c.detailId; delete c.groupId; delete c.areaCode; delete c.quoteCode; delete c.quoteId; delete c.detailIds;
    delete c.createBy; delete c.createOrg; delete c.createTime; delete c.modifyTime; delete c.modifyBy; delete c.modifyOrg;
    delete c.tenantId; delete c.menuCode; delete c.operBtn; delete c.showDelWare; delete c.deleteFlag;
    return c;
  });
  tpl.quoteDetailList = newDetails;

  const mk = (name, small, start, end, price) => {
    const b = JSON.parse(JSON.stringify(tpl));
    b.quoteName = name;
    b.isSingleSmallReceipt = small;
    b.minStartTime = start; b.maxEndTime = end;
    b.rangeDate = start + ' 至 ' + end;
    b.remark = 'AI 底模造数 2026-12-08 R4';
    for (const d of b.quoteDetailList) {
      d.startTime = start; d.endTime = end;
      if (typeof price === 'number') d.renewalPrice = price;
    }
    return b;
  };

  const b = await chromium.connectOverCDP('http://127.0.0.1:9334', { timeout: 6000 });
  const p = await b.contexts()[0].newPage();
  await p.goto('http://jt-ll.test.ztoeco.com/app/#/phecda/quote/basePrice1', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  let f = null;
  for (let w = 0; w < 15; w++) {
    await new Promise(r => setTimeout(r, 2000));
    for (const fr of p.frames()) { if (fr.url().includes('basePrice1')) { f = fr; break; } }
    if (f) break;
  }

  // 先清旧的简化体 E2A/甲（audit=0 的旧造）——按名单精确删
  const listNow = JSON.parse(await api(f, '/phecda/api/quote/getBaseQuoteList', { quoteName: 'PJTEST', pageNo: 1, pageSize: 30 })).result.items;
  for (const it of listNow) {
    if (/E2A-否-生效中|B9A-甲-是-生效中/.test(it.quoteName) && it.auditStatus === 0) {
      const dr = await api(f, '/phecda/api/quote/deleteBaseQuoteById', { quoteIds: [it.id] });
      console.log('清旧', it.quoteName, it.id, JSON.parse(dr).status ? 'OK' : dr.slice(0, 60));
    }
  }

  // 重建（底模体）：E2A 否生效中 + 甲 是生效中
  const targets = [
    mk('PJTEST-E2A-否-生效中', 0, '2027-02-05', '2027-02-28', 1.13),
    mk('PJTEST-B9A-甲-是-生效中', 1, '2027-09-05', '2027-09-30', 2.37)
  ];
  for (const body of targets) {
    const cr = await api(f, '/phecda/api/quote/createBase', body);
    let cj = null; try { cj = JSON.parse(cr); } catch (e) {}
    const ok = cj && cj.status === true;
    console.log('造', body.quoteName, ok ? 'OK' : cr.slice(0, 100));
    if (ok) {
      // 查新 id（按名）
      await new Promise(r => setTimeout(r, 1500));
      const lj = JSON.parse(await api(f, '/phecda/api/quote/getBaseQuoteList', { quoteName: body.quoteName, pageNo: 1, pageSize: 5 })).result;
      const it = (lj.items || []).find(x => x.quoteName === body.quoteName && x.auditStatus === 0);
      if (it) {
        const ar = await api(f, '/phecda/api/quote/baseQuoteAuditPass', { quoteIds: [it.id] });
        let aj = null; try { aj = JSON.parse(ar); } catch (e) {}
        console.log('  过审', it.id, aj && aj.status === true ? 'OK' : ar.slice(0, 80));
      } else {
        console.log('  未找到新建条目', JSON.stringify(lj).slice(0, 100));
      }
    }
  }

  // 终验
  await new Promise(r => setTimeout(r, 2000));
  const fin = JSON.parse(await api(f, '/phecda/api/quote/getBaseQuoteList', { quoteName: 'PJTEST', pageNo: 1, pageSize: 30 })).result;
  console.log('=== 终态 total=' + fin.total + ' ===');
  for (const it of fin.items) {
    console.log([it.quoteName, '小票=' + (it.isSingleSmallReceiptName || '?'), it.auditStatus === 1 ? '生效中' : '待审核', it.rangeDate].join(' | '));
  }
  await p.close();
  await b.close();
  process.exit(0);
})().catch(e => { console.log('ERR', e.message.slice(0, 80)); process.exit(1); });

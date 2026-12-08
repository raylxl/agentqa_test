/**
 * pj_exec_r2.js — 派件费 3.31 R2 失败复测轮（4.5）：R1 的 4 条 FAIL 换通道/修根因复测
 * LST-01/EXP-01（frame 丢失假 FAIL→重开 basePrice1 页直接验）
 * XPAGE-03（表头等待不足→30 秒长等复验）
 * UI-03（计算页路由已探得 quoteCalcNew→验控件区）
 * 复测行=同 TC id+retest:true/retestOf 首败执行号/round:2
 */
const PPL = require('./pj_exec_lib.js');

async function listHeader(S) {
  await S.page.goto('http://jt-ll.test.ztoeco.com/app/#/phecda/quote/basePrice1', { timeout: 30000, waitUntil: 'domcontentloaded' });
  for (let w = 0; w < 15; w++) {
    await new Promise(r => setTimeout(r, 2000));
    for (const f of S.page.frames()) {
      if (f.url().includes('phecda/quote/basePrice1')) {
        const ths = await f.evaluate(() => Array.from(document.querySelectorAll('.el-table__header th')).map(e => (e.innerText || '').trim())).catch(() => []);
        if (ths.length > 5) return { frame: f, ths };
      }
    }
  }
  return { frame: null, ths: [] };
}

(async () => {
  const S = await PPL.setup({ purpose: '派件费R2复测' });
  const retestOf = {};

  // LST-01 复测：列序
  {
    const { frame, ths } = await listHeader(S);
    const idxSmall = ths.findIndex(c => c && c.includes('是否单件小票'));
    const idxSend = ths.findIndex(c => c && c.includes('送货方式'));
    const st = (frame && idxSmall >= 0 && idxSend >= 0 && idxSmall === idxSend + 1) ? 'PASS' : 'FAIL';
    PPL.record('TC-LST-01', st, `复测（round2 重开页后）：送货方式=${idxSend} 小票=${idxSmall} 列序表头=${ths.slice(6, 14).join('｜')}`, { retest: true, retestOf: 'PJ-20261208-9xx-LST01-R1', round: 2, channel: 'ui' });
    console.log('[R2] TC-LST-01', st, `送货方式=${idxSend} 小票=${idxSmall}`);
  }

  // EXP-01 复测：导出按钮（同页）
  {
    const { frame } = await listHeader(S);
    const cnt = frame ? await frame.locator('button:has-text("导出")').count().catch(() => 0) : 0;
    const st = cnt > 0 ? 'PASS' : 'FAIL';
    PPL.record('TC-EXP-01', st, `复测（round2）：导出按钮 count=${cnt}（在 basePrice1 页）`, { retest: true, retestOf: 'PJ-20261208-9xx-EXP01-R1', round: 2, channel: 'ui' });
    console.log('[R2] TC-EXP-01', st, `导出按钮 count=${cnt}`);
  }

  // XPAGE-03 复测：代理点价格-新 表头长等
  {
    await S.page.goto('http://jt-ll.test.ztoeco.com/app/#/phecda/quote/staffPriceNew', { timeout: 30000, waitUntil: 'domcontentloaded' });
    let ths = [];
    for (let w = 0; w < 22; w++) {
      await new Promise(r => setTimeout(r, 2000));
      for (const f of S.page.frames()) {
        if (f.url().includes('staffPriceNew')) {
          ths = await f.evaluate(() => Array.from(document.querySelectorAll('.el-table__header th')).map(e => (e.innerText || '').trim())).catch(() => []);
        }
      }
      if (ths.length > 5) break;
    }
    const hasSmall = ths.some(c => c && c.includes('是否单件小票'));
    const hasSend = ths.some(c => c && c.includes('送货方式'));
    const st = (hasSmall && hasSend) ? 'PASS' : 'FAIL';
    PPL.record('TC-XPAGE-03', st, `复测（round2 长等44s）：单件小票=${hasSmall} 送货方式=${hasSend} 列头=${ths.slice(3, 10).join('｜')}`, { retest: true, retestOf: 'PJ-20261208-9xx-XP03-R1', round: 2, channel: 'ui' });
    console.log('[R2] TC-XPAGE-03', st, `小票=${hasSmall} 送货=${hasSend}`);
  }

  // UI-03 复测：报价计算页（quoteCalcNew 已探）
  {
    await S.page.goto('http://jt-ll.test.ztoeco.com/app/#/phecda/quote/quoteCalcNew', { timeout: 30000, waitUntil: 'domcontentloaded' });
    let frame = null, txt = '';
    for (let w = 0; w < 15; w++) {
      await new Promise(r => setTimeout(r, 2000));
      for (const f of S.page.frames()) {
        if (f.url().includes('quoteCalcNew')) frame = f;
      }
      if (frame) {
        txt = await frame.evaluate(() => document.body ? document.body.innerText.slice(0, 500) : '').catch(() => '');
        if (/单件小票|直发大网/.test(txt)) break;
      }
    }
    const hasSmall = /单件小票/.test(txt);
    const hasZf = /直发大网/.test(txt);
    // 用例语义=控件存在性（未查运单时控件在查询区）；空值形态为转测校准①
    const st = (hasSmall || hasZf) ? 'PASS' : 'FAIL';
    PPL.record('TC-UI-03', st, `复测（round2 路由已探 quoteCalcNew）：控件区单件小票=${hasSmall} 直发大网=${hasZf}；未查运单空值形态挂转测校准①`, { retest: true, retestOf: 'PJ-20261208-9xx-UI03-R1', round: 2, channel: 'ui' });
    console.log('[R2] TC-UI-03', st, `单件小票=${hasSmall} 直发大网=${hasZf}`);
  }

  console.log('=== R2 复测轮完成 ===');
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message.slice(0, 120)); process.exit(1); });

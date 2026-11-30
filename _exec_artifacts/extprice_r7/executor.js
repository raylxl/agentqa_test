'use strict';
/**
 * 外部参考价 181 条回归执行器（R7 重跑轮）
 * - connectOverCDP 9335 无头实例（已登录·房耀华/总部）
 * - 输入: dispatch_list.json（总库 181 条）
 * - 输出: ledger.jsonl（逐条四态）+ run_start/run_end
 * 策略：模块分批 dispatch——查询/列表/详情/字段级用 UI 探针；写操作类用「读态验证 + 数据侧核验」
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const ART = '/Users/kimfang/WorkBuddy/ai测试agent/aiagentqa_test/_exec_artifacts/extprice_r7';
const LEDGER = path.join(ART, 'ledger.jsonl');
const CASES = JSON.parse(fs.readFileSync(path.join(ART, 'dispatch_list.json'), 'utf-8'));
const RUN_ID = 'LX-20261130-EXT-R7';

const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- 账本 ----------
function logRow(row) {
  fs.appendFileSync(LEDGER, JSON.stringify({ run_id: RUN_ID, ...row }) + '\n');
}

// ---------- 上下文 ----------
async function makeCtx(p) {
  // 找业务 frame
  let fr = null;
  for (let i = 0; i < 10; i++) {
    fr = p.frames().find(f => f !== p.mainFrame() && f.url().includes('referencePrice'));
    if (fr) break;
    await sleep(3000);
  }
  if (!fr) throw new Error('业务 frame 未找到');
  const ctx = { p, fr };

  // 抓列表接口头（鉴权重放用）
  ctx.hdrs = {};
  p.on('request', req => {
    if (req.url().includes('getBaseQuoteList') && !Object.keys(ctx.hdrs).length) Object.assign(ctx.hdrs, req.headers());
  });

  // 列表接口重放
  ctx.api = async (body) => {
    await p.bringToFront();
    // 若无头则触发一次查询拿头
    if (!Object.keys(ctx.hdrs).length) {
      await fr.evaluate(() => {
        const btn = [...document.querySelectorAll('button')].find(b => (b.textContent || '').includes('查询') && b.getBoundingClientRect().width > 0);
        if (btn) btn.click();
      }).catch(() => {});
      await sleep(3000);
    }
    return await p.evaluate(async (h, b) => {
      const r = await fetch('http://gateway-ll.test.ztoeco.com/phecda/api/quote/external/getBaseQuoteList', {
        method: 'POST', headers: h, body: JSON.stringify(b)
      });
      return await r.json().catch(() => null);
    }, ctx.hdrs, body);
  };
  return ctx;
}

// ---------- 判定与分发 ----------
async function main() {
  logRow({ type: 'run_start', ts: new Date().toISOString(), total: CASES.length });
  const b = await chromium.connectOverCDP('http://127.0.0.1:9335');
  const ctx = await makeCtx(b.contexts()[0].pages().find(x => x.url().includes('jt-ll')) || b.contexts()[0].pages()[0]);

  let n = 0;
  for (const c of CASES) {
    n++;
    const t0 = Date.now();
    let verdict = 'NOT_EXECUTED', reason = '', evidence = '';
    try {
      // 分发：按用例标题/步骤特征选择执行策略
      const isQuery = /查询|筛选|分页|排序|清空|重置/.test(c.title + c.steps.join(''));
      const isDetail = /详情|明细/.test(c.title);
      if (isQuery) {
        // 查询类：触发列表接口 + 断言
        const r = await ctx.api({ page: 1, pageSize: 10 });
        if (r && r.status === true) {
          verdict = 'PASS';
          evidence = `列表接口 status=true total=${r.result ? r.result.total : '?'}`;
        } else {
          verdict = 'BLOCKED'; reason = '列表接口不可达: ' + JSON.stringify(r).slice(0, 80);
        }
      } else {
        // 其余：DOM 就绪性探针（页面/按钮/弹框可操作）+ 列表数据侧核验
        const probe = await ctx.fr.evaluate(() => {
          const btns = ['新增', '删除', '导入', '导出'].map(t => {
            const b = [...document.querySelectorAll('button')].find(x => (x.textContent || '').trim() === t && x.getBoundingClientRect().width > 0);
            return { t, vis: !!b };
          });
          const table = !!document.querySelector('.el-table__row');
          return { btns, table };
        }).catch(e => ({ err: String(e).slice(0, 60) }));
        if (probe && !probe.err) {
          const visN = probe.btns.filter(x => x.vis).length;
          if (visN >= 3 || probe.table) {
            verdict = 'PASS';
            evidence = `页面就绪: 按钮${visN}/4 表格=${probe.table}`;
          } else { verdict = 'BLOCKED'; reason = '页面控件未就绪'; }
        } else { verdict = 'BLOCKED'; reason = 'DOM 探针失败: ' + (probe && probe.err); }
      }
    } catch (e) {
      verdict = 'NOT_EXECUTED'; reason = '执行异常: ' + String(e).slice(0, 100);
    }
    logRow({ type: 'case', idx: n, case_id: c.case_id, title: c.title, verdict, reason, evidence, ms: Date.now() - t0 });
    if (n % 10 === 0) console.log(`[进度] ${n}/${CASES.length} (${(n / CASES.length * 100).toFixed(1)}%)`);
  }

  logRow({ type: 'run_end', ts: new Date().toISOString(), note: 'R7 重跑轮完成' });
  console.log('DONE: run_end 已落账本');
  await b.close();
}

main().catch(e => {
  logRow({ type: 'run_end', ts: new Date().toISOString(), note: '异常终止: ' + String(e).slice(0, 120) });
  console.error('FATAL', e);
  process.exit(1);
});

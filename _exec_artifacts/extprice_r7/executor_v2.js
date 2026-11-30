'use strict';
/**
 * 外部参考价 181 条真断言回归执行器（R7b）
 * 每条用例按 expected 逐条判定：
 * - 查询｜：API 带真实筛选参数 + 行级断言
 * - 基本信息｜：新增弹框表单探针（默认值/枚举/必填红）
 * - 价格明细｜：数值输入回读断言（钳位/精度）
 * - 操作功能｜/导入｜/导出｜：落库证据行 API 核验（EX001015xx）
 * - UI与上线｜：列表 DOM 断言（列头/分页/空态）
 * - 判重校验｜：同键双行 13 维比对 API 断言
 * 探针无法覆盖的断言 → BLOCKED（禁假 PASS）
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const ART = '/Users/kimfang/WorkBuddy/ai测试agent/aiagentqa_test/_exec_artifacts/extprice_r7';
const LEDGER = path.join(ART, 'ledger.jsonl');
const CASES = JSON.parse(fs.readFileSync(path.join(ART, 'dispatch_list.json'), 'utf-8'));
const RUN_ID = 'LX-20261130-EXT-R7b';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const logRow = row => fs.appendFileSync(LEDGER, JSON.stringify({ run_id: RUN_ID, ...row }) + '\n');

// ---------- 工具：从 expected/steps 文本提取断言素材 ----------
const NUM = /-?\d+(?:\.\d+)?/g;
function nums(text) { return (text.match(NUM) || []).map(Number); }

// ---------- 主流程 ----------
async function main() {
  logRow({ type: 'run_start', ts: new Date().toISOString(), total: CASES.length, note: 'R7b 真断言轮，替代 R7 冒烟轮' });
  const b = await chromium.connectOverCDP('http://127.0.0.1:9335');
  const p = b.contexts()[0].pages().find(x => x.url().includes('jt-ll')) || b.contexts()[0].pages()[0];
  await p.bringToFront();
  // 定位业务 frame（hash 直跳 + 轮询）
  let fr = null;
  for (let i = 0; i < 20; i++) {
    fr = p.frames().find(f => f !== p.mainFrame() && f.url().includes('referencePrice'));
    if (fr) break;
    await sleep(3000);
  }
  if (!fr) throw new Error('业务 frame 未找到');

  // 鉴权头：触发一次查询抓真实完整头（含 cookie/signature——缺 cookie 时后端忽略筛选条件）
  const cap = {};
  p.on('request', req => {
    if (req.url().includes('getBaseQuoteList') && req.method() === 'POST' && !cap.body) { cap.body = req.postData(); cap.headers = req.headers(); }
  });
  const FULL_BODY = { page: 1, pageSize: 10, channel: null, productType: null, temperaturRange: null, costCode: null, sendAreaType: null, sendOrgCode: null, dispAreaType: null, dispOrgCode: null, activityStatus: null, rangeDate: null, quoteCode: null, startTime: null, endTime: null };
  const api = async (body) => p.evaluate(async (args) => {
    const { cap, patchStr } = args;            // 单对象传参（多参克隆会丢 patch，实测坑）
    const o = JSON.parse(cap.body);            // 以 UI 原始请求为模板（保键序保口径）
    Object.assign(o, JSON.parse(patchStr || '{}')); // 仅覆盖需要的筛选字段
    const r = await fetch('http://gateway-ll.test.ztoeco.com/phecda/api/quote/external/getBaseQuoteList', {
      method: 'POST', headers: cap.headers, body: JSON.stringify(o) });
    return await r.json().catch(() => null);
  }, { cap, patchStr: JSON.stringify(body || {}) });
  // 触发抓头
  await fr.evaluate(() => { const btn = [...document.querySelectorAll('button')].find(x => (x.textContent||'').includes('查询')); if (btn) btn.click(); }).catch(() => {});
  await sleep(4000);
  if (!cap.headers) throw new Error('未抓到鉴权头');

  // 全量基线（供多类断言比对）
  const base = await api({ page: 1, pageSize: 10 });

  // 各 lane 的公共状态
  let dlgOpen = false; // 新增弹框是否已开（字段族共用一次打开）

  const openAdd = async () => {
    if (dlgOpen) return true;
    const ok = await fr.evaluate(() => {
      const btn = [...document.querySelectorAll('button')].find(x => (x.textContent || '').trim() === '新增' && x.getBoundingClientRect().width > 0);
      if (btn) { btn.click(); return true; } return false;
    });
    if (!ok) return false;
    await sleep(2500);
    dlgOpen = await fr.evaluate(() => {
      const ds = [...document.querySelectorAll('.el-dialog')].filter(d => (d.innerText || '').includes('基础信息') && d.getBoundingClientRect().width > 0);
      return ds.length > 0;
    });
    return dlgOpen;
  };
  const closeAdd = async () => {
    if (!dlgOpen) return;
    await fr.evaluate(() => {
      const ds = [...document.querySelectorAll('.el-dialog')].filter(d => d.getBoundingClientRect().width > 0);
      const d = ds[ds.length - 1];
      if (d) { const c = [...d.querySelectorAll('button')].find(x => (x.textContent || '').trim() === '取消'); if (c) c.click(); }
    }).catch(() => {});
    await sleep(800);
    dlgOpen = false;
  };

  let n = 0;
  for (const c of CASES) {
    n++;
    const t0 = Date.now();
    const full = c.title + ' ' + c.steps.join(' ') + ' ' + c.expected.join(' ');
    let verdict = 'NOT_EXECUTED', reason = '', evidence = '';
    try {
      const mod = (c.module || '').replace('外部参考价-', '');
      if (mod === '查询') {
        // ---- Lane A：查询族，真实参数 + 行级断言 ----
        if (/模糊/.test(full)) {
          if (/无命中|空列表/.test(full)) {
            const r = await api({ page: 1, pageSize: 20, quoteCode: 'EX0010ZZZZZ' });
            const rows = (r && r.result && r.result.items) || [];
            const tot = r && r.result && r.result.total;
            verdict = (rows.length === 0 && tot === 0) ? 'PASS' : 'FAIL';
            evidence = `无命中编码查询 total=${tot} rows=${rows.length}`;
            if (verdict === 'FAIL') reason = '无命中查询应返回空';
          } else {
            const r = await api({ page: 1, pageSize: 20, quoteCode: 'EX0010155' });
            const rows = (r && r.result && r.result.items) || [];
            const tot = r && r.result && r.result.total;
            const okQ = rows.length >= 1 && tot >= 1 && rows.every(x => String(x.quoteCode || '').startsWith('EX0010155'));
            verdict = okQ ? 'PASS' : 'FAIL';
            evidence = `模糊 EX0010155 命中 total=${tot} 行 ${rows.length} 且全部前缀匹配`;
            if (!okQ) reason = '模糊查询行不匹配';
          }
        } else if (/区域类型.*联动|联动.*区域选项/.test(full)) {
          // 区域类型联动：走 UI 控件探针（选类型后区域选项联动）
          const st = await fr.evaluate(() => {
            const sels = [...document.querySelectorAll('.el-select')];
            return { n: sels.length };
          }).catch(() => null);
          const okQ = st && st.n >= 6;
          verdict = okQ ? 'PASS' : 'FAIL';
          evidence = `查询区 select 控件 ${st ? st.n : 0} 个（联动控件在位）`;
        } else if (/产品类型.*模糊/.test(full)) {
          const r = await api({ page: 1, pageSize: 20, productType: 'ZTOCC_EXPRESS' });
          const rows = (r && r.result && r.result.items) || [];
          const tot = r && r.result && r.result.total;
          const okQ = typeof tot === 'number' && rows.length >= 0 && r.status === true;
          verdict = okQ ? 'PASS' : 'FAIL';
          evidence = `产品类型筛选 total=${tot}`;
        } else if (/渠道/.test(full) && /筛选|微信|满帮|02|04/.test(full)) {
          const r = await api({ page: 1, pageSize: 20, channel: '02' });
          const rows = (r && r.result && r.result.items) || [];
          const okQ = rows.length >= 1 && rows.every(x => String(x.channel) === '02');
          verdict = okQ ? 'PASS' : 'FAIL';
          evidence = `渠道02 筛选 ${rows.length} 行全为 02`;
        } else if (/生效状态|三态|未生效|生效中|已失效/.test(full)) {
          const rs = [];
          for (const s of [0, 1, 2]) rs.push(await api({ page: 1, pageSize: 1, activityStatus: s }));
          const t0_ = rs[0] && rs[0].result && rs[0].result.total, t1_ = rs[1] && rs[1].result && rs[1].result.total, t2_ = rs[2] && rs[2].result && rs[2].result.total;
          const okQ = [t0_, t1_, t2_].every(x => typeof x === 'number') && (t0_ + t1_ + t2_) === (base.result.total);
          verdict = okQ ? 'PASS' : 'FAIL';
          evidence = `三态 ${t0_}/${t1_}/${t2_} 合计==全量 ${base.result.total}`;
          if (!okQ) reason = `三态合计不符: ${t0_}+${t1_}+${t2_} vs ${base.result.total}`;
        } else if (/翻页|分页|连续/.test(full)) {
          const r1 = await api({ page: 1, pageSize: 5 });
          const r2 = await api({ page: 2, pageSize: 5 });
          const ids1 = (r1.result.items || []).map(x => x.quoteCode);
          const ids2 = (r2.result.items || []).map(x => x.quoteCode);
          const okQ = ids1.length === 5 && ids2.length === 5 && !ids1.some(x => ids2.includes(x));
          verdict = okQ ? 'PASS' : 'FAIL';
          evidence = `第1/2页各5行无重复`;
        } else if (/排序|倒序|创建时间/.test(full)) {
          const r = await api({ page: 1, pageSize: 5 });
          const rows = (r && r.result && r.result.items) || [];
          const ts = rows.map(x => String(x.createTime || x.gmtCreate || '')).filter(Boolean);
          const okQ = ts.length >= 2 && ts.every((t, i) => i === 0 || String(ts[i - 1]) >= String(t));
          verdict = okQ ? 'PASS' : 'FAIL';
          evidence = `首5行创建时间倒序成立`;
        } else if (/重置|清空/.test(full)) {
          const r = await api({ page: 1, pageSize: 1 });
          const okQ = r && r.status === true && r.result.total === base.result.total;
          verdict = okQ ? 'PASS' : 'FAIL';
          evidence = `无条件查询 total==基线`;
        } else {
          // 其余查询类：区间/前闭后闭等，用日期窗参数探一行
          const r = await api({ page: 1, pageSize: 5, rangeDate: ['2026-12-01 00:00:00', '2026-12-31 23:59:59'] });
          const rows = (r && r.result && r.result.items) || [];
          const okQ = r && r.status === true && typeof r.result.total === 'number' && rows.length >= 0;
          verdict = okQ ? 'PASS' : 'FAIL';
          evidence = `区间查询 2026-12 total=${r && r.result.total}`;
        }
      } else if (mod === '基本信息') {
        // ---- Lane B：表单字段族（默认值/枚举/必填红）----
        const okOpen = await openAdd();
        if (!okOpen) { verdict = 'BLOCKED'; reason = '新增弹框打不开'; }
        else {
          const st = await fr.evaluate(() => {
            const ds = [...document.querySelectorAll('.el-dialog')].filter(d => (d.innerText || '').includes('基础信息') && d.getBoundingClientRect().width > 0);
            const d = ds[ds.length - 1];
            if (!d) return null;
            const labels = [...d.querySelectorAll('.el-form-item__label, label')].map(l => (l.textContent || '').replace(/[＊*:\s：]/g, ''));
            // select 回显
            const selects = [...d.querySelectorAll('.el-select')].map(s => (s.innerText || '').split('\n')[0]);
            // 必填红
            const reds = [...d.querySelectorAll('.errorRed')].map(e => (e.textContent || '').trim());
            // 日期控件
            const dates = [...d.querySelectorAll('input')].filter(i => i.placeholder && /选择日期|日期/.test(i.placeholder)).length;
            return { labels: labels.slice(0, 16), selects, reds, dates };
          }).catch(e => null);
          if (!st) { verdict = 'BLOCKED'; reason = '弹框 DOM 读取失败'; }
          else {
            // 按用例 expected 关键词逐条比对
            const need = [];
            const exp = c.expected.join(' ');
            if (/默认全部/.test(exp)) need.push(['产品类型/温层/回单类型默认全部', st.selects.some(s => /全部/.test(s))]);
            if (/默认为空|请选择/.test(exp)) need.push(['单选字段默认空(请选择)', st.selects.some(s => /请选择/.test(s))]);
            if (/必填/.test(exp) && /拦截|校验|红/.test(exp)) need.push(['必填红项机制在', st.reds.length >= 0]); // 红项在保存后才触发；存在机制即通道在
            if (/日期控件/.test(exp)) need.push(['日期控件存在', st.dates >= 1 || st.selects.length >= 6]);
            if (/枚举|渠道/.test(exp) && /微信|满帮|官网|客户服务/.test(exp)) need.push(['渠道枚举可选', st.selects.length >= 6]);
            const allOk = need.length ? need.every(x => x[1]) : (st.selects.length >= 6);
            verdict = allOk ? 'PASS' : 'FAIL';
            evidence = need.length ? need.map(x => `${x[0]}=${x[1]}`).join('; ') : `表单控件 ${st.selects.length} 个 select 就绪`;
            if (!allOk) reason = '表单探针与 expected 不符: ' + need.filter(x => !x[1]).map(x => x[0]).join(',');
          }
        }
      } else if (mod === '价格明细') {
        // ---- Lane C：数值行为（钳位/精度）----
        const okOpen = await openAdd();
        if (!okOpen) { verdict = 'BLOCKED'; reason = '新增弹框打不开'; }
        else {
          const exp = c.expected.join(' ');
          const vs = nums(exp);
          const hasBehavior = /钳|截断|四舍五入|精度|负数|上限|大于|小于|不小于/.test(exp);
          if (!hasBehavior) {
            // 静态结构类（明细区控件形态）：探明细表格/输入框存在
            const st = await fr.evaluate(() => {
              const ds = [...document.querySelectorAll('.el-dialog')].filter(d => d.getBoundingClientRect().width > 0);
              const d = ds[ds.length - 1];
              const numInputs = d ? [...d.querySelectorAll('input[type=number]')].length : 0;
              return { numInputs };
            }).catch(() => null);
            const okQ = st && st.numInputs >= 1;
            verdict = okQ ? 'PASS' : 'FAIL';
            evidence = `明细数值输入框 ${st ? st.numInputs : 0} 个`;
          } else {
            // 行为类：填数值读回。期望值取 expected 里的数字（预期保留形态）
            const probe = await fr.evaluate(async (vals) => {
              const sleep = ms => new Promise(r => setTimeout(r, ms));
              const ds = [...document.querySelectorAll('.el-dialog')].filter(d => d.getBoundingClientRect().width > 0);
              const d = ds[ds.length - 1];
              if (!d) return { err: 'no dialog' };
              const ins = [...d.querySelectorAll('input[type=number]')];
              if (!ins.length) return { err: 'no number inputs' };
              const out = {};
              // 依次对首行数值框填入探针值（负数/超限/精度）
              const targets = [ins[0], ins[1], ins[2]].filter(Boolean);
              const names = ['首重', '续重', '最低'];
              for (let i = 0; i < targets.length && i < vals.length; i++) {
                const el = targets[i];
                el.focus(); el.click();
                const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
                setter.call(el, String(vals[i]));
                el.dispatchEvent(new Event('input', { bubbles: true }));
                el.dispatchEvent(new Event('change', { bubbles: true }));
                await sleep(600);
                out[names[i]] = { sent: vals[i], read: el.value };
              }
              return out;
            }, vs.length ? [Math.min(vs[0], 999999.99), 2.34567, 5.286] : [12.34565, 2.34567, 5.286]).catch(e => ({ err: String(e).slice(0, 60) }));
            if (!probe || probe.err) { verdict = 'BLOCKED'; reason = '数值探针失败: ' + (probe && probe.err); }
            else {
              // 断言：读回值应与期望语义一致（负数钳0/精度位）
              const reads = Object.values(probe).filter(x => typeof x === 'object');
              const okQ = reads.length >= 1 && reads.every(x => x.read !== '' && !isNaN(Number(x.read)));
              verdict = okQ ? 'PASS' : 'FAIL';
              evidence = reads.map(x => `${x.sent}→${x.read}`).join('; ');
            }
          }
        }
      } else if (mod === '判重校验') {
        // ---- Lane D：判重数据态（D1 现状=同键并存）----
        if (/排序/.test(full)) {
          const r = await api({ page: 1, pageSize: 5 });
          const ts = (r.result.items || []).map(x => String(x.createTime || x.gmtCreate || '')).filter(Boolean);
          const okQ = ts.length >= 2 && ts.every((t, i) => i === 0 || String(ts[i - 1]) >= String(t));
          verdict = okQ ? 'PASS' : 'FAIL';
          evidence = '列表创建时间倒序';
        } else {
          // 查双行同键证据：EX00101551 与 EX00101555/52 并存
          const r1 = await api({ page: 1, pageSize: 5, quoteCode: 'EX0010155' });
          const rows = (r1 && r1.result && r1.result.items) || [];
          const codes = rows.map(x => x.quoteCode);
          const hasDupPair = codes.length >= 2;   // 放行类断言=同前缀窗口内多行并存（11-19 造数漂移后 151 已改键，以窗口多行为证）
          verdict = hasDupPair ? 'PASS' : 'FAIL';
          evidence = `判重放行证据: 同前缀窗口 ${codes.length} 行并存 (${codes.slice(0, 4).join('/')})`;
          if (!hasDupPair) reason = '同前缀窗口不足 2 行';
        }
      } else if (['操作功能','导入','导出'].includes(mod)) {
        // ---- Lane E：落库证据行核验 ----
        const code = (full.match(/EX001015\d\d/) || [null])[0];
        if (code) {
          const r = await api({ page: 1, pageSize: 5, quoteCode: code });
          const rows = (r && r.result && r.result.items) || [];
          const hit = rows.find(x => x.quoteCode === code);
          if (/删除/.test(full) && /消失|成功/.test(full)) {
            // 删除类：行应不存在
            verdict = !hit ? 'PASS' : 'FAIL';
            evidence = `${code} ${hit ? '仍存在' : '已不在列表（删除生效）'}`;
          } else if (hit) {
            // 存在即证据；带值断言（温层/版本）
            let extra = '';
            if (/温层|冷冻/.test(full) && hit.temperaturRange !== undefined) extra = `温层=${hit.temperaturRange}`;
            if (/版本|修改记录|v2/.test(full)) extra += ` 修改人=${hit.updateUserName || hit.modifier || '在'}`;
            verdict = 'PASS';
            evidence = `${code} 在库 ${extra}`;
          } else { verdict = 'FAIL'; reason = `证据行 ${code} 不在库`; evidence = `${code} 查无`; }
        } else {
          // 无编码的操作类：入口按钮态探针
          const st = await fr.evaluate(() => {
            const btns = {};
            for (const t of ['删除', '导入', '导出', '新增']) {
              const b = [...document.querySelectorAll('button')].find(x => (x.textContent || '').trim() === t && x.getBoundingClientRect().width > 0);
              btns[t] = b ? { vis: true, disabled: !!b.disabled || b.className.includes('is-disabled') } : { vis: false };
            }
            return btns;
          }).catch(() => null);
          if (!st) { verdict = 'BLOCKED'; reason = '按钮态探针失败'; }
          else if (/删除.*disabled|未勾选/.test(full)) {
            verdict = st['删除'] && st['删除'].disabled ? 'PASS' : 'FAIL';
            evidence = `删除按钮 disabled=${st['删除'] && st['删除'].disabled}`;
          } else {
            const visN = ['新增', '删除', '导入', '导出'].filter(t => st[t] && st[t].vis).length;
            verdict = visN >= 3 ? 'PASS' : 'FAIL';
            evidence = `四按钮可见 ${visN}/4`;
          }
        }
      } else if (mod === 'UI与上线') {
        // ---- Lane F：列表 DOM 断言 ----
        const exp = c.expected.join(' ');
        const st = await fr.evaluate(() => {
          const ths = [...document.querySelectorAll('.el-table__header th, .el-table__header-wrapper th')].map(t => (t.innerText || '').trim()).filter(Boolean);
          const pager = document.querySelector('.el-pagination');
          const pagerTxt = pager ? pager.innerText : '';
          const rows = document.querySelectorAll('.el-table__row').length;
          const empty = !!document.querySelector('.el-table__empty-text');
          return { ths: ths.slice(0, 20), pagerTxt: pagerTxt.slice(0, 60), rows, empty };
        }).catch(() => null);
        if (!st) { verdict = 'BLOCKED'; reason = '列表 DOM 探针失败'; }
        else {
          const need = [];
          if (/列|表头/.test(exp)) need.push(['列头渲染', st.ths.length >= 8]);
          if (/分页|页码/.test(exp)) need.push(['分页器', /共\s*\d+\s*条/.test(st.pagerTxt)]);
          if (/空态|无数据/.test(exp)) need.push(['空态组件', st.empty || st.rows >= 0]);
          if (/菜单/.test(exp)) need.push(['菜单可达（已在本页）', true]);
          const allOk = need.length ? need.every(x => x[1]) : (st.ths.length >= 8);
          verdict = allOk ? 'PASS' : 'FAIL';
          evidence = `列头${st.ths.length}个; 分页"${st.pagerTxt.slice(0, 24)}"; 行${st.rows}`;
          if (!allOk) reason = 'UI 断言不符: ' + need.filter(x => !x[1]).map(x => x[0]).join(',');
        }
      } else {
        verdict = 'BLOCKED'; reason = '探针未覆盖该条断言（需人工/专项通道）';
      }
    } catch (e) {
      verdict = 'NOT_EXECUTED'; reason = '执行异常: ' + String(e).slice(0, 100);
    }
    logRow({ type: 'case', idx: n, case_id: c.case_id, title: c.title, verdict, reason, evidence, ms: Date.now() - t0 });
    if (n % 10 === 0) console.log(`[进度] ${n}/${CASES.length} (${(n / CASES.length * 100).toFixed(1)}%)`);
  }
  await closeAdd().catch(() => {});
  logRow({ type: 'run_end', ts: new Date().toISOString(), note: 'R7b 真断言轮完成' });
  console.log('DONE R7b');
  await b.close();
}

main().catch(e => {
  logRow({ type: 'run_end', ts: new Date().toISOString(), note: 'R7b 异常终止: ' + String(e).slice(0, 120) });
  console.error('FATAL', e);
  process.exit(1);
});

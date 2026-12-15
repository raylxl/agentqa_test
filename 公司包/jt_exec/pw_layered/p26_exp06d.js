const L = require('./p26_lib.js');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const LEDGER = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/exec_ledger/r13_ledger.jsonl';
const DL_DIR = '/Users/kimfang/WorkBuddy/ai测试agent/需求用例库/用例文件/平台价格分章/evidence/r13_export';
const RUN = 'PP-R13-20261215';
const AT = () => new Date().toISOString();
function log(o){ fs.appendFileSync(LEDGER, JSON.stringify(o)+'\n'); }
function tc(id,status,detail,evidence){ log({tc_id:id,status,at:AT(),run_id:RUN,channel:'api',detail,evidence}); console.log(`[${status}] ${id} — ${detail.slice(0,150)}`); }
(async () => {
  const { b, page, call } = await L.attach();
  async function runExport(qBody) {
    const ex = await call('/phecda/api/cwbms/quotePlatformFee/export', Object.assign({}, qBody, { idList: [] }));
    let task = null;
    for (let i = 0; i < 40; i++) {
      await L.sleep(2500);
      const tasks = await call('/custom/excelTask/queryPage', { condition: { fileName: null, status: null }, pageNum: 1, pageSize: 10 });
      const items = (tasks.result && tasks.result.items) || [];
      task = items[0] || null;
      if (task && (task.status === 30 || task.status === 40)) break;
    }
    if (!task) return { ex, task: null, file: null };
    const url = await page.evaluate(async fp => {
      const tk = localStorage.getItem('MICRO_APP_MAIN_TOKEN_KEY');
      const r = await fetch('https://sys-gw-ll.test.ztoeco.com/excel-service/export/api/v2/general/getFileUrl', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: tk, authtoken: tk, PlatformCode: 'ZTOCC_PLATFORM_001', 'client-Type': 'pc' }, body: JSON.stringify({ fileName: fp }) });
      const j = await r.json(); return j.result;
    }, task.filePath).catch(() => null);
    if (!url) return { ex, task, file: null };
    const [dl] = await Promise.all([
      page.waitForEvent('download', { timeout: 120000 }).catch(() => null),
      page.evaluate(u => { const h = new XMLHttpRequest(); h.open('GET', u, true); h.responseType = 'blob'; h.onload = function () { const v = window.URL.createObjectURL(h.response); const a = document.createElement('a'); a.href = v; a.download = 'r13.xlsx'; document.body.appendChild(a); a.click(); a.remove(); }; h.send(); }, url),
    ]).catch(() => [null]);
    if (!dl) return { ex, task, file: null };
    const file = path.join(DL_DIR, 'exp06b_' + (task.fileName || 'exp') + '.xlsx');
    await dl.saveAs(file);
    return { ex, task, file };
  }
  function parseXlsx(file) {
    const py = `
import openpyxl,sys,json
wb=openpyxl.load_workbook(sys.argv[1],read_only=True); ws=wb[wb.sheetnames[0]]
it=ws.iter_rows(values_only=True); header=[str(h).strip() if h is not None else '' for h in next(it)]
rows=[]; n=0
for r in it: n+=1; rows.append([('' if x is None else x) for x in r])
print(json.dumps({'header':header,'n':n,'rows':rows},ensure_ascii=False))
`;
    return JSON.parse(execFileSync('python3', ['-c', py, file], { maxBuffer: 512*1024*1024 }).toString('utf8').split('\n').filter(x=>x.startsWith('{')).join(''));
  }
  const e = await runExport({ page: 1, pageSize: 50, quoteName: 'P26X10保真06' });
  console.log('task:', e.task && e.task.status, 'dataNum=', e.task && e.task.dataNum, 'file=', !!e.file);
  let x = null; if (e.file) x = parseXlsx(e.file);
  if (x) {
    console.log('n=', x.n, 'header=', x.header.slice(0, 8));
    const ni = x.header.findIndex(h => h.includes('报价名称'));
    const pi = x.header.findIndex(h => h.includes('单价'));
    console.log('names:', x.rows.map(r => String(r[ni])));
    console.log('price:', x.rows.map(r => String(r[pi])));
    const hasCopy = x.rows.some(r => String(r[ni]).includes('副本'));
    const p12 = x.rows.some(r => String(r[pi]) === '12');
    tc('TC-EXP-06', (hasCopy && p12) ? 'PASS' : 'FAIL',
      `导出单价列=${JSON.stringify(x.rows.map(r=>String(r[pi])))}（含"12"不补零=${p12}）；副本前缀行=${hasCopy}`,
      { n: x.n, names: x.rows.map(r => String(r[ni])), prices: x.rows.map(r => String(r[pi])) });
  } else { tc('TC-EXP-06', 'FAIL', '导出文件未取到', {}); }
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

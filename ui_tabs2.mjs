import { connect, qframe, clickTab } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);
const names = ['存储费','操作/分拣','包装服务费','装卸/出入库','拦截费'];
for (const name of names) {
  await clickTab(qf, name);
  await qf.waitForTimeout(1500);
  const r = await qf.evaluate(()=>{
    // 取当前激活的 tab-pane
    const pane = document.querySelector('.el-tabs__content .el-tab-pane:not([style*="display: none"])') 
              || document.querySelector('.el-tab-pane');
    const body = pane ? pane.querySelector('.el-table__body-wrapper tbody') : null;
    const trs = body ? Array.from(body.querySelectorAll('tr')) : [];
    const rows = trs.map(tr=>tr.innerText.replace(/\s+/g,' ').slice(0,140));
    const hdr = pane ? pane.querySelector('.el-table__header-wrapper thead') : null;
    const ths = hdr ? Array.from(hdr.querySelectorAll('th')).map(e=>e.innerText.trim()).filter(Boolean) : [];
    const total = (pane ? pane.innerText.match(/共\s*(\d+)\s*条/) : null);
    return {n: trs.length, first2: rows.slice(0,2), ths, total: total?total[0]:''};
  });
  console.log('=== '+name);
  console.log(' THS:', JSON.stringify(r.ths));
  console.log(' ROWS:', r.n, '| total:', r.total);
  console.log(' R0:', r.first2[0]);
  console.log(' R1:', r.first2[1]);
}
await b.close();

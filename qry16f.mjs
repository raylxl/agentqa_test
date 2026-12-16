import { biz } from './biz_ui.mjs';
import { readTable, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
const t = await readTable(qf);
// 行内单元格去掉复选框列后对齐表头
const rows = t.rows.map(r=>{ const cells=r.slice(); if(cells[1]==='') cells.splice(1,1); return cells; });
const iC = t.ths.indexOf('创建时间');
console.log('aligned createTimes:', JSON.stringify(rows.map(r=>r[iC])));
console.log('codes:', JSON.stringify(rows.map(r=>r[t.ths.indexOf('报价编码')])));
console.log('row0len', t.rows[0].length, 'thslen', t.ths.length);
await b.close();

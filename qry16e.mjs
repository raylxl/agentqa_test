import { biz, clickTabJS } from './biz_ui.mjs';
import { readTable, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
await clickBtn(qf,'重置'); await qf.waitForTimeout(500); await clickQuery(qf);
const t = await readTable(qf);
console.log('ths', JSON.stringify(t.ths));
console.log('row0', JSON.stringify(t.rows[0]));
await b.close();

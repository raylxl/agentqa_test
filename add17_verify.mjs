import { biz } from './biz_ui.mjs';
import { readTable, setQuery, clickQuery, clickBtn } from './qry_lib.mjs';
const {b,qf} = await biz();
await clickBtn(qf,'重置'); await qf.waitForTimeout(400);
await setQuery(qf,'quoteName','包装_包材_0125');
await clickQuery(qf);
const t=await readTable(qf);
console.log('命中:', t.rows.length, JSON.stringify(t.rows.map(r=>r.join('|')).slice(0,2)));
await b.close();

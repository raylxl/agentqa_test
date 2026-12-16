import { biz } from './biz_ui.mjs';
import { readTable } from './qry_lib.mjs';
const {b,p,qf} = await biz();
console.log('url=', p.url());
console.log('frames=', p.frames().map(f=>f.url().slice(0,90)));
if(!qf){ console.log('NO QF'); process.exit(0); }
const h = await qf.evaluate(()=>document.body.getBoundingClientRect().height);
console.log('height=', h);
const t = await readTable(qf);
console.log('total=', t.total, 'rows=', t.rows.length);
console.log('ths=', JSON.stringify(t.ths));
console.log('row1=', JSON.stringify(t.rows[0]));
await b.close();

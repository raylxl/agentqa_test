import { biz } from './biz_ui.mjs';
const {b,p} = await biz();
const reqs=[];
p.on('request', r=>{ if(r.url().includes('import')||r.url().includes('Import')) reqs.push(r.method()+' '+r.url().slice(0,150)); });
// 打开拦截：点击导入按钮 -> 文件 -> 确定
const f = p.frames().find(x=>x.url().startsWith('http://jt-ll.test.ztoeco.com/#/warehouse-menu/quote/warehouseOperationPrice'));
console.log('f?', !!f);
await b.close();

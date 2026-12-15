const L = require('./p26_lib.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const { b, page } = await L.attach();
  const reqls = [];
  page.on('request', r => { if (/quotePlatformFee|addOrUpdate/i.test(r.url())) reqls.push(r.method() + ' ' + r.url().replace('http://gateway-ll.test.ztoeco.com', '') + ' | ' + (r.postData() || '').slice(0, 400)); });
  const f0 = page.frames().find(f => f.url().includes('platformPrice')) || page.frames()[0];
  // 弹框内：特殊属性 select 是弹框里第几个 select
  const sels = await f0.evaluate(() => {
    const dlg = Array.from(document.querySelectorAll('.el-dialog')).find(d => d.offsetParent !== null && (d.querySelector('.el-dialog__title')||{}).innerText.includes('复制'));
    if (!dlg) return 'no-dlg';
    const ss = Array.from(dlg.querySelectorAll('.el-select')).map((s,i) => ({i, txt: s.innerText.slice(0,30), cls: s.className.slice(0,60)}));
    const inputs = Array.from(dlg.querySelectorAll('input')).map((x,i)=>({i, v: x.value, ph: x.placeholder, type: x.type, cls: (x.className||'').slice(0,40)}));
    return { sels: ss, inputs };
  });
  console.log('DLG CTRLS:', JSON.stringify(sels).slice(0, 1200));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

const L = require('./p26_lib.js');
(async () => {
  const { b, page, call } = await L.attach();
  // 抓所有 XHR 找角标来源
  const reqs=[];
  page.on('response', async res => {
    const u=res.url();
    if (/phecda|api/.test(u) && /quotePlatformFee/.test(u)) {
      reqs.push(res.request().method()+' '+u.split('/').pop());
    }
  });
  await page.reload({waitUntil:'domcontentloaded', timeout:60000}).catch(()=>{});
  await new Promise(r=>setTimeout(r,12000));
  console.log('quotePlatformFee 请求:', [...new Set(reqs)].join('\n  '));
  await b.close();
})().catch(e=>{console.error('ERR',e.message);process.exit(1);});

const L = require('./p26_lib.js');
(async () => {
  const { b, page, call } = await L.attach();
  // 抓 getMarksCount 的请求体
  const caps=[];
  page.on('request', r=>{ if(r.url().includes('getMarksCount')) caps.push(r.postData()); });
  await page.reload({waitUntil:'domcontentloaded', timeout:60000}).catch(()=>{});
  await new Promise(r=>setTimeout(r,12000));
  console.log('getMarksCount req bodies:', JSON.stringify([...new Set(caps)]));
  // 直接调用
  const r = await call('/phecda/api/cwbms/quotePlatformFee/getMarksCount', {});
  console.log('{} =>', JSON.stringify(r).slice(0,300));
  const r2 = await call('/phecda/api/cwbms/quotePlatformFee/getMarksCount', { auditStatus: 1 });
  console.log('{auditStatus:1} =>', JSON.stringify(r2).slice(0,300));
  await b.close();
})().catch(e=>{console.error('ERR',e.message);process.exit(1);});

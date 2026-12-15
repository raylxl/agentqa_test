const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  console.log('92896:', JSON.stringify((await call('/phecda/api/cwbms/quotePlatformFee/getDetail',{id:92896})).data).slice(0,400));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

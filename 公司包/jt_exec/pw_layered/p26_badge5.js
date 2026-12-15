const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  const callM = async (o) => await call('/phecda/api/cwbms/quotePlatformFee/getMarksCount', Object.assign({page:1,pageSize:10}, o));
  console.log('base:', JSON.stringify(await callM({})));
  console.log('audit1:', JSON.stringify(await callM({auditStatus:1})));
  console.log('audit0:', JSON.stringify(await callM({auditStatus:0})));
  console.log('audit2:', JSON.stringify(await callM({auditStatus:2})));
  console.log('costW70:', JSON.stringify(await callM({costCode:'W70'})));
  console.log('name:', JSON.stringify(await callM({quoteName:'P26'})));
  await b.close();
})().catch(e=>{console.error('ERR',e.message);process.exit(1);});

const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  // 看残留非未审核有哪些能删（驳回态/过审态）：delete 是否真的不行
  for (const id of [92896, 92897, 92898, 92899]) {
    const d = await L.del(call, [id]);
    console.log(id, JSON.stringify(d).slice(0, 110));
  }
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

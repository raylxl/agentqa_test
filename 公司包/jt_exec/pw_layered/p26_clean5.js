const L = require('./p26_lib.js');
(async () => {
  const { b, call } = await L.attach();
  // 找出所有 P26 前缀的行 + 状态，看有多少残留
  let all=[];
  for (let p=1;p<=8;p++){
    const q=await L.qry(call,{page:p,pageSize:100,quoteName:'P26'});
    const it=(q.data||{}).items||[];
    if(!it.length) break;
    all=all.concat(it);
  }
  console.log('total P26 rows:',all.length);
  const cnt={};
  for(const x of all) cnt[x.auditStatus]=(cnt[x.auditStatus]||0)+1;
  console.log('by audit:',JSON.stringify(cnt));
  // 尝试删未审核的
  const delIds=all.filter(x=>x.auditStatus===0).map(x=>x.id);
  if(delIds.length){ for(let i=0;i<delIds.length;i+=5) await L.del(call,delIds.slice(i,i+5)); }
  console.log('deleted un-audited:',delIds.length);
  const stay=all.filter(x=>x.auditStatus!==0);
  console.log('stay:',stay.length, stay.slice(0,20).map(x=>x.id+'|a'+x.auditStatus+'|'+x.dateRange).join(' ; '));
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

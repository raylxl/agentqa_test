// zlog_query.js — ZBASE 日志一条命令查询（Chrome 9338，须已登录=zbase-login 前置）
// 用法: node zlog_query.js <应用名> <关键字> [天数，默认1] [环境，默认fatlengliannew测试]
// 流程：主文档 hash 导航到日志页（iframe 重建）→ OOPIF session 进 zlog → 设时间(默认1天)→填词→点搜索→抓结果
// 输出 JSON: {app, kw, days, timeBar, total, sample}
const fs = require("fs");
const path = require("path");
const [, , appArg, kwArg, daysArg, envArg] = process.argv;
if (!appArg || !kwArg) { console.error("用法: node zlog_query.js <应用名> <关键字> [天数=1] [环境=fatlengliannew]；应用名查 app_map.json"); process.exit(1); }
const DAYS = String(daysArg || "1");
const ENV = envArg || "fatlengliannew";
const PORT = process.env.ZBASE_PORT || "9338";
const LOG_URL = `#/user/application/log?appId=${appArg}&env=${ENV}&productCode=prddefhov`;

const pending = new Map(); const targets = []; let idc = 1; let ws;
function send(method, params, sessionId, contextId) {
  return new Promise((res, rej) => {
    const id = idc++; pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params: { ...params, ...(contextId ? { contextId } : {}) }, ...(sessionId ? { sessionId } : {}) }));
  });
}
const ev = (sid, ctx, expression) => send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sid, ctx).then(r => r?.result?.value);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 调试探针（ZLOG_PROBE=1）：只 dump 时间面板的 DOM，不查日志。用于排查"天数不生效"。
const PROBE_EXPR = `
(async()=>{
  const vis=e=>!!(e&&e.offsetParent);
  const out={trigger:null, buttons:[], inputs:[], selects:[], texts:[]};
  const tb=[...document.querySelectorAll('button')].find(b=>vis(b)&&/^Last/.test((b.innerText||'').trim()));
  out.trigger = tb?tb.innerText.trim():null;
  if(tb){tb.click(); await new Promise(r=>setTimeout(r,1000));}
  for(const b of document.querySelectorAll('button')){
    if(!vis(b))continue;
    const t=(b.innerText||'').trim();
    if(t) out.buttons.push({text:t.slice(0,20), cls:(b.className||'').slice(0,40)});
  }
  for(const i of document.querySelectorAll('input')){
    if(!vis(i))continue;
    out.inputs.push({type:i.type, value:i.value, ph:i.placeholder||'', cls:(i.className||'').slice(0,40)});
  }
  for(const s of document.querySelectorAll('select')){
    if(!vis(s))continue;
    out.selects.push({value:s.value, opts:[...s.options].map(o=>o.text.trim()+':'+o.value).slice(0,12)});
  }
  if(out.buttons.length>40) out.buttons=out.buttons.slice(0,40);
  if(out.inputs.length>25) out.inputs=out.inputs.slice(0,25);
  return JSON.stringify(out);
})()`;

// zlog iframe 内执行：设时间(N天)→填词→点搜索→等待→取结果（全 DOM 操作，内嵌态合成事件有效）
const QUERY_EXPR = `
(async()=>{
  const set=(el,v)=>{Object.getOwnPropertyDescriptor(el.tagName==='SELECT'?window.HTMLSelectElement.prototype:window.HTMLInputElement.prototype,'value').set.call(el,v)};
  // ① 时间范围（2026-12-03 修：EUI 按钮文本是 "Last N days"，回显是 "~ N days ago"；
  //   旧代码用 /^Last/ 找触发器、又点触发器关面板 → 面板被 toggle 关闭且值未提交，天数从来没生效）
  let timeBar=''; let daysApplied=null; let panelNumBefore=null, panelNumAfter=null;
  try{
    const vis=e=>!!(e&&e.offsetParent);
    const txtOf=e=>((e&&e.innerText)||'').trim();
    const findTrigger=()=>[...document.querySelectorAll('button')].find(b=>vis(b)&&/^(Last|~)\\s*[\\d.]*\\s*(second|minute|hour|day|week|month)/i.test(txtOf(b)));
    const tb=findTrigger();
    if(tb){tb.click();await new Promise(r=>setTimeout(r,900));
      const num=[...document.querySelectorAll('input[type=number]')].find(vis);
      if(num){panelNumBefore=num.value;
        set(num,'${DAYS}');
        num.dispatchEvent(new Event('input',{bubbles:true}));
        num.dispatchEvent(new Event('change',{bubbles:true}));
        num.dispatchEvent(new Event('blur',{bubbles:true}));
        await new Promise(r=>setTimeout(r,300));
        panelNumAfter=num.value;}
      const sel=[...document.querySelectorAll('select')].find(s=>vis(s)&&[...s.options].some(o=>/Days ago/i.test(o.text)));
      if(sel){const o=[...sel.options].find(o=>/Days ago/i.test(o.text));
        if(o){set(sel,o.value);sel.dispatchEvent(new Event('change',{bubbles:true}));}}
      await new Promise(r=>setTimeout(r,500));
      // 用 Escape 关面板（点触发器会 toggle 关闭且不提交）
      // 关面板后必须确认真的关了：面板开着时点搜索会被吞（结果停留在上一轮窗口）
      const numOpen=()=>[...document.querySelectorAll('input[type=number]')].some(vis);
      for(let k=0;k<4 && numOpen();k++){
        document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',keyCode:27,bubbles:true}));
        await new Promise(r=>setTimeout(r,400));
      }
      if(numOpen()){const anchor=document.querySelector('h1')||document.querySelector('h2')||document.body;
        anchor.click(); await new Promise(r=>setTimeout(r,400));}
      await new Promise(r=>setTimeout(r,400));
    }
    // 回显：从整页文本里取 "Last N days" 或 "~ N days ago"
    const all=[...document.querySelectorAll('button,span,div')].map(txtOf).filter(Boolean);
    const pats=[/^~?\\s*\\d+(\\.\\d+)?\\s*(second|minute|hour|day|week|month)/i, /^Last\\s+\\d+/i];
    const cands=all.filter(x=>x.length<40&&pats.some(p=>p.test(x))).sort((a,b)=>a.length-b.length);
    timeBar=(cands[0]||'').slice(0,40);
    const m=/(\\d+(?:\\.\\d+)?)\\s*(second|minute|hour|day|week|month)/i.exec(timeBar);
    if(m){const n=parseFloat(m[1]);const u=m[2].toLowerCase();
      const hours={second:n/3600,minute:n/60,hour:n,day:n*24,week:n*168,month:n*720}[u];
      daysApplied=Math.round(hours/24*10)/10;
    }
  }catch(e){timeBar='ERR:'+e.message.slice(0,60)}
  if(!timeBar) timeBar='NO_TIMEBAR';
  // ② 填关键字（input+change 双事件——change 才把词写进查询模型，2026-11-17 监听用户操作实证；缺 change=提交空条件全量假查）
  const i=[...document.querySelectorAll('input')].find(e=>e.offsetParent&&e.placeholder==='搜索...');
  if(!i)return JSON.stringify({err:'NO_SEARCH_INPUT'});
  set(i,${JSON.stringify(kwArg)});i.dispatchEvent(new Event('input',{bubbles:true}));
  i.dispatchEvent(new Event('change',{bubbles:true}));
  await new Promise(r=>setTimeout(r,400));
  // ③ 点搜索
  const btn=[...document.querySelectorAll('button')].find(b=>b.offsetParent&&(b.innerText||'').trim()==='搜索');
  if(!btn)return JSON.stringify({err:'NO_SEARCH_BTN'});
  btn.click();
  await new Promise(r=>setTimeout(r,8000));
  // ④ 取结果
  const txt=document.body.innerText;
  let total='0';const k=txt.indexOf('共计');
  if(k>=0){let s='';for(let j=k+2;j<k+30;j++){const c=txt[j];if(/[0-9,]/.test(c))s+=c;else break}if(s)total=s.replace(/,$/,'')}
  return JSON.stringify({timeBar,daysApplied,panelNumBefore,panelNumAfter,total,sample:txt.slice(0,${Number(process.env.ZLOG_SAMPLE || 4000)})});
})()`;

(async () => {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const tab = list.find(t => t.type === "page" && (t.title || "").includes("一体化"));
  if (!tab) { console.error(JSON.stringify({ err: "NO_TAB: 9338 无一体化页签，先跑 zbase-login" })); process.exit(2); }
  ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.addEventListener("message", evd => {
    const m = JSON.parse(evd.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error || m.result?.exceptionDetails ? p.rej(new Error(JSON.stringify(m.error || m.result.exceptionDetails).slice(0, 300))) : p.res(m.result); }
    else if (m.method === "Target.attachedToTarget") { targets.push({ sid: m.params.sessionId, url: m.params.targetInfo.url, ctxId: null }); send("Runtime.enable", {}, m.params.sessionId).catch(() => { }); }
    else if (m.method === "Runtime.executionContextCreated") {
      const c = m.params.context; if (!c.auxData || !c.auxData.isDefault) return;
      const sid = m.sessionId || null;
      const hit = targets.find(x => (x.sid || null) === sid && !x.ctxId);
      if (hit) { hit.ctxId = c.id; if (!hit.url || hit.url === 'about:blank') hit.url = c.origin; }
      else targets.push({ sid, url: c.origin, ctxId: c.id });
    }
  });
  await send("Runtime.enable", {});
  // ① 主文档导航到目标日志页（hash 变化触发 iframe 重建）
  const cur = await ev(null, null, "location.hash");
  if (String(cur) !== LOG_URL) {
    await ev(null, null, `location.hash='${LOG_URL}'; 'nav'`);
    await sleep(6000);
  } else { await sleep(1500); }
  // ② attach OOPIF 找 zlog iframe
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  await sleep(2000);
  const zlog = targets.find(x => String(x.url).includes("zbase-zlog") && x.ctxId);
  if (!zlog) { console.error(JSON.stringify({ err: "NO_ZLOG_IFRAME", targets: targets.map(t => String(t.url).slice(0, 60)) })); process.exit(3); }
  // ③ 查询
  const raw = await ev(zlog.sid, zlog.ctxId, process.env.ZLOG_PROBE === "1" ? PROBE_EXPR : QUERY_EXPR);
  let r; try { r = JSON.parse(raw); } catch { r = { err: "PARSE_FAIL", raw: String(raw).slice(0, 300) }; }
  // 时间窗口自检（2026-12-03 立）：回显天数必须等于请求天数，否则本次结果的窗口是错的
  if (r && !r.err) {
    const want = Number(DAYS);
    r.daysRequested = want;
    r.daysOk = typeof r.daysApplied === "number" && Math.abs(r.daysApplied - want) < 0.6;
    // 平台相对窗口实测上限约 7 天：>7 天返回 0 命中（2026-12-03：10 天→0，7 天→4,559）
    if (Number(DAYS) > 7 && String(r.total).replace(/,/g, "") === "0") {
      console.error("WARN 请求 " + DAYS + " 天但 0 命中：平台相对窗口上限实测约 7 天，超限请分段查询");
    }
    if (!r.daysOk) {
      console.error(`WARN 时间窗口未生效：请求 ${want} 天，回显 ${r.daysApplied ?? "?"}（timeBar=${r.timeBar}）——本次结果只覆盖回显窗口`);
    }
  }
  console.log(JSON.stringify({ app: appArg, kw: kwArg, days: DAYS, env: ENV, ...r }, null, 1));
  ws.close(); process.exit(0);
})().catch(e => { console.error(JSON.stringify({ err: "fatal", msg: e.message.slice(0, 300) })); process.exit(1); });

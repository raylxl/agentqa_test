const { chromium } = require('playwright');
(async () => {
  const b = await chromium.connectOverCDP('http://127.0.0.1:9334', { timeout: 20000 });
  for (const [i, ctx] of b.contexts().entries()) {
    console.log(`ctx${i}: ${ctx.pages().length} 页`);
    for (const p of ctx.pages()) {
      const t = await p.title().catch(() => '?');
      console.log(`   ${p.url().slice(0,110)}  | ${t}`);
    }
  }
  process.exit(0);
})().catch(e => { console.error('ERR', e.message.slice(0,120)); process.exit(1); });

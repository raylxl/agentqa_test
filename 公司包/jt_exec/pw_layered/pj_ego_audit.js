/**
 * pj_ego_audit.js — ego 真浏览器过审：勾选指定行→点审核→确认→验状态
 * 用法：node 运行时替换 TARGET_ID（此处 335020=甲-是-生效中）
 */
const TARGET_ID = '335020';
const task = await taskSpace('派件费R5复跑');
const page = task.page('p1');
// 1. 勾选目标行
const s1 = String(await page.snapshot({ scope: 'full_page' }));
const i = s1.indexOf(TARGET_ID);
if (i < 0) { console.log('目标行不在列表'); process.exit(0); }
const seg = s1.slice(Math.max(0, i - 320), i);
const m = seg.match(/checkbox \[ref=(\d+)\]/);
if (!m) { console.log('行 checkbox 未找到'); process.exit(0); }
console.log('checkbox ref:', m[1]);
await page.click('ref=' + m[1], { label: '勾选目标行', timeout: 8000 });
await page.waitForTimeout(600);
// 2. 点审核（ref=50，先重新确认）
const s1b = String(await page.snapshot());
const bLine = s1b.split('\n').find(l => /button \[ref=(\d+), loc=role:button\[name="审核"\]\]/.test(l));
if (!bLine) { console.log('审核按钮未找到'); process.exit(0); }
const bm = bLine.match(/ref=(\d+)/);
await page.click('ref=' + bm[1], { label: '审核所选', timeout: 8000 });
await page.waitForTimeout(2500);
// 3. 确认框
const s2 = String(await page.snapshot());
const okLine = s2.split('\n').find(l => /button \[ref=\d+/.test(l) && /确认|确定/.test(l));
if (okLine) {
  const om = okLine.match(/ref=(\d+)/);
  console.log('确认框按钮:', okLine.trim().slice(0, 60));
  await page.click('ref=' + om[1], { label: '确认', timeout: 6000 });
  await page.waitForTimeout(2500);
} else { console.log('无确认框'); }
// 4. 重查验状态
await page.click('ref=45', { label: '重新查询', timeout: 6000 }).catch(() => {});
await page.waitForTimeout(3500);
const s3 = String(await page.snapshot({ scope: 'full_page' }));
const j = s3.indexOf(TARGET_ID);
const rowSeg = j < 0 ? '(行不见了——可能已生效被默认过滤)' : s3.slice(j, j + 400).replace(/\n/g, '|');
console.log('审核后行:', rowSeg.slice(0, 300));

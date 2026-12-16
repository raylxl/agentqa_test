import { connect, qframe, clickTab } from './ui_lib.mjs';

export async function fillQueryCard(qf, placeholder, value){
  const inputs = qf.locator(`input[placeholder="${placeholder}"]`);
  return inputs;
}

export async function queryByCode(qf, code){
  // 按报价编码查询：查询区前两个输入框通常是 报价编码/报价名称
  const ins = qf.locator('.el-form input.el-input__inner');
  const n = await ins.count();
  // 找到 placeholder 为 请输入 的前几个
  const cand = qf.locator('input.el-input__inner[placeholder="请输入"]');
  const c = await cand.count();
  if (c>0) await cand.nth(0).fill(code);
  await qf.locator('button', {hasText:'查询'}).first().click();
  await qf.waitForTimeout(2000);
}

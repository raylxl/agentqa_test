import { connect, qframe } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);

// 当前 操作费，计费维度显示「商品数量」。点开计费维度下拉看可选值
await qf.evaluate(()=>{
  const d = document.querySelector('.el-dialog');
  const sels = Array.from(d.querySelectorAll('.el-select'));
  const s = sels[sels.length-1]; // 计费维度通常是最后一个
  const w = s.querySelector('.el-select__wrapper') || s.querySelector('.el-input__wrapper') || s;
  w.click();
});
await qf.waitForTimeout(1000);
const opts = await qf.evaluate(()=>{
  const items = Array.from(document.querySelectorAll('.el-select-dropdown__item')).filter(e=>e.offsetWidth||e.offsetHeight);
  return items.map(e=>e.innerText.trim());
});
console.log('计费维度选项(操作费):', JSON.stringify(opts));
// 关闭下拉
await qf.keyboard.press('Escape');
await b.close();

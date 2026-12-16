import { connect, qframe } from './ui_lib.mjs';
import { clickTabJS } from './ui_clicktab.mjs';
const {b, p} = await connect();
const qf = qframe(p);

// 当前弹窗已开（操作费）。点费用名称下拉，看选项
const res = await qf.evaluate(()=>{
  const d = document.querySelector('.el-dialog');
  const sels = Array.from(d.querySelectorAll('.el-select'));
  // 费用名称 = 第1个 select
  const s0 = sels[0];
  if(s0){
    const inp = s0.querySelector('input, .el-select__wrapper, .el-input__wrapper');
    // el-select v2 触发：点 wrapper
    const w = s0.querySelector('.el-select__wrapper') || s0.querySelector('.el-input__wrapper') || s0;
    w.click();
  }
  return sels.length;
});
console.log('selects:', res);
await qf.waitForTimeout(1200);
// 看下拉选项（popper）
const opts = await qf.evaluate(()=>{
  const items = Array.from(document.querySelectorAll('.el-select-dropdown__item, .el-dropdown-menu__item')).filter(e=>e.offsetWidth||e.offsetHeight);
  return items.map(e=>e.innerText.trim());
});
console.log('OPTIONS:', JSON.stringify(opts.slice(0,20)));
await b.close();

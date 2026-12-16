import { connect, qframe } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);
// 关闭所有已打开的 dialog / 遮罩
await qf.evaluate(()=>{
  document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{ try{x.click()}catch(e){} });
  document.querySelectorAll('.el-overlay').forEach(x=>{ try{x.style.display='none'}catch(e){} });
});
await qf.waitForTimeout(800);
const left = await qf.evaluate(()=>document.querySelectorAll('.el-dialog').length);
console.log('dialogs left:', left);
await b.close();

import { biz } from './biz_ui.mjs';
const {b,qf} = await biz();
// 关掉弹窗 回到列表
await qf.evaluate(()=>{ document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}}); document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}}); });
await qf.waitForTimeout(500);
await b.close();

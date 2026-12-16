import { connect, qframe } from './ui_lib.mjs';
const {b, p} = await connect();
const qf = qframe(p);
await qf.evaluate(()=>{
  document.querySelectorAll('.el-dialog__headerbtn').forEach(x=>{try{x.click()}catch(e){}});
  document.querySelectorAll('.el-overlay').forEach(x=>{try{x.style.display='none'}catch(e){}});
});
console.log('closed');
await b.close();

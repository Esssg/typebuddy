import { spawn } from 'node:child_process';
import electron from 'electron';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';

async function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit', env: process.env });
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve() : reject(new Error(`Build exited: ${code}`)));
  });
}
await run(process.execPath, ['scripts/build.mjs']);
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
if(process.argv.includes('--ui-check')){
  await mkdir('.cache',{recursive:true});
  env.TYPEBUDDY_USER_DATA=await mkdtemp(resolve('.cache/dev-check-'));
  env.TYPEBUDDY_SMOKE='1';
  env.TYPEBUDDY_UI_REPORT=resolve('test-results/desktop-report.json');
  await rm(env.TYPEBUDDY_UI_REPORT,{force:true});
}
const app = spawn(electron, ['.', ...process.argv.slice(2)], { stdio: 'inherit', env });
app.once('error', error=>{console.error(error.message);process.exitCode=1;});
app.once('exit', async(code,signal) => {
  let result=code??(signal?1:0);
  if(process.argv.includes('--ui-check')&&result===0){
    try{if(!JSON.parse(await readFile(env.TYPEBUDDY_UI_REPORT,'utf8')).ok)result=1;}
    catch{console.error('Desktop check did not produce a report. A logged-in graphical session is required.');result=1;}
  }
  process.exit(result);
});
process.once('SIGINT', () => app.kill('SIGINT'));

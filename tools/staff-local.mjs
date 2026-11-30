import process from 'node:process';
import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {fileURLToPath,URL} from 'node:url';

const repository=new URL('../',import.meta.url);
const folder=new URL('.local/backend/',repository);
const keyFile=new URL('staff.key',folder);
await mkdir(folder,{recursive:true});
try {await writeFile(keyFile,randomBytes(32).toString('hex'),{flag:'wx',mode:0o600});}
catch(error) {if(error.code!=='EEXIST') throw error;}
const key=(await readFile(keyFile,'utf8')).trim();
if(!/^[0-9a-f]{64}$/.test(key)) throw new Error('Invalid local staff key file');
const firebase=new URL('.local/firebase/',repository);
await mkdir(firebase,{recursive:true});
const sessionFile=new URL('session.key',firebase);
try {await writeFile(sessionFile,randomBytes(32).toString('hex'),{flag:'wx',mode:0o600});}
catch(error) {if(error.code!=='EEXIST') throw error;}
const session=(await readFile(sessionFile,'utf8')).trim();
const child=spawn(process.execPath,[fileURLToPath(new URL('node_modules/vite/bin/vite.js',repository)),
  'dev','--host','127.0.0.1','--port','8790','--strictPort'],{cwd:fileURLToPath(new URL('apps/admin/',repository)),
  stdio:'inherit',env:{...process.env,SORAMARU_STAFF_KEY:key,SORAMARU_LOCAL_AUTH_KEY:session,SORAMARU_RUNTIME:'local',CLOUDFLARE_SEND_METRICS:'false'}});
process.on('SIGINT',()=>child.kill('SIGINT'));
process.on('SIGTERM',()=>child.kill('SIGTERM'));
process.exitCode=await new Promise((resolve,reject)=>{
  child.once('error',reject);
  child.once('exit',code=>resolve(code??0));
});

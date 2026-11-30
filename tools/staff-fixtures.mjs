import process from 'node:process';
import {randomBytes,randomUUID} from 'node:crypto';
import {writeFile,mkdir} from 'node:fs/promises';
import {URL} from 'node:url';
import {migrate,simulator} from './local-backend.mjs';
import {demoProject} from '../services/api/src/firebase.ts';
import {policyDocuments,policyVersion} from '../services/api/src/membership-policy.ts';
import {digest} from '../services/api/src/platform.ts';
import {scopes} from '../apps/admin/server/auth.ts';

if(process.argv[2]!=='--synthetic') throw new Error('Use --synthetic with the local Firebase emulator');
for(const port of [8787,8790]) {
  const address=`http://127.0.0.1:${port}/v1/health`;
  if(await globalThis.fetch(address,{signal:globalThis.AbortSignal.timeout(1000)}).catch(()=>null)) {
    throw new Error('Stop the local Workers before loading fixtures');
  }
}
const base='http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/';
async function emulated(path,body,owner=false) {
  const response=await globalThis.fetch(base+path,{method:'POST',redirect:'error',signal:globalThis.AbortSignal.timeout(5000),
    headers:{'Content-Type':'application/json',...(owner?{authorization:'Bearer owner'}:{})},body:JSON.stringify(body)});
  if(!response.ok) throw new Error('Local Firebase fixtures failed with HTTP '+response.status);
  return response.json();
}

const names=['operations','reviewer','operator','member','artist'];
const labels=['合成 運営担当','合成 審査担当','合成 サポート','合成 会員','合成 発行者'];
const suffix=randomBytes(5).toString('hex');
const people=[];
for(const [index,name] of names.entries()) {
  const email=`fixture-${suffix}-${name}@soramaru.invalid`,password=randomBytes(19).toString('base64url');
  const {localId}=await emulated('accounts:signUp?key=demo-local-key',{email,password,returnSecureToken:true});
  if(typeof localId!=='string') throw new Error('Local Firebase identity is missing');
  await emulated(`projects/${demoProject}/accounts:update`,{localId,emailVerified:true},true);
  people.push({name,email,password,uid:localId,member:randomUUID(),label:labels[index],number:'SYNTH-'+suffix+'-'+index});
}

const runtime=simulator('local',{persist:true});
const now=Date.now()-5000;
try {
  const db=await runtime.getD1Database('DB');
  await migrate(db);
  const statements=[];
  const run=(sql,...parameters)=>statements.push(db.prepare(sql).bind(...parameters));
  for(const person of people) {
    run('INSERT INTO member_numbers VALUES (?,?)',person.number,now);
    run(`INSERT INTO members(id,auth_uid,member_no,state,joined_at,updated_at) VALUES (?,?,?,'active',?,?)`,
      person.member,person.uid,person.number,now,now);
    run('INSERT INTO member_profiles(member_id,nickname,updated_at,configured_at) VALUES (?,?,?,?)',person.member,person.label,now,now);
    for(const {kind} of policyDocuments) run('INSERT INTO policy_acceptances VALUES (?,?,?,?)',person.member,kind,policyVersion,now);
  }
  for(const [index,person] of people.slice(0,3).entries()) {
    const grant=randomUUID();
    person.handoff=randomBytes(32).toString('base64url');
    run(`INSERT INTO role_grants VALUES (?,?,'administrator',?,?,?,?,NULL)`,grant,person.member,
      people[3].member,people[4].member,now,now+86_400_000);
    const rights=index===0?scopes:index===1?['approvals','recovery']:['support'];
    for(const scope of rights) run('INSERT INTO staff_scopes VALUES (?,?)',grant,scope);
    run('INSERT INTO staff_registration_slots VALUES (?,?,?,?)',person.member,grant,await digest(person.handoff),now+30*60_000);
  }
  await db.batch(statements);
} finally {await runtime.dispose();}
const target=new URL('../.local/dev-14-preview/',import.meta.url);
await mkdir(target,{recursive:true});
await writeFile(new URL('synthetic-accounts.json',target),JSON.stringify(people,null,2),{flag:'w',mode:0o600});
globalThis.console.log('Five synthetic local identities created. Enrollment details are in .local/dev-14-preview/synthetic-accounts.json');

import assert from 'node:assert/strict';
import {migrate,simulator} from './local-backend.mjs';
import {observeDatabase} from '../services/api/src/membership-metrics.ts';
import {projectNotification} from '../services/api/src/notifications.ts';
import {memberDeletionJobs,requestDeletion} from '../services/api/src/account-deletion.ts';
import {runJobs} from '../services/api/src/jobs.ts';
import {policyDocuments,policyVersion} from '../services/api/src/membership-policy.ts';
import {query} from '../services/api/src/platform.ts';

const runtime=simulator();
const now=Date.UTC(2026,10,30,7);
const series=`WITH RECURSIVE rows(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM rows WHERE n<5000)`;
const fixture="printf('ff130000-0000-4000-a000-%012d',n)";
const id=()=>globalThis.crypto.randomUUID();
const random=()=>globalThis.Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
try {
  const binding=await runtime.getD1Database('DB');
  await migrate(binding);
  await binding.batch([
    query(binding,`${series} INSERT INTO member_numbers SELECT printf('SYNTH13-%08d',n),? FROM rows`,now),
    query(binding,`${series} INSERT INTO members(id,auth_uid,member_no,state,joined_at,updated_at)
      SELECT ${fixture},printf('fixture-13-%d',n),printf('SYNTH13-%08d',n),'active',?,? FROM rows`,now,now),
    query(binding,`${series} INSERT INTO member_profiles(member_id,nickname,configured_at,updated_at)
      SELECT ${fixture},'負荷試験の会員',?,? FROM rows`,now,now),
    ...policyDocuments.map(doc=>query(binding,`${series} INSERT INTO policy_acceptances
      SELECT ${fixture},?,?,? FROM rows`,doc.kind,policyVersion,now)),
  ]);
  const quotas=[100,500,1000,5000];
  const [owner,grantor,approver]=(await query(binding,"SELECT id FROM members ORDER BY id LIMIT 3").all()).results.map(row=>row.id);
  const identity=id(),grant=id();
  await binding.batch([
    query(binding,"INSERT INTO official_identities VALUES (?,?,'合成発行',1)",identity,owner),
    query(binding,"INSERT INTO role_grants VALUES (?,?,'artist',?,?,?,NULL,NULL)",grant,owner,grantor,approver,now),
  ]);
  for(const size of quotas){
    const started=globalThis.performance.now();
    let reads=0,writes=0,calls=0;
    const DB=observeDatabase(binding,meta=>{reads+=meta.rows_read;writes+=meta.rows_written;calls++;});
    const listing=(await query(binding,'SELECT id FROM members ORDER BY joined_at,id LIMIT ?',size).all()).results;
    assert.equal(listing.length,size);
    const events=['notice','voice'].map(kind=>({id:id(),kind:'official.published',payload:{kind,id:id(),version:1}}));
    for(const {payload} of events) await binding.batch([
      query(binding,`INSERT INTO official_publications(id,owner_id,identity_id,kind,body,state,publish_at,version,created_at,
        updated_at,mutation,authorization_id,authorization_until) VALUES (?,?,?,?,'{}','released',?,1,?,?,?,?,?)`,
      payload.id,owner,identity,payload.kind,now,now,now,id(),grant,now+86_400_000),
      query(binding,`INSERT INTO content_items(id,publisher_id,kind,title,state,visibility,publish_at,created_at,updated_at)
        VALUES (?,?,?,'合成の公開','approved','members',?,?,?)`,payload.id,owner,payload.kind,now,now,now),
    ]);
    for(const event of [...events,...events]) await projectNotification(DB,event,now);
    const count=await query(DB,'SELECT count(*) AS n FROM notifications WHERE id IN (?,?) AND recipient_id IS NULL',...events.map(e=>e.id)).first();
    assert.equal(count.n,2);
    globalThis.console.log(JSON.stringify({size,kind:'officialProjection',inboxRecords:count.n,reads,writes,calls}));
    reads=0;writes=0;calls=0;
    const requested=await Promise.all(quotaMembers(size).map(i=>requestDeletion(DB,
      {uid:'fixture-13-'+i,verifiedEmail:true,authAt:now-1000},random(),now)));
    const env={APP_ENV:'test',DB,PRIVATE_MEDIA:await runtime.getR2Bucket('PRIVATE_MEDIA'),QUARANTINE:await runtime.getR2Bucket('QUARANTINE')};
    const removed=new Set();
    const jobs=memberDeletionJobs(env,async uid=>{removed.add(uid);},()=>now);
    for(let batch=0;batch<91;batch++) if(await runJobs(DB,jobs,()=>now,2,true)===0) break;
    const completed=await query(DB,`SELECT count(*) AS n FROM deletion_progress WHERE request_id IN (?,?) AND stage='completed'`,
      ...requested.map(r=>r.id)).first();
    assert.equal(completed.n,2);
    assert.equal(removed.size,2);
    globalThis.console.log(JSON.stringify({size,kind:'concurrentDeletion',requested:requested.length,completed:completed.n,
      reads,writes,calls,elapsedMs:Math.round(globalThis.performance.now()-started)}));
  }
} finally {await runtime.dispose();}

function quotaMembers(size) {
  return [size-1,size];
}

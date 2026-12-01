import assert from 'node:assert/strict';
import process from 'node:process';
import { randomBytes } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { migrate, simulator } from './local-backend.mjs';
import { seedAudio, syntheticTrack } from './audio-fixtures.mjs';
import { seedPhotos } from './photo-fixtures.mjs';
import { digest, query } from '../services/api/src/platform.ts';
import { policyDocuments, policyVersion } from '../services/api/src/membership-policy.ts';
import { indexedText } from '../services/api/src/search-index.ts';
import { privatePath } from './chunk-backup.mjs';
import { observeDatabase } from '../services/api/src/membership-metrics.ts';
import { enqueue, runJobs } from '../services/api/src/jobs.ts';

const sourceRoot=process.argv[2]&&process.argv[2]!=='-'?await privatePath(process.argv[2]):resolve('.');
const {createApi}=await import(pathToFileURL(resolve(sourceRoot,'services/api/src/index.ts')));
const {createStaffHandler}=await import(pathToFileURL(resolve(sourceRoot,'apps/admin/server/worker.ts')));
const sizeList=process.argv.slice(3).map(Number);
const ids=(prefix,field)=>"printf('"+prefix+"-0000-4000-8000-%012d',"+field+")";
const id=(prefix,i)=>prefix+'-0000-4000-8000-'+String(i).padStart(12,'0');
const now=Date.UTC(2026,10,30,8),clocks={value:now};
const member='d1500000',post='d1510000',comment='d1520000',session='d1530000',credential='d1540000',role='d1550000',staffSession='d1560000';
const secret=()=>randomBytes(32).toString('base64url');
const show=message=>globalThis.console.log(JSON.stringify(message));
const series=(n)=>'WITH RECURSIVE numbers(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM numbers WHERE i<'+n+') ';

async function seed(db,size,sessionHash,staffHash) {
  const amount=2*size;
  const createMember=ids(member,'i');
  await db.batch([
    query(db,series(size)+"INSERT INTO member_numbers SELECT printf('TEST-15-%07d',i),? FROM numbers",now),
    query(db,series(size)+"INSERT INTO members(id,auth_uid,member_no,state,joined_at,updated_at) SELECT "+
      createMember+",'fixture-15-'||i,printf('TEST-15-%07d',i),'active',?,? FROM numbers",now,now),
    query(db,series(size)+"INSERT INTO member_profiles(member_id,nickname,configured_at,updated_at) SELECT "+
      createMember+",'合成参加者',?,? FROM numbers",now,now),
    query(db,series(size)+"INSERT INTO member_sessions(id,member_id,session_hash,created_at,expires_at,last_seen,firebase_auth_at) "+
      "SELECT "+ids(session,'i')+','+createMember+",CASE i WHEN 1 THEN ?1 ELSE printf('%064x',i) END,?2,?3,?2,?2 FROM numbers",
    sessionHash,now,now+3_600_000),
    ...policyDocuments.map(doc=>query(db,series(size)+'INSERT INTO policy_acceptances SELECT '+createMember+',?,?,? FROM numbers',doc.kind,policyVersion,now)),
    query(db,series(amount)+"INSERT INTO posts(id,author_id,body,state,publish_at,created_at,updated_at) SELECT "+
      ids(post,'i')+','+ids(member,'(i % '+size+')+1')+",'合成夜空の観察 '||i,'approved',?,?-i,? FROM numbers",now,now,now),
    query(db,series(amount)+"INSERT INTO comments(id,post_id,author_id,body,state,created_at,updated_at) SELECT "+
      ids(comment,'i')+",?,"+ids(member,'(i % '+size+')+1')+",'合成コメント','approved',?-i,? FROM numbers",
    id(post,1),now,now),
    query(db,series(size)+"INSERT INTO reactions(member_id,post_id,comment_id,created_at) SELECT "+
      createMember+",?,NULL,? FROM numbers",id(post,1),now),
    query(db,series(size)+"INSERT INTO favorite_posts SELECT "+createMember+",?,? FROM numbers",id(post,1),now),
    ...Array.from({length:12},(_,i)=>indexedText(db,'post',id(post,i+1),'合成夜空の観察 '+i,1)),
    query(db,"INSERT INTO role_grants VALUES (?,?,'administrator',?,?,?,?,NULL)",id(role,1),id(member,1),id(member,2),id(member,3),now,now+3_600_000),
    query(db,"INSERT INTO staff_scopes VALUES (?,'operations')",id(role,1)),
    query(db,"INSERT INTO staff_credentials(id,member_id,credential_id,public_key,created_at) VALUES (?,?,?,'synthetic',?)",
      id(credential,1),id(member,1),id(credential,1),now),
    query(db,`INSERT INTO staff_sessions(id,token_digest,member_id,grant_id,credential_id,firebase_auth_at,created_at,idle_until,expires_at)
        VALUES (?,?,?,?,?,?,?,?,?)`,id(staffSession,1),staffHash,id(member,1),id(role,1),id(credential,1),now,now,now+600_000,now+3_600_000),
  ]);
}

for (const size of sizeList.length?sizeList:[100,500,1000,5000]) {
  if (![100,500,1000,5000].includes(size)) throw new Error('Unknown synthetic cohort');
  const app=secret(),staff=secret(),token=secret(),clock=()=>clocks.value,events=[],adminMeta=[];
  const runtime=simulator('test');
  try {
    clocks.value=now;
    const db=await runtime.getD1Database('DB');
    await migrate(db);
    await seed(db,size,await digest(app),await digest(staff));
    const calls={A:0,B:0};
    const trackBucket=bucket=>({
      get:(...args)=>{calls.B++;return bucket.get(...args);},
      head:(...args)=>{calls.B++;return bucket.head(...args);},
      put:(...args)=>{calls.A++;return bucket.put(...args);},
      list:(...args)=>{calls.A++;return bucket.list(...args);},
      delete:(...args)=>bucket.delete(...args),
    });
    const env={APP_ENV:'test',DB:db,PRIVATE_MEDIA:trackBucket(await runtime.getR2Bucket('PRIVATE_MEDIA')),
      QUARANTINE:trackBucket(await runtime.getR2Bucket('QUARANTINE'))};
    await seedPhotos(env,now);
    await seedAudio(env,now);
    const key=await globalThis.crypto.subtle.importKey('raw',randomBytes(32),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
    const verified=secret();
    const verify=async value=>value===token||value===verified?{uid:'fixture-15-1',verifiedEmail:true,
      authAt:value===verified?clock():now,validSince:0}:null;
    const api=createApi({clock,log:event=>events.push(event),membership:{key,verify}}),origin='http://localhost:8790';
    const admin=createStaffHandler({clock,key,verify,origin,rpId:'localhost'});
    const adminEnv={...env,DB:observeDatabase(db,result=>adminMeta.push(result))};
    async function scenario(name,turns,concurrency,urls,allowed,execute) {
      clocks.value+=60_001;
      const timings=[],statuses={},start=events.length,adminStart=adminMeta.length,original={...calls};
      let transferred=0;
      for (let i=0;i<turns;i+=concurrency) {
        await Promise.all(Array.from({length:Math.min(concurrency,turns-i)},async (_,offset)=>{
          const selected=urls[(i+offset)%urls.length];
          const tick=performance.now(),response=await execute(selected);
          transferred+=(await response.arrayBuffer()).byteLength;
          statuses[response.status]=(statuses[response.status]??0)+1;
          timings.push(performance.now()-tick);
        }));
      }
      const seen=events.slice(start);
      const sorted=timings.toSorted((a,b)=>a-b);
      const p=q=>Math.round(sorted[Math.ceil(turns*q)-1]*100)/100;
      const unexpected=Object.entries(statuses).reduce((n,[status,count])=>n+(allowed.includes(Number(status))?0:count),0);
      const metered=adminMeta.slice(adminStart);
      show({size,scenario:name,turns,concurrency,statuses,unexpected,p50:p(.5),p95:p(.95),p99:p(.99),maximum:p(1),
        rowsRead:seen.reduce((sum,e)=>sum+e.d1.reads,0)+metered.reduce((sum,e)=>sum+e.rows_read,0),
        rowsWritten:seen.reduce((sum,e)=>sum+e.d1.writes,0)+metered.reduce((sum,e)=>sum+e.rows_written,0),
        R2A:calls.A-original.A,R2B:calls.B-original.B,bytes:transferred,peakRssKiB:process.resourceUsage().maxRSS});
      assert.equal(unexpected,0);
    }
    const request=(path,{extra={},method='GET',body,identity=token}={})=>api(new globalThis.Request('http://localhost:8787'+path,{method,
      ...(body?{body:JSON.stringify(body)}:{}),
      headers:{Authorization:'Bearer '+identity,'X-App-Session':app,...(body?{'Content-Type':'application/json'}:{}),...extra}}),env);
    const get=(path,extra={})=>request(path,{extra});
    await scenario('admission-burst',12,12,['/v1/me/session'],[200],path=>get(path));
    await scenario('ordinary',24,4,['/v1/posts?limit=12','/v1/content/voice','/v1/gallery','/v1/notifications','/v1/me/session'],
      [200],path=>get(path));
    await scenario('thread',4,2,['/v1/posts/'+id(post,1),'/v1/posts/'+id(post,1)+'/comments?limit=20'],[200],path=>get(path));
    await scenario('ranges-gallery-inbox',36,6,['/v1/audio/'+syntheticTrack+'/stream','/v1/gallery',
      '/v1/search?q='+encodeURIComponent('夜空'),'/v1/notifications/unread'],[200,206],path=>get(path,path.includes('/stream')?{Range:'bytes=0-16383'}:{}));
    await scenario('operations',6,1,['/v1/staff/operations/status'],[200],path=>admin(new globalThis.Request(origin+path,
      {headers:{Cookie:'__Host-soramaru-staff='+staff}}),adminEnv));
    await scenario('pressure',30,6,['/v1/search?q='+encodeURIComponent('夜空')],[200,429],path=>get(path));
    const destination=id(post,1),report={kind:'post',targetId:destination,category:'spam'};
    const ticketKey=secret(),postKey=secret();
    const compound={
      radio:()=>get('/v1/content/radio'),
      photo:()=>get('/v1/gallery'),
      range:()=>get('/v1/audio/'+syntheticTrack+'/stream',{Range:'bytes=4096-8191'}),
      inbox:()=>get('/v1/notifications'),
      report:()=>request('/v1/reports',{method:'POST',body:report}),
      support:()=>request('/v1/help/tickets',{method:'POST',extra:{'Idempotency-Key':ticketKey},
        body:{category:'community',title:'合成の問い合わせ',body:'検証用の受付です。'}}),
      post:()=>request('/v1/posts',{method:'POST',extra:{'Idempotency-Key':postKey},body:{body:'合成の連続試験',tags:['空']}}),
    };
    await scenario('compound',14,7,Object.keys(compound),[200,201,202,206],route=>compound[route]());
    assert.equal((await query(db,'SELECT count(*) AS n FROM community_reports').first()).n,1);
    assert.equal((await query(db,'SELECT count(*) AS n FROM support_tickets').first()).n,1);
    assert.equal((await query(db,"SELECT count(*) AS n FROM posts WHERE body='合成の連続試験'").first()).n,1);
    await enqueue(db,'reconcile_usage','fixture-retry',{},clock()).run();
    await runJobs(db,{reconcile_usage:async()=>{throw new Error('Synthetic temporary failure');}},clock,1);
    const retry=await query(db,"SELECT run_at,state,attempts FROM scheduled_jobs WHERE dedupe_key='fixture-retry'").first();
    assert.equal(retry.state,'ready');
    assert.equal(retry.attempts,1);
    clocks.value=Math.max(clock(),retry.run_at);
    await runJobs(db,{reconcile_usage:async()=>{}},clock,1);
    assert.equal((await query(db,"SELECT state FROM scheduled_jobs WHERE dedupe_key='fixture-retry'").first()).state,'done');
    const deletion=await request('/v1/me/deletion-requests',{method:'POST',body:{receipt:secret(),confirm:true},identity:verified});
    assert.equal(deletion.status,202);
    assert.equal((await get('/v1/me/session')).status,403);
    const queue=await query(db,"SELECT state,count(*) AS n FROM scheduled_jobs GROUP BY state").all();
    show({size,queued:queue.results});
  } finally {await runtime.dispose();}
}

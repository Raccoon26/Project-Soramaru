import {schemaVersion} from '../src/platform.ts';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomBytes,randomUUID as uuid} from 'node:crypto';
import {scopes,intentDigest} from '../../../apps/admin/server/auth.ts';
import releaseWorker,{createStaffHandler} from '../../../apps/admin/server/worker.ts';
import {backup,backupKey,restore} from '../../../tools/local-backup.mjs';
import {migrate,migrations,simulator} from '../../../tools/local-backend.mjs';
import {createApi} from '../src/index.ts';
import {digest,query} from '../src/platform.ts';
import {policyDocuments,policyVersion} from '../src/membership-policy.ts';
import {maintainStaff,staffRights} from '../src/staff-effects.ts';
import {projectNotification} from '../src/notifications.ts';
import {seedPhotos} from '../../../tools/photo-fixtures.mjs';

const origin='http://localhost:8790';
const secret=()=>randomBytes(32).toString('base64url');
const minute=60_000;

async function withStaff(run) {
  const runtime=simulator();
  try {
    const db=await runtime.getD1Database('DB');
    const past=await migrations();
    await migrate(db,past.slice(0,17));
    const env={APP_ENV:'test',DB:db,PRIVATE_MEDIA:await runtime.getR2Bucket('PRIVATE_MEDIA'),QUARANTINE:await runtime.getR2Bucket('QUARANTINE')};
    const key=await globalThis.crypto.subtle.importKey('raw',randomBytes(32),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
    const clock={now:Date.UTC(2026,10,20,12)};
    const claims=new Map();
    const verify=async token=>claims.get(token)??null;
    const handler=createStaffHandler({key,verify,origin,rpId:'localhost',clock:()=>clock.now});
    const memberApi=createApi({clock:()=>clock.now,log:()=>{},membership:{key,verify}});
    let counter=0;
    const member=async(nickname)=>{
      const id=uuid(),uid='local-'+id,token=secret(),app=secret(),sid=uuid(),no='DEMO-STAFF-'+ ++counter;
      claims.set(token,{uid,verifiedEmail:true,authAt:clock.now,validSince:0});
      await db.batch([
        query(db,'INSERT INTO member_numbers VALUES (?,?)',no,clock.now),
        query(db,`INSERT INTO members(id,auth_uid,member_no,state,joined_at,updated_at) VALUES (?,?,?,'active',?,?)`,id,uid,no,clock.now,clock.now),
        query(db,'INSERT INTO member_profiles(member_id,nickname,configured_at,updated_at) VALUES (?,?,?,?)',id,nickname,clock.now,clock.now),
        query(db,`INSERT INTO member_sessions(id,member_id,session_hash,created_at,expires_at,last_seen,firebase_auth_at)
          VALUES (?,?,?,?,?,?,?)`,sid,id,await digest(app),clock.now,clock.now+30*minute,clock.now,clock.now),
        ...policyDocuments.map(doc=>query(db,'INSERT INTO policy_acceptances VALUES (?,?,?,?)',id,doc.kind,policyVersion,clock.now)),
      ]);
      return {id,token,app,sid};
    };
    // Populate v17 first to verify existing identities and their rows on upgrade.
    const other=await member('保存された合成会員'),target=await member('合成発行者');
    assert.equal(await migrate(db),schemaVersion);
    const staff=async(allowed)=>{
      const actor=await member('合成スタッフ'),grant=uuid(),credential=uuid(),sid=uuid(),cookie=secret();
      await db.batch([
        query(db,`INSERT INTO role_grants VALUES (?,?,'administrator',?,?,?,?,NULL)`,grant,actor.id,other.id,target.id,clock.now,clock.now+60*minute),
        ...allowed.map(scope=>query(db,'INSERT INTO staff_scopes VALUES (?,?)',grant,scope)),
        query(db,'INSERT INTO staff_credentials(id,member_id,credential_id,public_key,created_at) VALUES (?,?,?,?,?)',credential,actor.id,secret(),'synthetic-key-for-service-test',clock.now),
        query(db,`INSERT INTO staff_sessions(id,token_digest,member_id,grant_id,credential_id,firebase_auth_at,created_at,idle_until,expires_at)
          VALUES (?,?,?,?,?,?,?,?,?)`,sid,await digest(cookie),actor.id,grant,credential,clock.now,clock.now,clock.now+10*minute,clock.now+30*minute),
      ]);
      return {...actor,sid,cookie,grant,credential};
    };
    const call=(actor,path,{body,proof,headers={}}={})=>handler(new globalThis.Request(origin+'/v1/staff'+path,{
      method:body?'POST':'GET',headers:{...(actor?.cookie?{cookie:'__Host-soramaru-staff='+actor.cookie}:{}),
        ...(actor?.token?{authorization:'Bearer '+actor.token}:{}),...(proof?{'X-Staff-Proof':proof}:{}),
        ...(body?{origin,'Content-Type':'application/json','X-Staff-Request':'1'}:{}),...headers},body:body?JSON.stringify(body):undefined,
    }),env);
    const addProof=async(actor,body)=>{
      const proof=secret();
      await query(db,'INSERT INTO staff_action_proofs(digest,session_id,purpose_digest,expires_at) VALUES (?,?,?,?)',
        await digest(proof),actor.sid,await intentDigest('/v1/staff/actions',body),clock.now+minute).run();
      return proof;
    };
    const write=async(actor,body,important=false)=>{
      const payload={reason:'confirmed',...body};
      return call(actor,'/actions',{body:payload,...(important?{proof:await addProof(actor,payload)}:{})});
    };
    const publicRequest=(actor,path,method='GET',body,headers={})=>memberApi(new globalThis.Request('http://127.0.0.1'+path,{method,headers:{
      authorization:'Bearer '+actor.token,'x-app-session':actor.app??'',...(body?{'content-type':'application/json'}:{}),...headers},
    body:body?JSON.stringify(body):undefined}),env);
    await run({db,env,clock,other,target,staff,call,write,addProof,publicRequest,member});
  } finally {await runtime.dispose();}
}

test('staff v19 preserves v17 members, masks private fields, denies roles and closes unavailable deployment',()=>withStaff(async({db,env,clock,other,staff,call})=>{
  const admin=await staff(['members','audit']);
  assert.equal((await call(null,'/auth/session')).status,401);
  assert.equal((await call(other,'/auth/begin',{body:{kind:'login'}})).status,403);
  assert.equal((await call(admin,'/operations/status')).status,403);
  assert.equal((await call(admin,'/actions',{body:{action:'ticket_reply',target:uuid(),version:1,message:'合成',reason:'confirmed'}})).status,403);
  assert.equal((await call(admin,'/actions',{body:{action:'flag'},headers:{origin:'https://staff.invalid'}})).status,403);
  const list=await call(admin,'/moderation/members?q='+encodeURIComponent('保存された'));
  assert.equal(list.status,200);
  assert.deepEqual((await list.json()).items.map(row=>row.id),[other.id]);
  const record=await call(admin,'/moderation/members/'+other.id+'?reason=confirmed');
  assert.equal(record.headers.get('cache-control'),'no-store');
  const safe=await record.text();
  assert.doesNotMatch(safe,/auth_uid|session_hash|email|birthday|token|push/);
  assert.equal((await query(db,"SELECT count(*) AS n FROM staff_audit WHERE action='member_view'").first()).n,1);
  assert.equal((await releaseWorker.fetch(new globalThis.Request(origin+'/v1/staff/auth/session'),env)).status,404);
  clock.now+=11*minute;
  assert.equal((await call(admin,'/auth/session')).status,401);
}));

test('independent official approval binds the target and invalidates authority on revocation',()=>withStaff(async({db,clock,target,staff,call,write})=>{
  const requester=await staff(scopes),reviewer=await staff(['approvals']);
  const response=await write(requester,{action:'role_request',target:target.id,role:'artist',scopes:[],identityLabel:'合成アーティスト',until:clock.now+60*minute},true);
  assert.equal(response.status,200,await response.clone().text());
  const {id}=await response.json();
  assert.equal((await write(requester,{action:'role_review',target:id,version:1,state:'approved'},true)).status,409);
  assert.equal((await call(target,'/auth/accept-role',{body:{requestId:id}})).status,404);
  assert.equal((await write(reviewer,{action:'role_review',target:id,version:1,state:'approved'},true)).status,200);
  assert.equal((await call(target,'/auth/accept-role',{body:{requestId:id}})).status,200);
  assert.equal((await query(db,'SELECT role FROM role_grants WHERE id=?',id).first()).role,'artist');
  assert.equal((await query(db,'SELECT active FROM official_identities WHERE member_id=?',target.id).first()).active,1);
  assert.equal((await call(target,'/auth/begin',{body:{kind:'login'}})).status,403);
  assert.equal((await write(requester,{action:'role_revoke',target:id,version:3},true)).status,200);
  assert.equal((await query(db,'SELECT revoked_at AS at FROM role_grants WHERE id=?',id).first()).at,clock.now);
}));

test('staff challenges expire, are tied to the principal and are consumed before rejected assertions',()=>withStaff(async({clock,staff,call})=>{
  const a=await staff(['operations']),b=await staff(['support']);
  const start=await call(a,'/auth/begin',{body:{kind:'login'}});
  assert.equal(start.status,200);
  const options=await start.json();
  assert.equal(options.rpId,'localhost');
  assert.equal(options.userVerification,'required');
  const input={kind:'login',challenge:options.challenge,response:{id:options.allowCredentials[0].id}};
  assert.equal((await call(b,'/auth/verify',{body:input})).status,403);
  assert.equal((await call(a,'/auth/verify',{body:input})).status,403);
  assert.equal((await call(a,'/auth/verify',{body:input})).status,403);
  const later=await (await call(a,'/auth/begin',{body:{kind:'login'}})).json();
  clock.now+=91_000;
  assert.equal((await call(a,'/auth/verify',{body:{...input,challenge:later.challenge}})).status,403);
}));

test('a held deletion can resume only after independent approval and a privacy-scoped action',()=>withStaff(async({db,clock,staff,target,write})=>{
  const privacy=await staff(['privacy']),requester=await staff(['recovery']),reviewer=await staff(['recovery']);
  const operator=await staff(['operations']);
  const record=uuid(),job=uuid(),now=clock.now;
  await db.batch([
    query(db,"UPDATE members SET state='deleting',revoked_before=?,updated_at=? WHERE id=?",now,now,target.id),
    query(db,"INSERT INTO deletion_requests VALUES (?,?,'scrubbing',?,?)",record,target.id,now,now),
    query(db,"INSERT INTO deletion_progress(request_id,stage,updated_at) VALUES (?,'review',?)",record,now),
    query(db,`INSERT INTO scheduled_jobs(id,kind,dedupe_key,payload,required,state,run_at)
      VALUES (?,'member_deletion',?,?,1,'done',?)`,job,record,JSON.stringify({memberId:target.id}),now),
  ]);
  const retry={action:'deletion_retry',target:record};
  assert.equal((await write(privacy,retry,true)).status,409);
  assert.equal((await write(requester,retry,true)).status,403);
  await query(db,"UPDATE scheduled_jobs SET state='dead' WHERE id=?",job).run();
  assert.equal((await write(operator,{action:'job_retry',target:job},true)).status,409);
  await query(db,"UPDATE scheduled_jobs SET state='done' WHERE id=?",job).run();
  const approval=await write(requester,{action:'recovery_request',kind:'privacy_review',target:record},true);
  assert.equal(approval.status,200);
  const {id}=await query(db,'SELECT id FROM staff_recovery_cases WHERE subject_id=?',record).first();
  const review={action:'recovery_review',target:id,state:'approved',version:1};
  assert.equal((await write(requester,review,true)).status,409);
  assert.equal((await write(reviewer,review,true)).status,200);
  assert.equal((await write(privacy,retry,true)).status,200);
  assert.equal((await query(db,'SELECT stage FROM deletion_progress WHERE request_id=?',record).first()).stage,'media');
  assert.equal((await query(db,'SELECT state FROM scheduled_jobs WHERE id=?',job).first()).state,'ready');
  assert.equal((await write(privacy,retry,true)).status,409);
}));

test('credential recovery needs two independent reviewers, then retires all old browser credentials once',()=>withStaff(async({db,staff,call,write})=>{
  const subject=await staff(['support']),requester=await staff(['recovery']),reviewer=await staff(['recovery']);
  const item=await write(requester,{action:'recovery_request',kind:'credential_recovery',target:subject.id},true);
  assert.equal(item.status,200);
  const {id}=await item.json();
  assert.equal((await call(subject,'/auth/recover-credential',{body:{requestId:id}})).status,404);
  assert.equal((await write(reviewer,{action:'recovery_review',target:id,state:'approved',version:1},true)).status,200);
  const result=await call(subject,'/auth/recover-credential',{body:{requestId:id}});
  assert.equal(result.status,200);
  const {handoff}=await result.json();
  assert.match(handoff,/^[A-Za-z0-9_-]{43}$/);
  assert.equal((await call(subject,'/auth/session')).status,401);
  assert.equal((await call(subject,'/auth/recover-credential',{body:{requestId:id}})).status,404);
  assert.equal((await query(db,'SELECT handoff_digest AS hash FROM staff_registration_slots WHERE member_id=?',subject.id).first()).hash,await digest(handoff));
  assert.equal((await call(subject,'/auth/begin',{body:{kind:'registration',handoff}})).status,200);
}));

test('report moderation hides member content and expires only its own sanction',()=>withStaff(async({db,clock,other,target,staff,call,write,publicRequest})=>{
  const admin=await staff(['moderation']);
  const post=uuid(),report=uuid();
  await db.batch([
    query(db,"INSERT INTO posts(id,author_id,body,state,created_at,updated_at,publish_at) VALUES (?,?,'合成投稿','approved',?,?,?)",post,target.id,clock.now,clock.now,clock.now),
    query(db,"INSERT INTO community_reports VALUES (?,?,'post',?,?,1,'harassment','合成の報告',?)",report,other.id,post,target.id,clock.now),
  ]);
  assert.equal((await publicRequest(other,'/v1/posts/'+post)).status,200);
  assert.equal((await call(admin,'/moderation/reports/'+report+'?reason=safety')).status,200);
  assert.equal((await write(admin,{action:'report_update',target:report,version:0,state:'reviewing',priority:'urgent',assign:true})).status,200);
  assert.equal((await write(admin,{action:'content_visibility',target:post,version:1,kind:'post',state:'hidden'})).status,200);
  assert.equal((await publicRequest(other,'/v1/posts/'+post)).status,404);
  assert.equal((await write(admin,{action:'content_visibility',target:post,version:1,kind:'post',state:'approved'})).status,409);
  const until=clock.now+2*minute;
  assert.equal((await write(admin,{action:'member_suspend',target:target.id,version:1,until,report},true)).status,200);
  assert.ok([401,403].includes((await publicRequest(target,'/v1/me')).status));
  clock.now=until+1;
  await maintainStaff(db,clock.now);
  assert.equal((await query(db,'SELECT state FROM members WHERE id=?',target.id).first()).state,'active');
  assert.equal((await query(db,'SELECT state FROM members WHERE id=?',other.id).first()).state,'active');
  assert.ok([401,403].includes((await publicRequest(target,'/v1/me/session')).status));
}));

test('support notes remain private, member answers and shared notices project independently',()=>withStaff(async({db,clock,other,target,staff,write,publicRequest})=>{
  const admin=await staff(['support']);
  const ticket=uuid();
  await query(db,"INSERT INTO support_tickets(id,member_id,category,title,body,submitted_at,fingerprint) VALUES (?,?,'other','合成の相談','合成の質問',?,?)",
    ticket,other.id,clock.now,await digest('synthetic support')).run();
  assert.equal((await write(admin,{action:'ticket_note',target:ticket,version:1,message:'内部の合成メモ'})).status,200);
  assert.equal((await write(admin,{action:'ticket_reply',target:ticket,version:2,message:'合成の回答'})).status,200);
  const shared=await write(admin,{action:'notice_create',audience:'all',title:'合成のお知らせ',message:'全員への合成連絡'},true);
  assert.equal(shared.status,200,await shared.clone().text());
  const rows=(await query(db,'SELECT id,event_type AS kind,event_payload AS payload FROM outbox').all()).results;
  for(const row of rows) await projectNotification(db,{...row,payload:JSON.parse(row.payload)},clock.now);
  const personal=JSON.parse(rows.find(row=>row.kind==='personal.notice').payload).targetId;
  const data=await publicRequest(other,'/v1/notifications/personal/'+personal);
  assert.equal(data.status,200);
  assert.match(await data.text(),/合成の回答/);
  assert.equal((await publicRequest(target,'/v1/notifications/personal/'+personal)).status,404);
  const publicId=(await shared.json()).id;
  assert.equal((await publicRequest(other,'/v1/notifications/personal/'+publicId)).status,200);
  assert.equal((await publicRequest(target,'/v1/notifications/personal/'+publicId)).status,200);
  assert.equal((await query(db,"SELECT count(*) AS n FROM notifications WHERE event_kind='service.notice' AND recipient_id IS NULL").first()).n,1);
}));

test('step-up proof binds the exact mutation, flags reach the member API and the audit trail cannot be edited',()=>withStaff(async({db,clock,other,staff,call,write,addProof,publicRequest})=>{
  const admin=await staff(['operations','audit']);
  const body={action:'flag',target:'posting_enabled',version:1,enabled:false,reason:'capacity'};
  const status=await call(admin,'/operations/status');
  assert.equal(status.status,200);
  const before=await status.json();
  assert.equal(before.provider,null);
  body.version=before.flags.find(row=>row.name===body.target).version;
  assert.equal((await call(admin,'/actions',{body})).status,403);
  const proof=await addProof(admin,body);
  assert.equal((await call(admin,'/actions',{body:{...body,target:'image_upload_enabled'},proof})).status,403);
  assert.equal((await call(admin,'/actions',{body,proof})).status,200);
  assert.equal((await call(admin,'/actions',{body,proof})).status,403);
  assert.equal((await publicRequest(other,'/v1/posts','POST',{body:'合成投稿',tags:[]},{'idempotency-key':'fixture-post-blocked'})).status,503);
  assert.equal((await publicRequest(other,'/v1/me/deletion-requests','POST',{confirm:true,receipt:secret()})).status,202);
  const rows=await query(db,"SELECT * FROM staff_audit WHERE action='flag'").all();
  assert.equal(rows.results.length,1);
  await assert.rejects(query(db,'UPDATE staff_audit SET reason_code=? WHERE id=?','policy',rows.results[0].id).run(),/append_only/);
  assert.equal((await write(admin,{action:'limit',target:'official',version:0,bytes:3001},true)).status,200);
  assert.equal((await query(db,"SELECT byte_limit FROM staff_limits WHERE name='official'").first()).byte_limit,3001);
  assert.equal((await query(db,'SELECT state FROM members WHERE id=? AND updated_at=?',other.id,clock.now).first()).state,'deleting');
}));

test('local restore keeps fresh deletion and rights journal entries, and isolates staff sessions',()=>withStaff(async({db,clock,other,staff,call,write})=>{
  const admin=await staff(['rights','recovery']),reviewer=await staff(['recovery']);
  const right={kind:'stamp',target:'greetings',rightsRef:'R03',evidence:'SYNTH-LOCAL-DEMO'};
  assert.equal((await write(admin,{action:'rights_record',...right,until:clock.now+2*minute},true)).status,200);
  const stamp=await db.prepare(`SELECT ${staffRights('stamp',"'greetings'",'?1')} AS visible`).bind(clock.now+3*minute).first();
  assert.equal(stamp.visible,0);
  const key=await backupKey(randomBytes(32)),sealed=await backup(db,key,clock.now);
  const manifest=uuid();
  await query(db,'INSERT INTO staff_backup_manifests VALUES (?,?,?,?,?,?)',manifest,admin.id,sealed.checksum,19,clock.now,clock.now).run();
  const requested=await write(admin,{action:'recovery_request',kind:'restore',target:manifest},true);
  assert.equal(requested.status,200);
  const id=(await requested.json()).id;
  assert.equal((await write(admin,{action:'recovery_review',target:id,state:'approved',version:1},true)).status,409);
  assert.equal((await write(reviewer,{action:'recovery_review',target:id,state:'approved',version:1},true)).status,200);
  assert.equal((await call(reviewer,'/operations/recovery')).status,200);
  const target=simulator();
  try {
    const to=await target.getD1Database('DB');
    await assert.rejects(restore(to,sealed,key,null),/journal/);
    await restore(to,sealed,key,{through:clock.now+2,entries:[{at:clock.now+1,memberId:other.id},
      {at:clock.now+2,kind:'right',subject:'stamp',id:'greetings'}]},{isolateSessions:true});
    assert.equal((await query(to,'SELECT state FROM members WHERE id=?',other.id).first()).state,'deleting');
    assert.equal((await query(to,"SELECT rights_state FROM stamp_sets WHERE id='greetings'").first()).rights_state,'revoked');
    assert.equal((await query(to,'SELECT count(*) AS n FROM staff_sessions WHERE revoked_at IS NULL').first()).n,0);
  } finally {await target.dispose();}
}));

test('a stamp uses only a live synthetic official gallery JPEG and stops serving after rights withdrawal',()=>withStaff(async({db,env,clock,other,staff,write,publicRequest})=>{
  const {id:album,photos}=await seedPhotos(env,clock.now);
  const admin=await staff(['rights']);
  const stamp={id:'local_sun',label:'合成の朝日',description:'朝日を表す合成画像',icon:'sun',mediaId:photos[0]};
  const edit={action:'stamp_edit',target:'local_art',version:0,title:'合成の画像セット',state:'draft',items:[stamp]};
  const rights={kind:'stamp',target:'local_art',rightsRef:'R03',evidence:'SYNTH-STAMP-ASSET'};
  assert.equal((await write(admin,{...edit,items:[{...stamp,mediaId:album}]},true)).status,409);
  assert.equal((await write(admin,edit,true)).status,200);
  assert.equal((await write(admin,{action:'rights_record',...rights,until:clock.now+minute*2},true)).status,200);
  assert.equal((await write(admin,{...edit,version:1,state:'published'},true)).status,200);
  const route=`/v1/media/${stamp.mediaId}?parent=stamp&parent_id=${stamp.id}&variant=full`;
  const image=await publicRequest(other,route);
  assert.equal(image.status,200);
  assert.equal(image.headers.get('content-type'),'image/jpeg');
  assert.equal((await image.arrayBuffer()).byteLength,(await query(db,'SELECT actual_bytes AS n FROM media_objects WHERE id=?',stamp.mediaId).first()).n);
  assert.equal((await publicRequest(other,route.replace('local_sun','another_stamp'))).status,404);
  assert.equal((await write(admin,{action:'rights_withdraw',...rights},true)).status,200);
  assert.equal((await publicRequest(other,route)).status,404);
}));

test('external synthetic link approval is independent, rejects dangerous schemes, and can be withdrawn',()=>withStaff(async({db,clock,staff,write})=>{
  const operator=await staff(['rights']),reviewer=await staff(['rights']),link='https://ticket.example.invalid/reservation';
  const input={action:'editorial_request',kind:'external_link',target:link,until:clock.now+10*minute};
  assert.equal((await write(operator,{...input,target:'http://ticket.example.invalid/'},true)).status,400);
  const request=await write(operator,input,true);
  assert.equal(request.status,200);
  const {id}=await request.json();
  const review={action:'editorial_review',target:id,version:1,state:'approved'};
  assert.equal((await write(operator,review,true)).status,409);
  assert.equal((await query(db,'SELECT url FROM official_link_approvals WHERE url=?',link).first()),null);
  assert.equal((await write(reviewer,review,true)).status,200);
  assert.equal((await query(db,'SELECT url FROM official_link_approvals WHERE url=?',link).first()).url,link);
  assert.equal((await write(operator,{action:'editorial_withdraw',target:id,version:2},true)).status,200);
  assert.equal((await query(db,'SELECT revoked_at AS at FROM official_link_approvals WHERE url=?',link).first()).at,clock.now);
}));

import {schemaVersion} from '../src/platform.ts';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createApi} from '../src/index.ts';
import {migrate,migrations,simulator} from '../../../tools/local-backend.mjs';
import {backup,backupKey,restore} from '../../../tools/local-backup.mjs';
import {digest,query} from '../src/platform.ts';
import {policyDocuments,policyVersion} from '../src/membership-policy.ts';
import {projectNotification} from '../src/notifications.ts';
import {deliverPendingPush,fcmSender,pushStorageKey,queuePersonalPush} from '../src/push.ts';
import {memberDeletionJobs} from '../src/account-deletion.ts';
import {runJobs} from '../src/jobs.ts';
import {MediaStore} from '../src/media.ts';

const randomId=()=>globalThis.crypto.randomUUID();
const secret=()=>globalThis.Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(32))).toString('base64url');

async function harness(fn) {
  const runtime=simulator();
  try {
    const DB=await runtime.getD1Database('DB');
    const prior=await migrations();
    assert.equal(await migrate(DB,prior.slice(0,15)),15);
    assert.equal(await migrate(DB),schemaVersion);
    const env={APP_ENV:'test',DB,PRIVATE_MEDIA:await runtime.getR2Bucket('PRIVATE_MEDIA'),QUARANTINE:await runtime.getR2Bucket('QUARANTINE')};
    const now=Date.UTC(2026,10,30,7,0);
    const key=await globalThis.crypto.subtle.importKey('raw',new Uint8Array(32),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
    const pushKey=await pushStorageKey(new Uint8Array(32));
    const identities=new Map();
    const api=createApi({clock:()=>now,log:()=>{},membership:{key,pushKey,verify:async value=>identities.get(value)??null}});
    async function member(n){
      const id=randomId(),uid='synthetic-service-'+n,token=secret(),session=secret(),sid=randomId(),no='FIXTURE-13-'+n;
      identities.set(token,{uid,authAt:now-1000,verifiedEmail:true,validSince:0});
      await DB.batch([
        query(DB,'INSERT INTO member_numbers VALUES (?,?)',no,now),
        query(DB,`INSERT INTO members(id,auth_uid,member_no,state,joined_at,updated_at) VALUES (?,?,?,'active',?,?)`,id,uid,no,now,now),
        query(DB,`INSERT INTO member_profiles(member_id,nickname,configured_at,updated_at) VALUES (?,'合成会員',?,?)`,id,now,now),
        query(DB,`INSERT INTO member_sessions(id,member_id,session_hash,created_at,expires_at,last_seen,firebase_auth_at)
          VALUES (?,?,?,?,?,?,?)`,sid,id,await digest(session),now,now+86_400_000,now,now-1000),
        ...policyDocuments.map(doc=>query(DB,'INSERT INTO policy_acceptances VALUES (?,?,?,?)',id,doc.kind,policyVersion,now)),
      ]);
      return {id,uid,token,session,sid};
    }
    const req=(actor,path,method='GET',body,headers={})=>api(new globalThis.Request('http://127.0.0.1'+path,{method,
      headers:{authorization:'Bearer '+actor.token,'x-app-session':actor.session??'',...(body?{'content-type':'application/json'}:{}),...headers},
      body:body?JSON.stringify(body):undefined}),env);
    await fn({env,DB,now,pushKey,member,req,identities});
  } finally {await runtime.dispose();}
}

test('local D1 inbox rechecks blocks, read watermark and ownership while fake push is independent',async()=>{
  await harness(async ({DB,member,now,req,pushKey})=>{
    const owner=await member(1),other=await member(2),stranger=await member(3);
    const path='/v1/notifications',post=randomId(),id=randomId(),notice=randomId(),install=randomId();
    await DB.batch([
      query(DB,`INSERT INTO posts(id,author_id,body,state,created_at,updated_at,publish_at)
        VALUES (?,?,'合成投稿','approved',?,?,?)`,post,owner.id,now,now,now),
      query(DB,`INSERT INTO reactions(member_id,post_id,created_at) VALUES (?,?,?)`,other.id,post,now),
    ]);
    const token='controlled-registration-'+secret();
    assert.equal((await req(owner,'/v1/me/notification-preferences','PUT',{enabled:true,muted:[],version:0})).status,200);
    assert.equal((await req(owner,'/v1/push-installations/'+install,'PUT',{token,platform:'android',permission:'authorized'})).status,204);
    const encrypted=await query(DB,'SELECT encrypted_token FROM push_installations WHERE id=?',install).first();
    assert.ok(encrypted&&!encrypted.encrypted_token.includes(token));
    const event={id,kind:'reaction.added',payload:{actorId:other.id,recipientId:owner.id,postId:post,targetId:post,targetKind:'post',commentId:null}};
    await projectNotification(DB,event,now);
    await projectNotification(DB,event,now);
    assert.equal((await (await req(owner,path+'/unread')).json()).unread,1);
    assert.equal((await req(stranger,path+'/'+id)).status,404);
    assert.equal((await req(owner,path+'/read-all','PUT')).status,204);
    assert.equal((await (await req(owner,path+'/unread')).json()).unread,0);
    await query(DB,`INSERT INTO personal_notices(id,recipient_id,issuer_id,title,body,publish_at)
      VALUES (?,?,?,'確認用','合成の案内',?)`,notice,owner.id,other.id,now).run();
    const personalId=randomId();
    await projectNotification(DB,{id:personalId,kind:'personal.notice',payload:{recipientId:owner.id,targetId:notice}},now);
    assert.equal((await (await req(owner,path+'/unread')).json()).unread,1);
    assert.equal((await req(stranger,path+'/personal/'+notice)).status,404);
    assert.equal((await req(owner,path+'/personal/'+notice)).status,200);
    await queuePersonalPush(DB,id,now,now-1000);
    const sends=[];
    await deliverPendingPush(DB,pushKey,async (registration,item)=>{sends.push([registration,item]);return {state:'sent'};},now);
    assert.deepEqual(sends,[[token,{id,channel:'community'}]]);
    assert.equal((await req(owner,path+'/'+personalId+'/read','PUT')).status,204);
    await query(DB,'INSERT INTO blocks(blocker_id,blocked_id,created_at) VALUES (?,?,?)',other.id,owner.id,now).run();
    assert.equal((await req(owner,path+'/'+id)).status,404);
    assert.deepEqual((await (await req(owner,path)).json()).items.map(x=>x.id),[personalId]);
  });
});

test('local deletion revokes other sessions, removes protected data and reapplies after restore',async()=>{
  await harness(async ({DB,env,member,now,req,identities})=>{
    const owner=await member(1),viewer=await member(2);
    const post=randomId(),receipt=secret();
    const media=new MediaStore(env,()=>now);
    const actor={id:owner.id,role:'member'};
    const image=await media.reserve(actor,'deletion-fixture',16,'image/png');
    await media.quarantine(actor,image.id,new Uint8Array(16).buffer);
    await media.approve(actor,image.id,async()=>true);
    const objects=await env.PRIVATE_MEDIA.list({prefix:'',limit:10});
    assert.equal(objects.objects.length,1);
    await query(DB,`INSERT INTO posts(id,author_id,body,state,created_at,updated_at,publish_at)
      VALUES (?,?,'消去対象','approved',?,?,?)`,post,owner.id,now,now,now).run();
    await query(DB,'INSERT INTO notification_watermarks VALUES (?,500)',viewer.id).run();
    const key=await backupKey(new Uint8Array(32));
    const saved=await backup(DB,key,now);
    const status=await req(owner,'/v1/me/deletion-requests','POST',{confirm:true,receipt});
    assert.equal(status.status,202,await status.clone().text());
    assert.equal((await req(owner,'/v1/me/deletion-requests','POST',{confirm:true,receipt})).status,202);
    assert.equal((await req(owner,'/v1/me/card')).status,403);
    assert.equal((await req(viewer,'/v1/posts/'+post)).status,404);
    assert.equal((await req({token:secret()},'/v1/public/deletion-status')).status,404);
    const deleted=[];
    const jobs=memberDeletionJobs(env,async(uid)=>{deleted.push(uid);identities.delete(owner.token);},()=>now);
    for(let i=0;i<70;i++) if(await runJobs(DB,jobs,()=>now,1,true)===0) break;
    const final=await req({token:receipt},'/v1/public/deletion-status');
    assert.equal((await final.json()).stage,'completed');
    assert.equal((await env.PRIVATE_MEDIA.list({prefix:'',limit:10})).objects.length,0);
    assert.deepEqual(deleted,[owner.uid]);
    assert.deepEqual(await query(DB,'SELECT state,auth_uid FROM members WHERE id=?',owner.id).first(),{state:'deleted',auth_uid:null});
    assert.deepEqual(await query(DB,'SELECT state,body FROM posts WHERE id=?',post).first(),{state:'deleted',body:''});
    const target=simulator();
    try {
      const db=await target.getD1Database('DB');
      await restore(db,saved,key,{through:now+1,entries:[{kind:'account',memberId:owner.id,at:now}]});
      assert.equal((await query(db,'SELECT state FROM members WHERE id=?',owner.id).first()).state,'deleting');
      assert.notEqual((await query(db,'SELECT revoked_at FROM member_sessions WHERE id=?',owner.sid).first()).revoked_at,null);
      assert.equal((await query(db,"SELECT count(*) AS count FROM scheduled_jobs WHERE kind='member_deletion' AND state='ready'").first()).count,1);
      const notice=randomId(),event=randomId();
      await query(db,`INSERT INTO personal_notices(id,recipient_id,issuer_id,title,body,publish_at)
        VALUES (?,?,?,'復元試験','合成の案内',?)`,notice,viewer.id,viewer.id,now).run();
      await projectNotification(db,{id:event,kind:'personal.notice',payload:{recipientId:viewer.id,targetId:notice}},now);
      assert.ok((await query(db,'SELECT sequence FROM notification_entries WHERE notification_id=?',event).first()).sequence>500);
    } finally {await target.dispose();}
  });
});

test('FCM v1 keeps invalid payloads distinct from deleted registrations and honors quota retry',async()=>{
  const responses=[
    new globalThis.Response(JSON.stringify({error:{details:[{errorCode:'INVALID_ARGUMENT'}]}}),{status:400}),
    new globalThis.Response(JSON.stringify({error:{details:[{errorCode:'UNREGISTERED'}]}}),{status:404}),
    new globalThis.Response('{}',{status:429,headers:{'Retry-After':'120'}}),
  ];
  const id=randomId(),send=fcmSender('synthetic-configured',async()=>secret(),async(url,payload)=>{
    assert.equal(url,'https://fcm.googleapis.com/v1/projects/synthetic-configured/messages:send');
    assert.deepEqual(JSON.parse(payload.body).message.data,{notificationId:id});
    return responses.shift();
  });
  assert.equal((await send('synthetic',{id,channel:'rewards'})).state,'failed');
  assert.equal((await send('synthetic',{id,channel:'rewards'})).state,'invalid');
  assert.deepEqual(await send('synthetic',{id,channel:'rewards'}),{state:'retry',retryAfter:120000});
});

test('deletion drains historical staff sessions before credentials and removes identity during official rights review',async()=>{
  await harness(async ({DB,env,member,now,req,identities})=>{
    const owner=await member(11),requester=await member(12),reviewer=await member(13);
    const grant=randomId(),credential=randomId(),notice=randomId(),receipt=secret();
    await DB.batch([
      query(DB,`INSERT INTO role_grants(id,member_id,role,granted_by,approved_by,starts_at)
        VALUES (?,?,'administrator',?,?,?)`,grant,owner.id,requester.id,reviewer.id,now),
      query(DB,'INSERT INTO staff_credentials(id,member_id,credential_id,public_key,created_at) VALUES (?,?,?,?,?)',
        credential,owner.id,randomId(),'synthetic-public-key',now),
      ...Array.from({length:31},()=>query(DB,`INSERT INTO staff_sessions
        (id,token_digest,member_id,grant_id,credential_id,firebase_auth_at,created_at,idle_until,expires_at)
        VALUES (?,lower(hex(randomblob(32))),?,?,?,?,?,?,?)`,randomId(),owner.id,grant,credential,now-1000,now,now+100,now+1000)),
      query(DB,`INSERT INTO content_items(id,publisher_id,kind,title,state,visibility,publish_at,created_at,updated_at)
        VALUES (?,?,'notice','合成保存','hidden','members',?,?,?)`,notice,owner.id,now,now,now),
    ]);
    assert.equal((await req(owner,'/v1/me/deletion-requests','POST',{confirm:true,receipt})).status,202);
    let time=now,attempts=0;
    const jobs=memberDeletionJobs(env,async uid=>{
      assert.equal(uid,owner.uid);
      if(++attempts===1) throw new Error('Synthetic unavailable identity service');
      identities.delete(owner.token);
    },()=>time);
    for(let i=0;i<80;i++) {
      time+=60_000;
      if((await query(DB,'SELECT stage FROM deletion_progress').first()).stage==='review') break;
      await runJobs(DB,jobs,()=>time,1,true);
    }
    assert.equal(attempts,2);
    assert.deepEqual(await query(DB,'SELECT state,auth_uid FROM members WHERE id=?',owner.id).first(),{state:'deleting',auth_uid:null});
    assert.equal((await query(DB,'SELECT count(*) AS n FROM staff_sessions WHERE member_id=?',owner.id).first()).n,0);
    assert.equal(await query(DB,'SELECT id FROM staff_credentials WHERE id=?',credential).first(),null);
    assert.equal((await req(owner,'/v1/me/session')).status,401);
    assert.equal((await (await req({token:receipt},'/v1/public/deletion-status')).json()).stage,'review');
    assert.equal((await query(DB,'SELECT state FROM content_items WHERE id=?',notice).first()).state,'hidden');
  });
});

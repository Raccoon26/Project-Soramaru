import {schemaVersion} from '../src/platform.ts';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createApi} from '../src/index.ts';
import {calendarParts,dateInYear,dayMillis,elapsedDays,jstDate,recentOccurrence} from '../src/reward-calendar.ts';
import {rewardJobs} from '../src/reward-jobs.ts';
import {migrate,migrations,simulator} from '../../../tools/local-backend.mjs';
import {backup,backupKey,restore} from '../../../tools/local-backup.mjs';
import {policyDocuments,policyVersion} from '../src/membership-policy.ts';
import {digest,query} from '../src/platform.ts';

const crypto=globalThis.crypto;
const id=()=>crypto.randomUUID();
const token=()=>globalThis.Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');

test('membership days and yearly rewards use JST and the February 29 fallback',()=>{
  const leap=dateInYear(2024,2,29);
  const annual=dateInYear(2025,2,29);
  assert.deepEqual(calendarParts(annual),[2025,2,28]);
  assert.equal(jstDate(annual-1),'2025-02-27');
  assert.equal(elapsedDays(leap,leap+dayMillis-1),0);
  assert.equal(elapsedDays(leap,leap+dayMillis),1);
  assert.equal(elapsedDays(leap,leap+100*dayMillis),100);
  assert.equal(recentOccurrence(2,29,annual).year,2025);
  assert.equal(recentOccurrence(2,29,annual-1).year,2024);
});

test('local Workers and D1 isolate private cards, preserve badge ownership and deduplicate scheduled rewards',async()=>{
  const runtime=simulator();
  try {
    const DB=await runtime.getD1Database('DB');
    const prior=await migrations();
    assert.equal(await migrate(DB,prior.slice(0,14)),14);
    const old=(await query(DB,'SELECT checksum FROM schema_migrations ORDER BY version').all()).results;
    assert.equal(await migrate(DB),schemaVersion);
    assert.deepEqual((await query(DB,'SELECT checksum FROM schema_migrations WHERE version<=14 ORDER BY version').all()).results,old);
    const env={APP_ENV:'test',DB,PRIVATE_MEDIA:await runtime.getR2Bucket('PRIVATE_MEDIA'),QUARANTINE:await runtime.getR2Bucket('QUARANTINE')};
    const key=await crypto.subtle.importKey('raw',new Uint8Array(32),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
    let now=dateInYear(2025,2,28)+3600000;
    const identities=new Map();
    const api=createApi({clock:()=>now,log:()=>{},membership:{key,async verify(value){return identities.get(value)??null;}}});
    async function member(n,birthday=false) {
      const uuid=id(),uid='reward-fixture-'+n,auth=token(),secret=token(),identity=id();
      identities.set(auth,{uid,verifiedEmail:true,authAt:now-1,validSince:now-1});
      await DB.batch([
        query(DB,'INSERT INTO member_numbers VALUES (?,?)','REWFIX000'+n,now),
        query(DB,"INSERT INTO members(id,auth_uid,member_no,state,joined_at,updated_at) VALUES (?,?,?,'active',?,?)",uuid,uid,'REWFIX000'+n,dateInYear(2024,2,birthday?29:27),now),
        query(DB,"INSERT INTO member_profiles(member_id,nickname,birth_month,birth_day,configured_at,updated_at) VALUES (?,'合成会員',?,?,?,?)",uuid,birthday?2:null,birthday?29:null,now,now),
        query(DB,'INSERT INTO member_sessions(id,member_id,session_hash,created_at,expires_at,last_seen,firebase_auth_at) VALUES (?,?,?,?,?,?,?)',id(),uuid,await digest(secret),now,now+dayMillis,now,now-1),
        ...policyDocuments.map(doc=>query(DB,'INSERT INTO policy_acceptances VALUES (?,?,?,?)',uuid,doc.kind,policyVersion,now)),
      ]);
      return {id:uuid,auth,secret,identity};
    }
    const artist=await member(1),viewer=await member(2,true),stranger=await member(3);
    const grant=id();
    await DB.batch([
      query(DB,"INSERT INTO official_identities VALUES (?,?,'合成制作',1)",artist.identity,artist.id),
      query(DB,"INSERT INTO role_grants VALUES (?,?,'artist',?,?,?,NULL,NULL)",grant,artist.id,viewer.id,stranger.id,now-1),
    ]);
    async function req(actor,path,method='GET',body,headers={}) {
      return api(new globalThis.Request('http://127.0.0.1'+path,{method,
        headers:{authorization:'Bearer '+actor.auth,'x-app-session':actor.secret,...(body?{'content-type':'application/json'}:{}),...headers},
        body:body?JSON.stringify(body):undefined}),env);
    }
    async function write(actor,path,method,body,status,version) {
      const response=await req(actor,path,method,body,{'idempotency-key':token(),...(version?{'if-match':'"'+version+'"'}:{})});
      assert.equal(response.status,status,await response.clone().text());
      return status===204?null:response.json();
    }
    const studio='/v1/official/rewards';
    const privateInfo=await (await req(viewer,'/v1/me/card')).json();
    assert.deepEqual(Object.keys(privateInfo).sort(),['appliedBadge','asOfDay','avatarMediaId','elapsedDays','joinedAt','joinedDay','memberNumber','nickname','status']);
    assert.equal(privateInfo.asOfDay,'2025-02-28');
    assert.equal((await req(viewer,studio)).status,403);
    const template={category:'card',identityId:artist.identity,title:'合成のお祝い',message:'おめでとうございます',rule:'birthday',icon:'flower',personalize:true};
    await write(viewer,studio,'POST',template,403);
    const card=await write(artist,studio,'POST',template,201);
    await write(artist,studio+'/'+card.id,'PATCH',{action:'release'},200,1);
    const badge=await write(artist,studio,'POST',{...template,category:'badge',rule:'years',threshold:1},201);
    await write(artist,studio+'/'+badge.id,'PATCH',{action:'release'},200,1);
    await write(viewer,'/v1/me/message-cards/birthday-opt-in','PUT',{enabled:true},204);
    await Promise.all([req(viewer,'/v1/me/rewards/sync','POST'),
      rewardJobs(DB,()=>now).reward_calendar({at:dateInYear(2025,2,28)},id())]).then(([response])=>assert.equal(response.status,204));
    const list=await (await req(viewer,'/v1/me/message-cards')).json();
    assert.equal(list.items.length,1);
    assert.equal(list.items[0].day,'2025-02-28');
    const path='/v1/me/message-cards/'+list.items[0].id;
    assert.equal((await req(stranger,path)).status,404);
    assert.equal((await (await req(viewer,path)).json()).recipientName,'合成会員');
    await write(viewer,path+'/read','PUT',null,204);
    assert.equal((await (await req(viewer,path)).json()).readAt,now);
    await write(viewer,'/v1/me/badges/applied','PUT',{badgeId:badge.id},204);
    assert.equal((await (await req(viewer,'/v1/me/card')).json()).appliedBadge.id,badge.id);
    assert.equal((await query(DB,"SELECT count(*) AS n FROM outbox WHERE event_type='birthday_card.delivered'").first()).n,1);
    assert.equal((await query(DB,"SELECT count(*) AS n FROM outbox WHERE event_type='badge.awarded'").first()).n,1);
    await write(artist,studio+'/'+badge.id,'PATCH',{action:'withdraw'},200,2);
    assert.equal((await (await req(viewer,'/v1/me/card')).json()).appliedBadge,null);

    now+=60_001;
    const special=await write(artist,studio,'POST',{...template,rule:'special',publishAt:now+dayMillis},201);
    await write(artist,studio+'/'+special.id,'PATCH',{action:'release'},200,1);
    const forecast=await (await req(artist,studio+'/'+special.id)).json();
    assert.equal(forecast.candidateCount,3);
    const later=now+2*dayMillis;
    await write(artist,studio+'/'+special.id,'PATCH',{action:'reschedule',publishAt:later},200,2);
    assert.equal((await query(DB,'SELECT run_at FROM scheduled_jobs WHERE dedupe_key=?','reward:campaign:'+special.id).first()).run_at,later);
    await write(artist,studio+'/'+special.id+'/issue','POST',{memberId:viewer.id},409);
    await write(artist,studio+'/'+special.id,'PATCH',{action:'stop'},200,3);
    const gift=await write(artist,studio,'POST',{...template,rule:'individual'},201);
    await write(artist,studio+'/'+gift.id,'PATCH',{action:'release'},200,1);
    assert.equal((await write(artist,studio+'/'+gift.id+'/issue','POST',{memberId:stranger.id},200)).issued,true);
    assert.equal((await write(artist,studio+'/'+gift.id+'/issue','POST',{memberId:stranger.id},200)).issued,false);
    assert.equal((await query(DB,'SELECT count(*) AS n FROM card_deliveries WHERE template_id=?',gift.id).first()).n,1);

    const restored=simulator();
    try {
      const restoreDb=await restored.getD1Database('DB'),cipher=await backupKey(new Uint8Array(32));
      await restore(restoreDb,await backup(DB,cipher,now),cipher,{through:now+1,entries:[{kind:'account',memberId:viewer.id,at:now+1}]});
      assert.equal((await query(restoreDb,'SELECT count(*) AS n FROM card_deliveries WHERE member_id=?',viewer.id).first()).n,0);
      assert.equal((await query(restoreDb,'SELECT count(*) AS n FROM card_deliveries WHERE member_id=?',stranger.id).first()).n,1);
      assert.equal((await query(restoreDb,'SELECT count(*) AS n FROM birthday_card_opt_ins WHERE member_id=?',viewer.id).first()).n,0);
    } finally {await restored.dispose();}
    await query(DB,'UPDATE role_grants SET revoked_at=? WHERE id=?',now,grant).run();
    assert.equal((await req(viewer,path)).status,404);
  } finally {await runtime.dispose();}
});

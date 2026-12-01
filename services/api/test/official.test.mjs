import {schemaVersion} from '../src/platform.ts';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {createApi} from '../src/index.ts';
import {localOfflineSigner} from '../src/offline-rights.ts';
import {emitOfficialPublication} from '../src/official-store.ts';
import {digest,query} from '../src/platform.ts';
import {policyDocuments,policyVersion} from '../src/membership-policy.ts';
import {createAudio} from '../../../tools/audio-fixtures.mjs';
import {syntheticJpeg} from '../../../tools/photo-fixtures.mjs';
import {runJobs} from '../src/jobs.ts';
import {migrate,migrations,simulator} from '../../../tools/local-backend.mjs';

const crypto=globalThis.crypto;
const request=globalThis.Request;
const date=Date.UTC(2026,10,29,14,59);
const random=()=>globalThis.Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');

test('official local D1/R2 accepts inspected AAC, schedules by JST and withdraws existing downloads',async()=>{
  const runtime=simulator();
  try {
    const db=await runtime.getD1Database('DB');
    const files=await migrations();
    await migrate(db,files.slice(0,13));
    const prior=(await query(db,'SELECT version,checksum FROM schema_migrations ORDER BY version').all()).results;
    assert.equal(await migrate(db),schemaVersion);
    assert.deepEqual((await query(db,'SELECT version,checksum FROM schema_migrations WHERE version<=13 ORDER BY version').all()).results,prior);
    const env={APP_ENV:'test',DB:db,PRIVATE_MEDIA:await runtime.getR2Bucket('PRIVATE_MEDIA'),QUARANTINE:await runtime.getR2Bucket('QUARANTINE')};
    const key=await crypto.subtle.importKey('raw',new Uint8Array(32),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
    const signer=await localOfflineSigner(key);
    let now=date;
    const identities=new Map();
    const api=createApi({clock:()=>now,log:()=>{},membership:{key,offlineSigner:signer,async verify(token){return identities.get(token)??null;}}});
    async function member(number,role) {
      const id=crypto.randomUUID(), token=random(), session=crypto.randomUUID(), secret=random(), identity=crypto.randomUUID();
      const authAt=date-1_000,uid='fixture-publisher-'+number;
      identities.set(token,{uid,verifiedEmail:true,authAt,validSince:authAt});
      await db.batch([
        query(db,'INSERT INTO member_numbers VALUES (?,?)','PUBFIX000'+number,date),
        query(db,"INSERT INTO members(id,auth_uid,member_no,state,joined_at,updated_at) VALUES (?,?,?,'active',?,?)",id,uid,'PUBFIX000'+number,date,date),
        query(db,"INSERT INTO member_profiles(member_id,nickname,configured_at,updated_at) VALUES (?,'合成会員',?,?)",id,date,date),
        query(db,`INSERT INTO member_sessions(id,member_id,session_hash,created_at,expires_at,last_seen,firebase_auth_at)
          VALUES (?,?,?,?,?,?,?)`,session,id,await digest(secret),date,date+86400000,date,authAt),
        ...policyDocuments.map(doc=>query(db,'INSERT INTO policy_acceptances VALUES (?,?,?,?)',id,doc.kind,policyVersion,date)),
      ]);
      if(role) await query(db,'INSERT INTO official_identities VALUES (?,?,?,1)',identity,id,'合成公式').run();
      return {id,token,secret,identity};
    }
    const artist=await member(1,true),viewer=await member(2,false),other=await member(3,true);
    const artistGrant=crypto.randomUUID();
    await query(db,"INSERT INTO role_grants VALUES (?,?,'artist',?,?,?,NULL,NULL)",artistGrant,artist.id,viewer.id,other.id,date).run();
    await query(db,"INSERT INTO role_grants VALUES (?,?,'administrator',?,?,?,NULL,NULL)",crypto.randomUUID(),other.id,artist.id,viewer.id,date).run();
    async function call(actor,path,method='GET',body,extra={}) {
      const raw=body instanceof ArrayBuffer;
      return await api(new request('http://127.0.0.1'+path,{method,headers:{authorization:'Bearer '+actor.token,'x-app-session':actor.secret,
        ...(body===undefined?{}:{'content-type':raw?'audio/mp4':'application/json'}),...extra},body:body===undefined?undefined:raw?body:JSON.stringify(body)}),env);
    }
    const id=crypto.randomUUID(), path='/v1/official/publications/'+id;
    const create={id,identityId:artist.identity,kind:'word'};
    const once={'idempotency-key':random()};
    assert.equal((await call(viewer,'/v1/official/publications','POST',create,once)).status,403);
    assert.equal((await call(other,'/v1/official/publications','POST',create,once)).status,403);
    assert.equal((await call(artist,'/v1/official/publications','POST',create,once)).status,201);
    assert.equal((await call(artist,'/v1/official/publications','POST',create,once)).status,201);
    const synth=await createAudio(10,96,701);
    const bytes=Uint8Array.from(await readFile(synth)).buffer;
    const reserve=await call(artist,path+'/uploads','POST',{purpose:'audio',bytes:bytes.byteLength,sha256:await digest(bytes)},{'idempotency-key':random()});
    assert.equal(reserve.status,201);
    const mediaId=(await reserve.json()).id;
    const upload=path+'/uploads/'+mediaId;
    assert.equal((await call(viewer,upload+'/body','PUT',bytes)).status,403);
    assert.equal((await call(artist,upload+'/body','PUT',bytes)).status,200);
    assert.equal((await call(artist,upload+'/complete','POST',{bitrateKbps:96})).status,200);
    assert.equal((await query(db,'SELECT held_bytes FROM official_media_pool').first()).held_bytes,bytes.byteLength);
    const schedule=date+120000, title='合成 今日のヒトコト';
    const draft={title,description:'音声テスト',tracks:[{mediaId,title:'音声'}],wordDate:'2026-11-30',publishAt:schedule,download:true};
    const revision={'idempotency-key':random(),'if-match':'"1"'};
    assert.equal((await call(artist,path+'/release','POST',draft,revision)).status,200);
    assert.equal((await call(artist,path+'/release','POST',draft,revision)).status,200);
    assert.equal((await call(artist,path+'/release','POST',{...draft,title:'別の声'},revision)).status,409);
    const duplicate=crypto.randomUUID(), dupPath='/v1/official/publications/'+duplicate;
    assert.equal((await call(artist,'/v1/official/publications','POST',{...create,id:duplicate},{'idempotency-key':random()})).status,201);
    assert.equal((await call(artist,dupPath,'PATCH',{title,publishAt:schedule,wordDate:'2026-11-30'},
      {'idempotency-key':random(),'if-match':'"1"'})).status,409);
    assert.equal((await call(viewer,'/v1/content/word/'+id)).status,404);
    now=schedule;
    assert.equal((await call(viewer,'/v1/content/word/'+id)).status,200);
    await runJobs(db,{publish_notice:async event=>emitOfficialPublication(db,event.id,event.version,now)},()=>now);
    await Promise.all([emitOfficialPublication(db,id,2,now),emitOfficialPublication(db,id,2,now)]);
    assert.equal((await query(db,"SELECT count(*) AS n FROM outbox WHERE event_type='official.published'").first()).n,1);
    const range=await call(viewer,'/v1/audio/'+mediaId+'/download','GET',undefined,{range:'bytes=100-199'});
    assert.equal(range.status,206);
    assert.equal((await range.arrayBuffer()).byteLength,100);
    assert.equal((await call(artist,path+'/withdraw','POST',undefined,{'if-match':'"2"','idempotency-key':random()})).status,200);
    assert.equal((await call(viewer,'/v1/audio/'+mediaId+'/download','HEAD')).status,404);

    async function createPublication(kind,by=artist) {
      const next=crypto.randomUUID();
      const response=await call(by,'/v1/official/publications','POST',{id:next,identityId:by.identity,kind},{'idempotency-key':random()});
      assert.equal(response.status,201);
      return '/v1/official/publications/'+next;
    }
    async function prepareAsset(parent,purpose,asset,by=artist) {
      const type=purpose==='audio'?'audio/mp4':'image/jpeg';
      const allowed=await call(by,parent+'/uploads','POST',{purpose,bytes:asset.byteLength,sha256:await digest(asset)},{'idempotency-key':random()});
      assert.equal(allowed.status,201);
      const stored=(await allowed.json()).id;
      const loc=parent+'/uploads/'+stored;
      assert.equal((await call(by,loc+'/body','PUT',asset,{'content-type':type})).status,200);
      assert.equal((await call(by,loc+'/complete','POST',{})).status,200);
      return stored;
    }
    const mutation=(version=1)=>({'idempotency-key':random(),'if-match':'"'+version+'"'});
    const radio=await createPublication('radio');
    const firstLong=Uint8Array.from(await readFile(await createAudio(1440,96,709,false))).buffer;
    const secondLong=Uint8Array.from(await readFile(await createAudio(420,96,711))).buffer;
    const firstTrack=await prepareAsset(radio,'audio',firstLong);
    const secondTrack=await prepareAsset(radio,'audio',secondLong);
    const released=await call(artist,radio+'/release','POST',{title:'合成ラジオ',
      tracks:[{mediaId:firstTrack},{mediaId:secondTrack}],download:true},mutation());
    assert.equal(released.status,200);
    const radioId=radio.split('/').at(-1);
    const radioView=()=>call(viewer,'/v1/content/radio/'+radioId).then(reply=>reply.json());
    assert.deepEqual((await radioView()).tracks.map(track=>track.id),[firstTrack,secondTrack]);
    assert.ok((await radioView()).durationMs>1800000);
    assert.equal((await call(artist,radio,'PATCH',{tracks:[{mediaId:secondTrack},{mediaId:firstTrack}]},mutation(2))).status,200);
    assert.deepEqual((await radioView()).tracks.map(track=>track.id),[secondTrack,firstTrack]);
    assert.equal((await call(viewer,'/v1/audio/'+secondTrack+'/stream','HEAD')).status,200);
    // A restored projection can still have a future grant deadline.
    // The publication state remains authoritative on every media path.
    await query(db,"UPDATE official_publications SET state='withdrawn' WHERE id=?",radioId).run();
    assert.equal((await call(viewer,'/v1/content/radio/'+radioId)).status,404);
    assert.equal((await call(viewer,'/v1/audio/'+secondTrack+'/stream','HEAD')).status,404);
    assert.equal((await call(viewer,'/v1/audio/'+secondTrack+'/download')).status,404);
    await query(db,"UPDATE official_publications SET state='released' WHERE id=?",radioId).run();

    now+=120000;
    const jpeg=syntheticJpeg(240,160,67);
    const post=await createPublication('post');
    const photo=await prepareAsset(post,'post',jpeg);
    const future=now+120000;
    const postId=post.split('/').at(-1);
    assert.equal((await call(artist,post+'/release','POST',{title:'公式写真',description:'合成写真のお知らせ',photos:[photo],
      tags:['空','#そら'],important:true,publishAt:future},mutation())).status,200);
    assert.equal((await call(viewer,'/v1/posts/'+postId)).status,404);
    const op=await member(4,true),grant=crypto.randomUUID();
    await db.batch([
      query(db,'INSERT INTO content_operator_grants VALUES (?,?,?,?,?,?,NULL)',grant,op.id,viewer.id,other.id,date,date+86400000),
      query(db,"INSERT INTO official_operator_scopes VALUES (?,'gallery')",grant),
    ]);
    assert.equal((await call(op,'/v1/official/publications','POST',{id:crypto.randomUUID(),identityId:op.identity,kind:'radio'},once)).status,403);
    const gallery=await createPublication('gallery',op);
    const galleryPhoto=await prepareAsset(gallery,'gallery',jpeg,op);
    const galleryId=gallery.split('/').at(-1);
    assert.equal((await call(op,gallery+'/release','POST',{title:'合成アルバム',photos:[galleryPhoto],publishAt:future},mutation())).status,200);
    assert.equal((await call(viewer,'/v1/gallery/'+galleryId)).status,404);
    await query(db,'DELETE FROM official_operator_scopes WHERE grant_id=?',grant).run();
    now=future;
    assert.equal((await call(viewer,'/v1/gallery/'+galleryId)).status,404);
    assert.equal((await call(viewer,'/v1/posts/'+postId)).status,200);
    assert.equal((await call(viewer,'/v1/media/'+photo+'?parent=post&parent_id='+postId+'&variant=full')).status,200);
    const notice=await createPublication('notice');
    const noticeId=notice.split('/').at(-1), href='https://t.pia.jp/synthetic-fixture-never-open';
    const announcement={title:'合成告知',description:'合成試験の案内',important:true,link:href};
    assert.equal((await call(artist,notice+'/release','POST',announcement,mutation())).status,409);
    await query(db,'INSERT INTO official_link_approvals VALUES (?,?,?,?,NULL)',href,other.id,now,now+86400000).run();
    assert.equal((await call(artist,notice+'/release','POST',announcement,mutation())).status,200);
    assert.equal((await (await call(viewer,'/v1/notices/'+noticeId)).json()).link,href);
    await query(db,'UPDATE official_link_approvals SET revoked_at=? WHERE url=?',now,href).run();
    assert.equal((await (await call(viewer,'/v1/notices/'+noticeId)).json()).link,null);
    await query(db,'UPDATE role_grants SET revoked_at=? WHERE id=?',now,artistGrant).run();
    assert.equal((await call(viewer,'/v1/posts/'+postId)).status,404);
    assert.equal((await call(viewer,'/v1/audio/'+secondTrack+'/stream','HEAD')).status,404);
  } finally {await runtime.dispose();}
});

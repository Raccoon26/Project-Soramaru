import {schemaVersion} from '../src/platform.ts';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createAudio,seedAudio,syntheticArtist,syntheticRadio,syntheticTrack,syntheticVoice} from '../../../tools/audio-fixtures.mjs';
import {backup,backupKey,restore} from '../../../tools/local-backup.mjs';
import {migrate,migrations,simulator} from '../../../tools/local-backend.mjs';
import {localOfflineSigner} from '../src/offline-rights.ts';
import {audioRange} from '../src/audio-api.ts';
import {inspectAudio} from '../src/audio-format.ts';
import {createApi} from '../src/index.ts';
import {MediaStore} from '../src/media.ts';
import {policyDocuments,policyVersion} from '../src/membership-policy.ts';
import {MembershipStore} from '../src/membership-store.ts';
import {query} from '../src/platform.ts';

const clock=1_795_800_000_000;
const crypto=globalThis.crypto;
const nonce=()=>globalThis.Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');

test('AAC-LC mono and bounded Range contract reject corrupt progressive containers',async()=>{
  const bytes=Uint8Array.from(await readFile(await createAudio(10,96)));
  const inspected=inspectAudio(bytes.buffer);
  assert.equal(inspected.codec,'aac-lc');
  assert.equal(inspected.channels,1);
  assert.equal(inspected.sampleRate,48000);
  assert.ok(Math.abs(inspected.durationMs-10_000)<50);
  assert.equal(inspectAudio(bytes.slice(0,-1).buffer),null);
  const fake=bytes.slice();
  fake[4]=0;
  assert.equal(inspectAudio(fake.buffer),null);
  const withTail=new Uint8Array(bytes.length+1);
  withTail.set(bytes);
  assert.equal(inspectAudio(withTail.buffer),null);
  for(const bad of ['bytes=','bytes=-0','bytes=5-1','bytes=18-','bytes=1-2,5-8','bytes=9999999999999999-','items=0-1']) {
    assert.equal(audioRange(bad,18),null,bad);
  }
  assert.deepEqual(audioRange('bytes=-500',18),{offset:0,length:18});
  assert.deepEqual(audioRange('bytes=4-500',18),{offset:4,length:14});
  assert.deepEqual(audioRange('bytes=4-',18),{offset:4,length:14});
});

async function withAudio(callback) {
  const runtime=simulator();
  try {
    const DB=await runtime.getD1Database('DB'),files=await migrations();
    assert.equal(await migrate(DB,files.slice(0,12)),12);
    const before=await DB.prepare('SELECT checksum FROM schema_migrations ORDER BY version').all();
    assert.equal(await migrate(DB),schemaVersion);
    const after=await DB.prepare('SELECT checksum FROM schema_migrations WHERE version<=12 ORDER BY version').all();
    assert.deepEqual(after.results,before.results);
    const env={DB,APP_ENV:'test',PRIVATE_MEDIA:await runtime.getR2Bucket('PRIVATE_MEDIA'),QUARANTINE:await runtime.getR2Bucket('QUARANTINE')};
    await seedAudio(env,clock);
    const key=await crypto.subtle.importKey('raw',crypto.getRandomValues(new Uint8Array(32)),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
    const offlineSigner=await localOfflineSigner(key);
    const logs=[],tokens=new Map();
    let now=clock;
    const api=createApi({clock:()=>now,log:e=>logs.push(e),membership:{verify:async token=>tokens.get(token)??null,key,offlineSigner,sendCode:async()=>{}}});
    async function member(label) {
      const token=nonce(),identity={uid:'fixture-audio-'+label,verifiedEmail:true,authAt:clock-1000};
      tokens.set(token,identity);
      const store=new MembershipStore(DB,now,key);
      const issued=await store.issue(identity,nonce(),'Fixture','other');
      const context=()=>store.context(identity,issued.sessionToken);
      await store.accept(await context(),{version:policyVersion,documents:policyDocuments.map(x=>x.kind)});
      await store.edit(await context(),{nickname:label},1);
      return {id:issued.profile.id,sessionId:issued.session.id,headers:{authorization:'Bearer '+token,'x-app-session':issued.sessionToken}};
    }
    function ask(user,path,method='GET',headers={},body) {
      return api(new globalThis.Request('http://localhost'+path,{method,
        headers:{...user?.headers,...headers,...(body?{'content-type':'application/json'}:{})},
        body:body?JSON.stringify(body):undefined}),env);
    }
    await callback({DB,env,ask,member,logs,advance:value=>{now+=value;}});
  } finally {
    await runtime.dispose();
  }
}

test('local D1 audio list, typed detail, kana search, collections and history share visibility',()=>withAudio(async({DB,ask,member})=>{
  const listener=await member('音声リスナー');
  const list=async(kind,q='')=>(await (await ask(listener,'/v1/content/'+kind+q)).json()).items;
  assert.deepEqual((await list('voice')).map(row=>row.id),[syntheticVoice]);
  assert.deepEqual((await list('radio')).map(row=>row.id),[syntheticRadio]);
  assert.equal((await list('word')).length,0);
  assert.equal((await list('radio','?q='+encodeURIComponent('星空')))[0].id,syntheticRadio);
  assert.equal((await list('voice','?q='+encodeURIComponent('ﾎﾞｲｽ')))[0].id,syntheticVoice);
  assert.equal((await list('voice','?q='+encodeURIComponent('ボイス')))[0].id,syntheticVoice);
  assert.equal((await list('voice','?q='+encodeURIComponent('合成トラック')))[0].id,syntheticVoice);
  assert.equal((await list('radio','?q='+encodeURIComponent('ありません'))).length,0);
  assert.equal((await ask(listener,'/v1/content/radio/'+syntheticVoice)).status,404);
  const detail=await (await ask(listener,'/v1/audio/content/'+syntheticVoice)).json();
  assert.equal(detail.tracks.length,2);
  assert.equal(detail.tracks[0].id,syntheticTrack);
  assert.equal(detail.tracks[0].mime,'audio/mp4');
  assert.equal(detail.tracks[0].bitrateKbps,96);
  assert.equal(detail.tracks[0].objectKey,undefined);
  const coverPath='/v1/media/'+detail.coverId+'?parent=audio&parent_id='+syntheticVoice+'&variant=thumb';
  const cover=await ask(listener,coverPath);
  assert.equal(cover.status,200);
  assert.equal(cover.headers.get('content-type'),'image/jpeg');
  assert.ok((await cover.arrayBuffer()).byteLength>0);

  assert.equal((await ask(listener,'/v1/me/recents/'+syntheticVoice,'PUT')).status,204);
  const recent=await (await ask(listener,'/v1/me/recents')).json();
  assert.equal(recent.items[0].kind,'voice');
  const folderResponse=await ask(listener,'/v1/collections','POST',{}, {id:crypto.randomUUID(),title:'合成音声'});
  assert.equal(folderResponse.status,201);
  const folder=await folderResponse.json();
  const path='/v1/collections/'+folder.id;
  assert.equal((await ask(listener,path+'/entries','POST',{}, {contentId:syntheticVoice})).status,201);
  assert.equal((await (await ask(listener,path)).json()).items[0].kind,'voice');

  await query(DB,"UPDATE audio_catalog SET rights_state='withdrawn' WHERE content_id=?",syntheticVoice).run();
  assert.equal((await ask(listener,coverPath)).status,404);
  assert.equal((await list('voice','?q='+encodeURIComponent('ボイス'))).length,0);
  assert.equal((await (await ask(listener,'/v1/me/recents')).json()).items.length,0);
  assert.equal((await (await ask(listener,path)).json()).items.length,0);
}));

test('private R2 uses authorized GET, HEAD, byte seeks and revocation boundaries without server body buffering',()=>withAudio(async({DB,ask,member,logs})=>{
  const listener=await member('音声試験一');
  const other=await member('音声試験二');
  const path='/v1/audio/'+syntheticTrack+'/stream';
  assert.equal((await ask(null,path)).status,401);
  const head=await ask(listener,path,'HEAD');
  assert.equal(head.status,200);
  assert.equal((await head.arrayBuffer()).byteLength,0);
  const size=Number(head.headers.get('content-length'));
  const tag=head.headers.get('etag');
  assert.ok(size>100_000);
  const complete=await ask(listener,path);
  assert.equal(complete.status,200);
  assert.equal(complete.headers.get('cache-control'),'private, no-store');
  const all=await complete.arrayBuffer();
  assert.equal(all.byteLength,size);
  for(const [range,offset,count] of [['bytes=10-99',10,90],['bytes=-18',size-18,18],['bytes=64-',64,size-64]]) {
    const part=await ask(listener,path,'GET',{range,'if-range':tag});
    assert.equal(part.status,206);
    assert.equal(part.headers.get('content-range'),`bytes ${offset}-${offset+count-1}/${size}`);
    assert.deepEqual(await part.arrayBuffer(),all.slice(offset,offset+count));
  }
  const stale=await ask(listener,path,'GET',{range:'bytes=0-9','if-range':'"obsolete"'});
  assert.equal(stale.status,200);
  assert.equal((await stale.arrayBuffer()).byteLength,size);
  const invalid=await ask(listener,path,'GET',{range:'bytes=0-1,5-6'});
  assert.equal(invalid.status,416);
  assert.equal(invalid.headers.get('content-range'),'bytes */'+size);
  await query(DB,'INSERT INTO blocks(blocker_id,blocked_id,created_at) VALUES (?,?,?)',syntheticArtist,listener.id,clock).run();
  assert.equal((await ask(listener,path)).status,404);
  assert.equal((await ask(other,path,'HEAD')).status,200);
  await query(DB,'UPDATE audio_catalog SET rights_expires_at=? WHERE content_id=?',clock,syntheticVoice).run();
  assert.equal((await ask(other,path)).status,404);
  assert.equal((await ask(other,'/v1/audio/'+syntheticTrack+'/grant')).status,404);
  assert.ok(!JSON.stringify(logs).includes(listener.headers['x-app-session']));
  const playback=logs.filter(record=>record.operation==='audio');
  globalThis.console.log('Audio local D1 reads/writes and HTTP requests',
    playback.reduce((totals,row)=>[totals[0]+row.d1.reads,totals[1]+row.d1.writes,totals[2]+1],[0,0,0]));
}));

test('rules honor feature changes during reserved reads, and legacy media cleanup protects tracks',()=>withAudio(async({DB,env,ask,member,advance})=>{
  const listener=await member('音声機能制限'),path='/v1/audio/'+syntheticTrack+'/stream';
  assert.equal((await ask(listener,path,'HEAD')).status,200);
  await query(DB,"UPDATE feature_flags SET enabled=0 WHERE name='media_grants_enabled'").run();
  assert.equal((await ask(listener,path,'HEAD')).status,503);
  assert.equal((await ask(listener,'/v1/content/voice')).status,200);
  await query(DB,"UPDATE feature_flags SET enabled=0 WHERE name='search_enabled'").run();
  assert.equal((await ask(listener,'/v1/content/voice?q=music')).status,503);
  await query(DB,"UPDATE feature_flags SET enabled=1 WHERE name='media_grants_enabled'").run();
  await query(DB,"UPDATE official_identities SET active=0 WHERE member_id=?",syntheticArtist).run();
  assert.equal((await ask(listener,path,'HEAD')).status,404);
  const media=await query(DB,'SELECT media_id FROM audio_tracks WHERE id=?',syntheticTrack).first();
  await assert.rejects(query(DB,"UPDATE media_reservations SET state='deleting' WHERE id=?",media.media_id).run());
  const actor={id:syntheticArtist,sessionId:syntheticArtist,role:'artist'};
  const store=new MediaStore(env,()=>clock);
  const sample=Uint8Array.from(await readFile(await createAudio(10,96))).buffer;
  const abandoned=await store.reserve(actor,'audio-orphan-fixture',sample.byteLength,'audio/mp4');
  await store.quarantine(actor,abandoned.id,sample);
  await store.approve(actor,abandoned.id,async bytes=>inspectAudio(bytes)!==null);
  assert.equal((await query(DB,'SELECT quarantine_released FROM media_reservations WHERE id=?',abandoned.id).first()).quarantine_released,1);
  advance(200_000_000);
  const gc=new MediaStore(env,()=>clock+200_000_000);
  assert.equal(await gc.pruneUnreferenced(),1);
  assert.equal(await env.PRIVATE_MEDIA.head('objects/'+abandoned.id),null);
  assert.equal((await gc.verifyApproved()).missing,0);
  assert.equal((await env.PRIVATE_MEDIA.head('objects/'+media.media_id)).httpMetadata.contentType,'audio/mp4');
}));

test('encrypted D1 restore rebuilds audio trigram index and replays content deletion',()=>withAudio(async({DB})=>{
  const target=simulator();
  try {
    const key=await backupKey(crypto.getRandomValues(new Uint8Array(32)));
    const snapshot=await backup(DB,key,clock);
    const restored=await target.getD1Database('DB');
    const journal={format:1,at:clock,through:clock+10,entries:[{kind:'content',id:syntheticVoice,at:clock+1}]};
    await restore(restored,snapshot,key,journal);
    assert.equal((await query(restored,'SELECT state FROM content_items WHERE id=?',syntheticVoice).first()).state,'deleted');
    assert.equal((await query(restored,"SELECT count(*) AS total FROM audio_search_fts WHERE audio_search_fts MATCH 'らじお'").first()).total,1);
  } finally {
    await target.dispose();
  }
}));


test('offline grant and real resume require independent download rights',()=>withAudio(async({DB,ask,member})=>{
  const user=await member('音声保管'),path='/v1/audio/'+syntheticTrack;
  const grant=()=>ask(user,path+'/download-grant','POST',{}, {install:nonce()});
  assert.equal((await grant()).status,404);
  assert.equal((await ask(user,path+'/stream','HEAD')).status,200);
  await query(DB,'UPDATE audio_catalog SET stream_allowed=0,download_allowed=1 WHERE content_id=?',syntheticVoice).run();
  const issued=await grant();
  assert.equal(issued.status,200);
  const data=await issued.json(),right=data.items[0];
  const payload=globalThis.Buffer.from(right.payload,'base64url'),claims=JSON.parse(payload.toString());
  const key=await crypto.subtle.importKey('raw',globalThis.Buffer.from(data.publicKey,'base64url'),{name:'Ed25519'},false,['verify']);
  assert.equal(await crypto.subtle.verify('Ed25519',key,globalThis.Buffer.from(right.signature,'base64url'),payload),true);
  assert.equal(claims.session,user.sessionId);
  assert.equal(claims.member,user.id);
  assert.equal(claims.trackId,syntheticTrack);
  assert.equal((await ask(user,path+'/stream','HEAD')).status,404);
  const head=await ask(user,path+'/download','HEAD');
  assert.equal(head.status,200);
  assert.equal(Number(head.headers.get('content-length')),claims.bytes);
  const partial=await ask(user,path+'/download','GET',{range:'bytes=700-', 'if-match':'"'+claims.sha256+'"'});
  assert.equal(partial.status,206);
  assert.equal((await partial.arrayBuffer()).byteLength,claims.bytes-700);
  assert.equal((await ask(user,path+'/download','GET',{'if-match':'"older"'})).status,409);
  const renewed=await ask(user,'/v1/audio/download-rights/renew','POST',{}, {install:nonce(),trackIds:[syntheticTrack,syntheticRadio]});
  assert.equal(renewed.status,200);
  assert.deepEqual((await renewed.json()).unavailable,[syntheticRadio]);
  await query(DB,"UPDATE feature_flags SET enabled=0 WHERE name='downloads_enabled'").run();
  assert.equal((await grant()).status,503);
  assert.equal((await ask(user,path+'/download','HEAD')).status,503);
}));

test('playlists use ownership, visibility and one atomic optimistic track update',()=>withAudio(async({DB,ask,member})=>{
  const owner=await member('順序の整理役'),visitor=await member('順序の閲覧者');
  const id=crypto.randomUUID(),path='/v1/playlists/'+id,other=syntheticTrack.slice(0,-1)+'2';
  const args={id,title:'個人プレイリスト'};
  assert.equal((await ask(owner,'/v1/playlists','POST',{},args)).status,201);
  assert.equal((await ask(owner,'/v1/playlists','POST',{},args)).status,201);
  assert.equal((await ask(visitor,path)).status,404);
  assert.equal((await ask(visitor,path,'DELETE',{'if-match':'"1"'})).status,409);
  const one=ask(owner,path+'/tracks','PATCH',{'if-match':'"1"'},{trackIds:[syntheticTrack,other]});
  const two=ask(owner,path+'/tracks','PATCH',{'if-match':'"1"'},{trackIds:[other,syntheticTrack]});
  assert.deepEqual((await Promise.all([one,two])).map(result=>result.status).sort(),[200,409]);
  const list=await (await ask(owner,path)).json();
  assert.equal(list.version,2);
  assert.equal(list.tracks.length,2);
  assert.equal((await ask(owner,path,'PATCH',{'if-match':'"2"'},{title:list.title,visibility:'members'})).status,200);
  assert.equal((await ask(visitor,path)).status,200);
  await query(DB,'INSERT INTO blocks(blocker_id,blocked_id,created_at) VALUES (?,?,?)',owner.id,visitor.id,clock).run();
  assert.equal((await ask(visitor,path)).status,404);
  await query(DB,"UPDATE audio_catalog SET rights_state='withdrawn' WHERE content_id=?",syntheticVoice).run();
  assert.deepEqual((await (await ask(owner,path)).json()).tracks,[]);
  assert.equal((await ask(owner,path,'DELETE',{'if-match':'"3"'})).status,204);
  assert.equal((await ask(owner,path)).status,404);
}));

import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createChunkBackup, restoreChunkBackup, verifyChunkBackup } from '../tools/chunk-backup.mjs';
import { collectRecoveryEvents, emptyHead, sealJournal } from '../tools/recovery-journal.mjs';
import { demoMember, migrate, seed, simulator, syntheticDatabaseFile } from '../tools/local-backend.mjs';
import { createMediaBackup, restoreMediaBackup } from '../tools/media-backup.mjs';
import { syntheticJpeg } from '../tools/photo-fixtures.mjs';
import { seedAudio,syntheticVoice,syntheticTrack } from '../tools/audio-fixtures.mjs';
import { digest,query } from '../services/api/src/platform.ts';

test('real local D1 chunk backup resumes, verifies and restores behind a current journal',async t=>{
  await mkdir('.local',{recursive:true});
  const scratch=await mkdtemp('.local/test-archive-'),slot=randomUUID();
  const slotDir=join('.local','backend','test-'+slot);
  t.after(async()=>{await rm(scratch,{recursive:true,force:true});await rm(slotDir,{recursive:true,force:true});});
  const runtime=simulator('test',{persist:true,slot});
  const post=randomUUID(),hidden=randomUUID(),at=Date.now();
  try {
    const db=await runtime.getD1Database('DB');
    await migrate(db);
    await seed(db);
    for (const id of [post,hidden]) {
      await db.prepare("INSERT INTO posts(id,author_id,body,state,publish_at,created_at,updated_at) VALUES (?,?,'合成','approved',?,?,?)")
        .bind(id,demoMember,at,at,at).run();
    }
    await db.prepare("WITH RECURSIVE nums(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM nums WHERE n<1250) "+
      "INSERT INTO rate_limits SELECT 'synthetic:'||n,1,1 FROM nums").run();
  } finally {await runtime.dispose();}
  const source=await syntheticDatabaseFile(slot);
  const stopped=new DatabaseSync(source);
  try {stopped.exec('PRAGMA wal_checkpoint(TRUNCATE)');} finally {stopped.close();}
  const archive=join(scratch,'archive'),target=join(scratch,'isolated.sqlite');
  const key=randomBytes(32),journalKey=randomBytes(32);
  const options={source,archive,key,baseline:emptyHead,at};
  const partial=await createChunkBackup({...options,maxNewChunks:2});
  assert.equal(partial.complete,false);
  assert.equal(partial.chunks.length,2);
  await assert.rejects(verifyChunkBackup(archive,key),/incomplete/);
  const full=await createChunkBackup(options);
  assert.equal(full.id,partial.id);
  assert.deepEqual(full.chunks.slice(0,2),partial.chunks);
  assert.equal(full.counts.rate_limits,1250);
  const verified=await verifyChunkBackup(archive,key);
  await assert.rejects(verifyChunkBackup(archive,randomBytes(32)),/authentication/);
  let moderation;
  const live=new DatabaseSync(source);
  try {
    live.prepare("UPDATE posts SET state='hidden',updated_at=? WHERE id=?").run(at+2,hidden);
    moderation=collectRecoveryEvents(live,at,at+5);
  } finally {live.close();}
  assert.deepEqual(moderation,[{kind:'post_hidden',id:hidden,at:at+2}]);
  const {journal,head}=sealJournal(journalKey,emptyHead,at,at+5,[
    {kind:'post',id:post,at:at+1},
    ...moderation,
    {kind:'account',id:demoMember,at:at+3},
  ]);
  const recovery={archive,target,key,journalKey,journal,trustedHead:head,approvedDigest:verified.signature,now:at+5};
  await assert.rejects(restoreChunkBackup({...recovery,journal:null}),/stale/);
  await assert.rejects(restoreChunkBackup({...recovery,now:at+600_000}),/stale/);
  await assert.rejects(restoreChunkBackup({...recovery,journal:{...journal,entries:journal.entries.slice(1)}}),/trusted head/);
  await assert.rejects(restoreChunkBackup({...recovery,journal:{...journal,entries:[...journal.entries].reverse()}}),/event time/);
  await assert.rejects(restoreChunkBackup({...recovery,journal:{...journal,entries:[journal.entries[0],journal.entries[0]]}}),/Duplicate/);
  await assert.rejects(restoreChunkBackup({...recovery,approvedDigest:'x'}),/approval/);
  const chunk=join(archive,'00000001.bin');
  const saved=await readFile(chunk);
  await writeFile(chunk,globalThis.Buffer.alloc(saved.length));
  await assert.rejects(restoreChunkBackup(recovery),/checksum/);
  await writeFile(chunk,saved);
  assert.equal((await restoreChunkBackup(recovery)).events,3);
  const isolated=new DatabaseSync(target,{readOnly:true});
  try {
    assert.equal(isolated.prepare('SELECT count(*) AS n FROM rate_limits').get().n,1250);
    assert.equal(isolated.prepare('SELECT state FROM posts WHERE id=?').get(post).state,'deleted');
    assert.equal(isolated.prepare('SELECT state FROM posts WHERE id=?').get(hidden).state,'hidden');
    assert.equal(isolated.prepare('SELECT state FROM members WHERE id=?').get(demoMember).state,'deleting');
  } finally {isolated.close();}
  await assert.rejects(restoreChunkBackup(recovery),{code:'EEXIST'});
});

test('R2 media archive restores only eligible referenced bytes into a separate bucket',async t=>{
  await mkdir('.local',{recursive:true});
  const scratch=await mkdtemp('.local/test-r2-archive-'),slot=randomUUID();
  const slotDir=join('.local','backend','test-'+slot);
  t.after(async()=>{await rm(scratch,{recursive:true,force:true});await rm(slotDir,{recursive:true,force:true});});
  const runtime=simulator('test',{persist:true,slot});
  const now=Date.now(),first=randomUUID(),second=randomUUID(),orphan=randomUUID();
  const post=randomUUID(),removedPost=randomUUID(),key=randomBytes(32),journalKey=randomBytes(32);
  const cards=[randomUUID(),randomUUID()];
  const archive=join(scratch,'media');
  let withdrawnObject,sharedCover;
  try {
    const db=await runtime.getD1Database('DB'),media=await runtime.getR2Bucket('PRIVATE_MEDIA');
    await migrate(db);
    await seed(db);
    for (const id of [post,removedPost]) {
      await query(db,"INSERT INTO posts(id,author_id,body,state,publish_at,created_at,updated_at) VALUES (?,?,'合成','approved',?,?,?)",
        id,demoMember,now,now,now).run();
    }
    for (const [index,id] of [first,second,orphan].entries()) {
      const bytes=syntheticJpeg(32,24,index),sha256=await digest(bytes);
      await db.batch([
        query(db,`INSERT INTO media_reservations(id,owner_id,request_key,reserved_bytes,mime,state,created_at,expires_at,updated_at,purpose)
          VALUES (?,?,?,?,'image/jpeg','reserved',?,?,?,'post')`,id,demoMember,id,bytes.byteLength,now,now+600_000,now),
        query(db,`INSERT INTO media_objects(id,owner_id,object_key,actual_bytes,mime,sha256,width,height)
          VALUES (?,?,?,?,'image/jpeg',?,32,24)`,id,demoMember,'objects/'+id,bytes.byteLength,sha256),
        query(db,"UPDATE media_reservations SET state='quarantined' WHERE id=?",id),
        query(db,"UPDATE media_reservations SET state='approved' WHERE id=?",id),
        ...(index<2?[query(db,'INSERT INTO post_media VALUES (?,?,0)',index===0?post:removedPost,id)]:[]),
      ]);
      await media.put('objects/'+id,bytes,{customMetadata:{sha256},httpMetadata:{contentType:'image/jpeg'}});
    }
    await seedAudio({APP_ENV:'test',DB:db,PRIVATE_MEDIA:media,QUARANTINE:await runtime.getR2Bucket('QUARANTINE')},now);
    const authority=await query(db,`SELECT c.publisher_id AS actor,a.identity_id AS identity,a.cover_id AS cover,g.id AS grantId
      FROM content_items c JOIN audio_catalog a ON a.content_id=c.id JOIN role_grants g ON g.member_id=c.publisher_id WHERE c.id=?`,syntheticVoice).first();
    sharedCover=authority.cover;
    withdrawnObject=(await query(db,'SELECT media_id AS media FROM audio_tracks WHERE id=?',syntheticTrack).first()).media;
    await db.batch([
      query(db,`INSERT INTO official_publications(id,owner_id,identity_id,kind,body,state,publish_at,version,created_at,updated_at,mutation,authorization_id,authorization_until)
        VALUES (?,?,?,'voice','{}','released',?,1,?,?,?,?,?)`,syntheticVoice,authority.actor,authority.identity,now,now,now,randomUUID(),authority.grantId,now+60_000),
      ...cards.map(id=>query(db,`INSERT INTO card_templates(id,owner_id,identity_id,grant_id,kind,title,body,icon,state,media_id,version,personalize,publish_at)
        VALUES (?,?,?,?,'special','合成カード','合成の文面','star','released',?,1,0,?)`,id,authority.actor,authority.identity,authority.grantId,sharedCover,now)),
    ]);
  } finally {await runtime.dispose();}
  const source=await syntheticDatabaseFile(slot);
  const stopped=new DatabaseSync(source);
  try {stopped.exec('PRAGMA wal_checkpoint(TRUNCATE)');} finally {stopped.close();}
  const databaseArchive=join(scratch,'database');
  await createChunkBackup({source,archive:databaseArchive,key,at:now,baseline:emptyHead});
  const {signature:databaseDigest}=await verifyChunkBackup(databaseArchive,key);
  const mediaRuntime=simulator('test',{persist:true,slot});
  const snapshot=new DatabaseSync(source,{readOnly:true});
  let info;
  try {
    snapshot.exec('BEGIN');
    info=await createMediaBackup({directory:archive,database:snapshot,bucket:await mediaRuntime.getR2Bucket('PRIVATE_MEDIA'),key,databaseDigest,at:now});
    assert.equal(info.objects,7);
    const catalog=JSON.parse(await readFile(join(archive,'manifest.json'),'utf8')).manifest.objects;
    const cover=catalog.find(entry=>entry.row.id===sharedCover).row;
    assert.deepEqual(cover.parents.filter(parent=>parent.kind==='card').map(parent=>parent.id).sort(),cards.toSorted());
    assert.ok(catalog.some(entry=>entry.row.id===withdrawnObject));
  } finally {snapshot.close();await mediaRuntime.dispose();}
  const restoredPath=join(scratch,'restored.sqlite');
  const {journal,head}=sealJournal(journalKey,emptyHead,now,now+3,[
    {kind:'post',id:removedPost,at:now+1},
    {kind:'right',subject:'publication',id:syntheticVoice,at:now+2},
  ]);
  await restoreChunkBackup({archive:databaseArchive,target:restoredPath,key,journalKey,journal,trustedHead:head,
    approvedDigest:databaseDigest,now:now+3});
  const isolated=new DatabaseSync(restoredPath,{readOnly:true}),target=simulator('test');
  try {
    const bucket=await target.getR2Bucket('PRIVATE_MEDIA');
    const options={directory:archive,database:isolated,bucket,key,databaseDigest,approvedDigest:info.signature,now:now+3};
    const location=join(archive,first+'.bin');
    const encrypted=await readFile(location);
    await writeFile(location,globalThis.Buffer.alloc(encrypted.byteLength));
    await assert.rejects(restoreMediaBackup(options),/checksum/);
    assert.equal(await bucket.head('objects/'+first),null);
    await writeFile(location,encrypted);
    await rm(location);
    await assert.rejects(restoreMediaBackup(options),{code:'ENOENT'});
    await writeFile(location,encrypted);
    const mutator=new DatabaseSync(restoredPath);
    try {
      mutator.prepare('UPDATE media_objects SET version=version+1 WHERE id=?').run(first);
      await assert.rejects(restoreMediaBackup(options),/version or attributes/);
      mutator.prepare('UPDATE media_objects SET version=version-1 WHERE id=?').run(first);
    } finally {mutator.close();}
    assert.deepEqual(await restoreMediaBackup(options),{restored:4,excluded:3});
    assert.deepEqual(await restoreMediaBackup(options),{restored:4,excluded:3});
    const object=await bucket.get('objects/'+first);
    assert.equal(await digest(await object.arrayBuffer()),await digest(syntheticJpeg(32,24,0)));
    assert.equal(await bucket.head('objects/'+second),null);
    assert.equal(await bucket.head('objects/'+orphan),null);
    assert.equal(await bucket.head('objects/'+withdrawnObject),null);
    assert.ok(await bucket.head('objects/'+sharedCover));
    const restored=await bucket.list({prefix:'objects/',limit:10});
    assert.equal(restored.objects.length,4);
    globalThis.console.log('Synthetic R2 media restored',restored.objects.length,
      restored.objects.reduce((sum,item)=>sum+item.size,0),'bytes');
  } finally {isolated.close();await target.dispose();}
});

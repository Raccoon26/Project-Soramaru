import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { DatabaseSync } from 'node:sqlite';
import { createChunkBackup, restoreChunkBackup, verifyChunkBackup } from './chunk-backup.mjs';
import { demoMember, migrate, seed, simulator, syntheticDatabaseFile } from './local-backend.mjs';
import { emptyHead, sealJournal } from './recovery-journal.mjs';

const counts=Number(process.argv[2]??100_000);
if (!Number.isSafeInteger(counts)||counts<1_201||counts>400_000) throw new Error('Use between 1,201 and 400,000 synthetic posts');
await mkdir('.local',{recursive:true});
const scratch=await mkdtemp('.local/dev15-recovery-'),slot=randomUUID();
const local=simulator('test',{persist:true,slot});
try {
  const db=await local.getD1Database('DB');
  await migrate(db);
  await seed(db);
} finally {await local.dispose();}

const source=await syntheticDatabaseFile(slot);
const db=new DatabaseSync(source);
const at=Date.now(),body='合成負荷テスト '.repeat(31);
try {
  db.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
  db.prepare(`WITH RECURSIVE generator(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM generator WHERE i<?1)
    INSERT INTO posts(id,author_id,body,state,publish_at,created_at,updated_at)
    SELECT printf('b5000000-0000-4000-8000-%012x',i),?2,?3||i,'approved',?4,?4,?4 FROM generator`)
    .run({'1':counts,'2':demoMember,'3':body,'4':at});
  db.prepare(`WITH RECURSIVE generator(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM generator WHERE i<?1)
    INSERT INTO rate_limits SELECT 'synthetic:'||i,1,1 FROM generator`).run(Math.max(1_201,Math.ceil(counts/2)));
  db.exec('COMMIT; PRAGMA wal_checkpoint(TRUNCATE)');
} finally {db.close();}

const archive=join(scratch,'archive'),target=join(scratch,'recovered.sqlite'),key=randomBytes(32),journalKey=randomBytes(32);
const measures={};
async function measure(name,fn) {
  const started=performance.now();
  try {return await fn();} finally {measures[name]={ms:Math.round(performance.now()-started),peakRssKiB:process.resourceUsage().maxRSS};}
}

const opts={source,archive,key,at,baseline:emptyHead};
const stopped=await measure('interrupted',()=>createChunkBackup({...opts,maxNewChunks:12}));
assert.equal(stopped.complete,false);
const finished=await measure('resumed',()=>createChunkBackup(opts));
assert.equal(finished.id,stopped.id);
assert.deepEqual(finished.chunks.slice(0,12),stopped.chunks);
const {signature}=await measure('verified',()=>verifyChunkBackup(archive,key));
const through=Date.now(),sealed=sealJournal(journalKey,emptyHead,at,through,[]);
await measure('restored',()=>restoreChunkBackup({archive,target,key,journalKey,journal:sealed.journal,trustedHead:sealed.head,approvedDigest:signature,now:through}));

function contents(path) {
  const file=new DatabaseSync(path,{readOnly:true});
  try {
    const sha=createHash('sha256');
    for (const row of file.prepare('SELECT id,body,state,created_at FROM posts ORDER BY id').iterate()) sha.update(JSON.stringify(row));
    return sha.digest('hex');
  } finally {file.close();}
}
assert.equal(contents(source),contents(target));
const archiveBytes=(await Promise.all((await readdir(archive)).map(name=>stat(join(archive,name))))).reduce((sum,entry)=>sum+entry.size,0);
globalThis.console.log(JSON.stringify({rows:finished.counts.posts,otherRows:finished.counts.rate_limits,
  sourceBytes:(await stat(source)).size,archiveBytes,targetBytes:(await stat(target)).size,
  chunks:finished.chunks.length,measures,equal:true},null,2));

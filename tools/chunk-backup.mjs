import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, realpath, rename, rm, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import process from 'node:process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';
import { expectedTables, schemaIdentity } from './local-backup.mjs';
import { migrations, simulator } from './local-backend.mjs';
import { applyRecovery, authenticatedEvents, collectRecoveryEvents, sealJournal } from './recovery-journal.mjs';
import { isId, schemaVersion } from '../services/api/src/platform.ts';

const {Buffer}=globalThis;
const root=fileURLToPath(new URL('../.local/',import.meta.url));
const schemaQuery="SELECT name,type,sql FROM sqlite_schema WHERE sql IS NOT NULL AND substr(name,1,1)<>'_' AND substr(name,1,7)<>'sqlite_' ORDER BY name,type";
const format=2, pageBytes=512*1024, pageRows=512, manifestBytes=16*1024*1024;
const maxChunks=30_000;
const hash=/^[0-9a-f]{64}$/;
const ftsNames=['album_fts','audio_search_fts','search_fts'];

function identifier(value) {
  if (!/^[a-z][a-z0-9_]*$/.test(value)) throw new Error('Invalid snapshot identifier');
  return '"'+value+'"';
}

export async function privatePath(path) {
  const full=resolve(path);
  const base=await realpath(root);
  const inside=target=>{
    const local=relative(base,target);
    return local!=='' && local!=='..' && !local.startsWith('..'+(process.platform==='win32'?'\\':'/')) && !isAbsolute(local);
  };
  if (!inside(full)) throw new Error('Use a dedicated path inside .local');
  const parent=await realpath(dirname(full));
  const existing=await realpath(full).catch(error=>{if (error.code!=='ENOENT') throw error;return null;});
  if ((parent!==base&&!inside(parent)) || (existing!==null&&!inside(existing))) throw new Error('Path leaves .local');
  return existing??join(parent,basename(full));
}

async function replace(path,bytes) {
  const temp=path+'.'+randomUUID()+'.part';
  const target=await open(temp,'wx',0o600);
  try {
    try {await target.writeFile(bytes);await target.sync();} finally {await target.close();}
    await rename(temp,path);
  } catch (error) {
    await rm(temp,{force:true});
    throw error;
  }
}

function keyFor(key,id,label) {
  if (!(key instanceof Uint8Array)||key.length!==32||!/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid archive key or ID');
  return Buffer.from(hkdfSync('sha256',key,Buffer.from(id),'soramaru-backup-v2:'+label,32));
}

function sha(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function sign(key,store) {
  return createHmac('sha256',keyFor(key,store.id,'manifest')).update(JSON.stringify(store)).digest('hex');
}

export async function readBounded(path,limit) {
  const file=await open(path,'r');
  try {
    const {size}=await file.stat();
    if (size>limit) throw new Error('Backup record exceeds its bounded size');
    const buffer=Buffer.allocUnsafe(size+1);
    let length=0;
    while (length<buffer.length) {
      const {bytesRead}=await file.read(buffer,length,buffer.length-length,null);
      if (bytesRead===0) break;
      length+=bytesRead;
    }
    if (length!==size) throw new Error('Backup record changed during read');
    return buffer.subarray(0,length);
  } finally {await file.close();}
}

function idTable(manifest,table) {
  return manifest.tables.indexOf(table);
}

function validateManifest(manifest) {
  if (manifest.format!==format || !hash.test(manifest.source) ||
    !Number.isSafeInteger(manifest.at) || typeof manifest.complete!=='boolean' ||
    !Number.isSafeInteger(manifest.baseline?.sequence) || manifest.baseline.sequence<0 || !hash.test(manifest.baseline.hash) ||
    !Array.isArray(manifest.chunks) || manifest.chunks.length>maxChunks ||
    JSON.stringify(manifest.tables)!==JSON.stringify(expectedTables) || Object.keys(manifest.counts).length!==expectedTables.length)
    throw new Error('Invalid backup manifest');
  let tableIndex=-1,last=0;
  const totals=Object.fromEntries(expectedTables.map(table=>[table,0]));
  const nonces=new Set();
  for (const [index,entry] of manifest.chunks.entries()) {
    const next=idTable(manifest,entry.table);
    if (next<0 || next<tableIndex || entry.index!==index ||
      !Number.isSafeInteger(entry.last)||entry.last<1 || (tableIndex===next&&entry.last<=last) ||
      !Number.isSafeInteger(entry.rows)||entry.rows<1||entry.rows>pageRows ||
      !Number.isSafeInteger(entry.size)||entry.size<17||entry.size>pageBytes+16 ||
      !hash.test(entry.sha256)||!/^[a-f0-9]{24}$/.test(entry.nonce)||nonces.has(entry.nonce))
      throw new Error('Invalid chunk sequence');
    totals[entry.table]+=entry.rows;
    nonces.add(entry.nonce);
    tableIndex=next;
    last=entry.last;
  }
  for (const table of expectedTables) {
    if (!Number.isSafeInteger(manifest.counts[table])||manifest.counts[table]<totals[table] ||
      (manifest.complete&&manifest.counts[table]!==totals[table])) throw new Error('Invalid chunk counts');
  }
}

async function load(path,key) {
  const {manifest,signature}=JSON.parse(await readBounded(join(path,'manifest.json'),manifestBytes));
  if (typeof signature!=='string'||!hash.test(signature)||
    !timingSafeEqual(Buffer.from(signature,'hex'),Buffer.from(sign(key,manifest),'hex'))) throw new Error('Backup manifest authentication failed');
  validateManifest(manifest);
  return {manifest,signature};
}

async function save(path,key,manifest) {
  const bytes=Buffer.from(JSON.stringify({manifest,signature:sign(key,manifest)}));
  if (bytes.length>manifestBytes) throw new Error('Backup manifest exceeds its bounded size');
  await replace(join(path,'manifest.json'),bytes);
}

function aad(id,entry) {
  return Buffer.from(JSON.stringify(['soramaru-backup',format,id,entry.table,entry.index,entry.last,entry.rows,entry.size]));
}

function filename(path,index) {
  return join(path,String(index).padStart(8,'0')+'.bin');
}

async function addChunk(path,manifest,key,table,rows,last) {
  if (manifest.chunks.length>=maxChunks) throw new Error('Backup has too many chunks');
  const plain=Buffer.from('['+rows.join(',')+']');
  const nonce=randomBytes(12);
  const entry={table,index:manifest.chunks.length,last,rows:rows.length,nonce:nonce.toString('hex'),size:plain.length+16};
  const cipher=createCipheriv('aes-256-gcm',key,nonce);
  cipher.setAAD(aad(manifest.id,entry));
  const bytes=Buffer.concat([cipher.update(plain),cipher.final(),cipher.getAuthTag()]);
  entry.sha256=sha(bytes);
  await replace(filename(path,entry.index),bytes);
  manifest.chunks.push(entry);
}

async function readChunk(path,manifest,key,entry) {
  const bytes=await readBounded(filename(path,entry.index),entry.size);
  if (bytes.length!==entry.size||sha(bytes)!==entry.sha256) throw new Error('Backup chunk checksum mismatch');
  const cipher=createDecipheriv('aes-256-gcm',key,Buffer.from(entry.nonce,'hex'));
  cipher.setAAD(aad(manifest.id,entry));
  cipher.setAuthTag(bytes.subarray(-16));
  const rows=JSON.parse(Buffer.concat([cipher.update(bytes.subarray(0,-16)),cipher.final()]));
  if (!Array.isArray(rows)||rows.length!==entry.rows||rows.at(-1)?.[0]!==entry.last) throw new Error('Backup chunk row count mismatch');
  return rows;
}

async function sourceHash(path) {
  for (const suffix of ['-wal','-journal']) {
    const sidecar=await stat(path+suffix).catch(error=>{if(error.code!=='ENOENT') throw error;return null;});
    if (sidecar?.size>0) throw new Error('Stop local writers and checkpoint the source database before archiving');
  }
  const digest=createHash('sha256');
  for await (const bytes of createReadStream(path,{highWaterMark:pageBytes})) digest.update(bytes);
  return digest.digest('hex');
}

function schemaAndCounts(db,list) {
  const ledger=db.prepare('SELECT version,name,checksum FROM schema_migrations ORDER BY version').all();
  if (ledger.length!==list.length||ledger.some((row,i)=>row.version!==list[i].version||row.name!==list[i].name||row.checksum!==list[i].checksum))
    throw new Error('Snapshot migration ledger differs from the repository');
  const schema=db.prepare(schemaQuery).all();
  const physical=schema.filter(row=>row.type==='table'&&!ftsNames.some(name=>row.name===name||row.name.startsWith(name+'_')));
  if (physical.length!==expectedTables.length||physical.some(row=>!expectedTables.includes(row.name)))
    throw new Error('Snapshot contains unexpected application tables');
  const counts=Object.fromEntries(expectedTables.map(table=>[table,db.prepare('SELECT count(*) AS n FROM '+identifier(table)).get().n]));
  const sequences=db.prepare('SELECT name,seq FROM sqlite_sequence ORDER BY name').all();
  return {ledger,schema,counts,sequences};
}

function columns(db,table) {
  return db.prepare('PRAGMA table_info('+identifier(table)+')').all().map(row=>row.name);
}

function encode(values) {
  return JSON.stringify(values,(_key,value)=>value instanceof Uint8Array?{$blob:Buffer.from(value).toString('base64')}:value);
}

function decode(value) {
  if (value===null||typeof value==='string'||typeof value==='number') return value;
  if (typeof value?.$blob==='string') return Buffer.from(value.$blob,'base64');
  throw new Error('Invalid SQLite value in backup');
}

async function writeArchive(db,path,source,key,baseline,at,maxNewChunks) {
  const layout=schemaAndCounts(db,await migrations());
  const fingerprint=await sourceHash(source);
  const previous=await load(path,key).catch(error=>{if(error.code!=='ENOENT') throw error;return null;});
  const manifest=previous?.manifest??{format,id:randomUUID(),at,baseline,source:fingerprint,tables:expectedTables,...layout,chunks:[],complete:false};
  if (manifest.source!==fingerprint||manifest.at!==at||manifest.baseline.hash!==baseline.hash||manifest.baseline.sequence!==baseline.sequence)
    throw new Error('Backup resume requires the same offline snapshot and journal checkpoint');
  validateManifest(manifest);
  const chunkKey=keyFor(key,manifest.id,'db-chunks');
  const positions=new Map();
  for (const entry of manifest.chunks) {
    await readChunk(path,manifest,chunkKey,entry);
    positions.set(entry.table,entry.last);
  }
  if (manifest.complete) return manifest;
  manifest.complete=false;
  let written=0;
  for (const table of expectedTables) {
    const select=db.prepare('SELECT rowid AS _backup_rowid,* FROM '+identifier(table)+' WHERE rowid>? ORDER BY rowid LIMIT '+pageRows);
    select.setReturnArrays(true);
    let last=positions.get(table)??0;
    let rows=[],length=2;
    async function flush() {
      await addChunk(path,manifest,chunkKey,table,rows,last);
      await save(path,key,manifest);
      written++;
      rows=[];
      length=2;
    }
    for (;;) {
      const page=select.iterate(last);
      let any=false;
      for (const values of page) {
        any=true;
        const row=encode(values),size=Buffer.byteLength(row)+1;
        if (!Number.isSafeInteger(values[0])||values[0]<=last||size+2>pageBytes) throw new Error('Archive row exceeds the supported bound');
        if (length+size>pageBytes) {
          await flush();
          if (written===maxNewChunks) return manifest;
        }
        rows.push(row);
        length+=size;
        last=values[0];
      }
      if (!any) break;
      await flush();
      if (written===maxNewChunks) return manifest;
    }
  }
  if (await sourceHash(source)!==fingerprint) throw new Error('Snapshot changed during backup');
  manifest.complete=true;
  validateManifest(manifest);
  await save(path,key,manifest);
  return manifest;
}

export async function createChunkBackup({source,archive,key,baseline,at,maxNewChunks=Infinity}) {
  source=await privatePath(source);
  archive=await privatePath(archive);
  if (!Number.isSafeInteger(at)||at<0||!hash.test(baseline?.hash)||!Number.isSafeInteger(baseline.sequence)||baseline.sequence<0||
    !(maxNewChunks===Infinity||Number.isSafeInteger(maxNewChunks)&&maxNewChunks>0)) throw new Error('Invalid backup checkpoint');
  await mkdir(archive,{mode:0o700}).catch(error=>{if(error.code!=='EEXIST') throw error;});
  const lockPath=join(archive,'writer.lock');
  const lock=await open(lockPath,'wx',0o600);
  try {
    await lock.writeFile(String(process.pid));
    const db=new DatabaseSync(source,{readOnly:true});
    try {
      db.exec('PRAGMA query_only=ON; BEGIN');
      return await writeArchive(db,archive,source,key,baseline,at,maxNewChunks);
    } finally {db.close();}
  } finally {
    await lock.close();
    await rm(lockPath);
  }
}

export async function verifyChunkBackup(archive,key) {
  archive=await privatePath(archive);
  const {manifest,signature}=await load(archive,key);
  if (!manifest.complete) throw new Error('Backup is incomplete');
  const chunkKey=keyFor(key,manifest.id,'db-chunks');
  for (const chunk of manifest.chunks) await readChunk(archive,manifest,chunkKey,chunk);
  return {manifest,signature};
}

export async function restoreChunkBackup({archive,target,key,journalKey,journal,trustedHead,approvedDigest,now=Date.now()}) {
  archive=await privatePath(archive);
  target=await privatePath(target);
  const {manifest,signature}=await load(archive,key);
  if (!manifest.complete||signature!==approvedDigest) throw new Error('Verified backup and independent approval required');
  const events=authenticatedEvents(journalKey,manifest.baseline,manifest.at,journal,trustedHead,{now});
  const temporary=target+'.'+randomUUID()+'.restore';
  // Reserve a new target so an existing database is never replaced.
  const placeholder=await open(target,'wx',0o600);
  await placeholder.close();
  try {
    const reserved=await open(temporary,'wx',0o600);
    await reserved.close();
    const db=new DatabaseSync(temporary);
    try {
      db.exec('PRAGMA journal_mode=DELETE; PRAGMA foreign_keys=ON; BEGIN IMMEDIATE; PRAGMA defer_foreign_keys=ON');
      for (const entry of manifest.schema) {
        if (entry.type==='table'&&(expectedTables.includes(entry.name)||ftsNames.includes(entry.name))) db.exec(entry.sql);
      }
      const writers=new Map(),lastKeys=new Map();
      for (const table of expectedTables) {
        const fields=columns(db,table);
        const rowid=fields.includes('rowid')?[]:['rowid'];
        const names=[...rowid,...fields];
        const insert=db.prepare('INSERT INTO '+identifier(table)+' ('+names.map(identifier).join(',')+') VALUES ('+names.map(()=>'?').join(',')+')');
        writers.set(table,{insert,length:names.length,rowidAlias:!rowid.length});
      }
      const chunkKey=keyFor(key,manifest.id,'db-chunks');
      for (const chunk of manifest.chunks) {
        const {insert,length,rowidAlias}=writers.get(chunk.table);
        for (const raw of await readChunk(archive,manifest,chunkKey,chunk)) {
          if (!Array.isArray(raw)||!Number.isSafeInteger(raw[0])||raw[0]<=(lastKeys.get(chunk.table)??0)||
            raw.length!==length+Number(rowidAlias)||(rowidAlias&&raw[0]!==raw[1])) throw new Error('Invalid stable backup cursor');
          insert.run(...raw.slice(Number(rowidAlias)).map(decode));
          lastKeys.set(chunk.table,raw[0]);
        }
      }
      db.exec('DELETE FROM sqlite_sequence');
      const sequence=db.prepare('INSERT INTO sqlite_sequence(name,seq) VALUES (?,?)');
      for (const row of manifest.sequences) sequence.run(row.name,row.seq);
      db.exec("INSERT INTO search_fts(rowid,body) SELECT rowid,body FROM search_documents WHERE kind='post'; "
        +"INSERT INTO album_fts(rowid,body) SELECT rowid,body FROM search_documents WHERE kind='album'; "
        +'INSERT INTO audio_search_fts(rowid,body) SELECT rowid,body FROM audio_search_documents');
      for (const type of ['index','view','trigger']) {
        for (const entry of manifest.schema.filter(entry=>entry.type===type)) db.exec(entry.sql);
      }
      const restored=schemaAndCounts(db,await migrations());
      if (JSON.stringify(restored.counts)!==JSON.stringify(manifest.counts) ||
        JSON.stringify(schemaIdentity(restored.schema))!==JSON.stringify(schemaIdentity(manifest.schema))) throw new Error('Restored database does not match archive');
      applyRecovery(db,events,trustedHead.through);
      if (db.prepare('PRAGMA foreign_key_check').get()||db.prepare('PRAGMA quick_check').get().quick_check!=='ok')
        throw new Error('Restored database integrity check failed');
      db.exec('COMMIT');
    } finally {db.close();}
    await rename(temporary,target);
  } catch (error) {
    await rm(target,{force:true});
    throw error;
  } finally {
    await rm(temporary,{force:true});
    await rm(temporary+'-journal',{force:true});
  }
  return {digest:signature,events:events.length,counts:manifest.counts};
}

async function run() {
  const [action,location,...rest]=process.argv.slice(2);
  const hex=process.env.SORAMARU_BACKUP_KEY;
  if (!hash.test(hex??'')) throw new Error('Provide a local 32-byte archive key through the process environment');
  const key=Buffer.from(hex,'hex');
  if (action==='create'&&rest.length===3) {
    const [archive,checkpointFile,time]=rest;
    const baseline=JSON.parse(await readFile(await privatePath(checkpointFile),'utf8'));
    const result=await createChunkBackup({source:location,archive,key,at:Number(time),baseline});
    globalThis.console.log('Encrypted backup complete',result.id,result.chunks.length);
  } else if (action==='verify'&&rest.length===0) {
    const {manifest,signature}=await verifyChunkBackup(location,key);
    globalThis.console.log('Authenticated backup',manifest.id,signature,manifest.chunks.length);
  } else if (action==='journal'&&rest.length===3) {
    const [archive,journalFile,independentHeadFile]=rest;
    const {manifest}=await verifyChunkBackup(archive,key);
    const journalKey=readJournalKey(key);
    const source=new DatabaseSync(await privatePath(location),{readOnly:true});
    const through=Date.now();
    try {
      source.exec('PRAGMA query_only=ON; BEGIN');
      const entries=collectRecoveryEvents(source,manifest.at,through);
      const {journal,head}=sealJournal(journalKey,manifest.baseline,manifest.at,through,entries);
      const journalPath=await privatePath(journalFile),headPath=await privatePath(independentHeadFile);
      if (dirname(journalPath)===dirname(headPath)) throw new Error('Keep the trusted head outside the journal directory');
      for (const [path,data] of [[journalPath,journal],[headPath,head]]) {
        const file=await open(path,'wx',0o600);
        try {await file.writeFile(JSON.stringify(data));await file.sync();} finally {await file.close();}
      }
      globalThis.console.log('Synthetic restriction journal recorded',entries.length);
    } finally {source.close();}
  } else if (action==='register'&&rest.length===1) {
    const {manifest,signature}=await verifyChunkBackup(location,key);
    const [actor]=rest,slot=testSlot();
    if (!isId(actor)) throw new Error('Invalid synthetic recovery operator');
    const runtime=simulator('test',{persist:true,slot});
    try {
      const db=await runtime.getD1Database('DB');
      const id=randomUUID(),now=Date.now();
      const inserted=await db.prepare(`INSERT INTO staff_backup_manifests
        SELECT ?1,?2,?3,?4,?5,?6 WHERE EXISTS(SELECT 1 FROM members m JOIN role_grants g ON g.member_id=m.id
          JOIN staff_scopes s ON s.grant_id=g.id AND s.scope='recovery' WHERE m.id=?2 AND m.state='active'
          AND g.role='administrator' AND g.revoked_at IS NULL AND g.starts_at<=?5 AND (g.ends_at IS NULL OR g.ends_at>?5))
        RETURNING id`).bind(id,actor,signature,schemaVersion,now,manifest.at).all();
      if (!inserted.results.length) throw new Error('Synthetic recovery operator required');
      globalThis.console.log('Verified backup registered',id);
    } finally {await runtime.dispose();}
  } else if (action==='restore-approved'&&rest.length===4) {
    const [caseId,target,journalFile,headFile]=rest,slot=testSlot();
    if (!isId(caseId)) throw new Error('Invalid recovery case');
    const journalKey=readJournalKey(key);
    const journal=JSON.parse(await readBounded(await privatePath(journalFile),32_000_000));
    const trustedHead=JSON.parse(await readBounded(await privatePath(headFile),2048));
    const runtime=simulator('test',{persist:true,slot});
    try {
      const db=await runtime.getD1Database('DB');
      const approval=await db.prepare(`SELECT b.sha256 FROM staff_recovery_cases r JOIN staff_backup_manifests b ON b.id=r.subject_id
        WHERE r.id=? AND r.kind='restore' AND r.state='approved' AND r.reviewed_by<>r.requested_by AND b.schema_version=?`)
        .bind(caseId,schemaVersion).first();
      if (!approval) throw new Error('Verified backup and independent approval required');
      const result=await restoreChunkBackup({archive:location,target,key,journalKey,journal,trustedHead,approvedDigest:approval.sha256});
      globalThis.console.log('Isolated restore verified; restrictions replayed',result.events);
    } finally {await runtime.dispose();}
  } else {
    throw new Error('Choose create, verify, journal, register, or restore-approved (BACKUP_FORMAT_GUIDE.md)');
  }
}

function testSlot() {
  const slot=process.env.SORAMARU_BACKUP_TEST_SLOT;
  if (!isId(slot??'')) throw new Error('A dedicated synthetic test slot is required');
  return slot;
}

function readJournalKey(key) {
  const hex=process.env.SORAMARU_JOURNAL_KEY;
  if (!hash.test(hex??'')||hex===key.toString('hex')) throw new Error('An independent local journal key is required');
  return Buffer.from(hex,'hex');
}

if (process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) await run();

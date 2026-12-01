import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { privatePath, readBounded } from './chunk-backup.mjs';
import { officialGrant, officialVisibility } from '../services/api/src/official-authorization.ts';
import { rewardVisible } from '../services/api/src/reward-access.ts';

const {Buffer}=globalThis;
const maxBytes=26_214_400, maxManifest=24_000_000;
const sha=/^[a-f0-9]{64}$/;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

function keys(key,id) {
  if (!(key instanceof Uint8Array)||key.byteLength!==32||!/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid media archive key');
  return Object.fromEntries(['object','manifest'].map(label=>[label,Buffer.from(hkdfSync('sha256',key,Buffer.from(id),'soramaru-r2-v2:'+label,32))]));
}

const active=(expr)=>"EXISTS(SELECT 1 FROM members m WHERE m.id="+expr+" AND m.state='active')";
const post=(expr)=>expr+".state='approved' AND "+active(expr+'.author_id')+" AND "+officialVisibility(expr+'.id','?2');
const official="c.state='approved' AND c.visibility='members' AND "+active('c.publisher_id')+
  " AND "+officialVisibility('c.id','?2');
const enrolled=(kind,alias='a')=>officialGrant('c.publisher_id',alias+'.identity_id',"'"+kind+"'",'?2');
const references=[
  ["SELECT 'post' kind,p.id FROM post_media x JOIN posts p ON p.id=x.post_id WHERE x.media_id=?1 AND "+post('p')],
  ["SELECT 'profile',p.member_id FROM member_profiles p WHERE p.avatar_media_id=?1 AND "+active('p.member_id')],
  ["SELECT 'comment',c.id FROM comment_media x JOIN comments c ON c.id=x.comment_id JOIN posts p ON p.id=c.post_id "+
    "WHERE x.media_id=?1 AND c.state='approved' AND "+active('c.author_id')+" AND "+post('p')],
  ["SELECT 'album',c.id FROM photo_album_items x JOIN content_items c ON c.id=x.album_id JOIN photo_albums a ON a.content_id=c.id "+
    "WHERE x.media_id=?1 AND a.rights_state IN ('synthetic','approved') AND "+official+" AND "+enrolled('gallery')],
  ["SELECT 'audio',c.id FROM audio_catalog a JOIN content_items c ON c.id=a.content_id WHERE "+
    "(a.cover_id=?1 OR EXISTS(SELECT 1 FROM audio_tracks t WHERE t.media_id=?1 AND t.content_id=c.id)) AND "+
    "a.rights_state IN ('synthetic','approved') AND (a.rights_expires_at IS NULL OR a.rights_expires_at>?2) AND "+
    official+" AND "+officialGrant('c.publisher_id','a.identity_id','c.kind','?2')],
  ["SELECT 'badge',d.badge_id FROM badge_details d JOIN badge_catalog b ON b.id=d.badge_id WHERE d.media_id=?1 "+
    "AND b.state='approved' AND "+rewardVisible('d','badge','?2')],
  ["SELECT 'card',t.id FROM card_templates t WHERE t.media_id=?1 AND t.state='released' AND "+rewardVisible('t','card','?2')],
  ["SELECT 'notice',c.id FROM content_items c JOIN official_publications p ON p.id=c.id "+
    "WHERE c.kind='notice' AND json_extract(p.body,'$.coverId')=?1 AND "+official+" AND "+enrolled('notice','p')],
].flat();

function plan(db,now) {
  const selection=db.prepare("SELECT DISTINCT m.id,m.object_key AS objectKey,m.actual_bytes AS bytes,m.mime,m.sha256,"+
    "m.version,r.state,coalesce(m.variant_of,m.id) AS root FROM media_objects m JOIN media_reservations r ON r.id=m.id "+
    "JOIN media_reservations origin ON origin.id=coalesce(m.variant_of,m.id) AND origin.owner_id=r.owner_id "+
    "WHERE r.state IN ('approved','attached') AND origin.state IN ('approved','attached') AND "+active('r.owner_id')+" ORDER BY m.id");
  const uses=db.prepare(references.join(' UNION ALL ')+' ORDER BY 1,2 LIMIT 513');
  return function* inventory() {
    for (const row of selection.iterate()) {
      const parents=uses.all({'1':row.root,'2':now});
      if (parents.length>512) throw new Error('Media reference set exceeds verification bound');
      if (parents.length) yield {...row,parents,rights:'eligible',copy:'verified'};
    }
  };
}

async function boundedBody(object,size) {
  const target=Buffer.allocUnsafe(size);
  let offset=0;
  for await (const part of object.body) {
    if (offset+part.byteLength>size) throw new Error('Media body exceeds declared size');
    target.set(part,offset);
    offset+=part.byteLength;
  }
  if (offset!==size) throw new Error('Media body truncated');
  return target;
}

function aad(manifest,row) {
  return Buffer.from(JSON.stringify(['soramaru-r2',manifest.id,manifest.databaseDigest,manifest.at,row]));
}

async function objectBytes(bucket,row) {
  const object=await bucket.get(row.objectKey);
  if (!object||object.size!==row.bytes||object.customMetadata?.sha256!==row.sha256||object.httpMetadata?.contentType!==row.mime) {
    if (object) await object.body.cancel().catch(()=>undefined);
    throw new Error('Missing media or inconsistent object metadata');
  }
  const bytes=await boundedBody(object,row.bytes);
  if (hash(bytes)!==row.sha256) throw new Error('Media content checksum mismatch');
  return bytes;
}

export async function createMediaBackup({directory,database,bucket,key,databaseDigest,at}) {
  directory=await privatePath(directory);
  if (!sha.test(databaseDigest)||!Number.isSafeInteger(at)||at<0) throw new Error('Invalid paired database backup');
  await mkdir(directory,{mode:0o700});
  const manifest={format:2,id:randomUUID(),databaseDigest,at,objects:[]};
  const secret=keys(key,manifest.id);
  for (const row of plan(database,at)()) {
    if (row.bytes<1||row.bytes>maxBytes||!sha.test(row.sha256)) throw new Error('Media exceeds backup object bounds');
    const bytes=await objectBytes(bucket,row);
    const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',secret.object,nonce);
    cipher.setAAD(aad(manifest,row));
    const encrypted=Buffer.concat([cipher.update(bytes),cipher.final(),cipher.getAuthTag()]);
    await writeFile(join(directory,row.id+'.bin'),encrypted,{flag:'wx',mode:0o600});
    manifest.objects.push({row,nonce:nonce.toString('hex'),sha256:hash(encrypted)});
  }
  const payload=JSON.stringify(manifest);
  if (Buffer.byteLength(payload)>maxManifest) throw new Error('Media backup manifest exceeds its bounded size');
  const signature=createHmac('sha256',secret.manifest).update(payload).digest('hex');
  await writeFile(join(directory,'manifest.json'),JSON.stringify({manifest,signature}),{flag:'wx',mode:0o600});
  return {objects:manifest.objects.length,signature};
}

function equalMetadata(left,right) {
  return ['objectKey','bytes','version','mime','sha256','root'].every(field=>left[field]===right[field]);
}

export async function restoreMediaBackup({directory,database,bucket,key,databaseDigest,approvedDigest,now}) {
  directory=await privatePath(directory);
  const raw=await readBounded(join(directory,'manifest.json'),maxManifest+1024);
  const {manifest,signature}=JSON.parse(raw);
  const secret=keys(key,manifest.id);
  const expected=createHmac('sha256',secret.manifest).update(JSON.stringify(manifest)).digest();
  if (manifest.format!==2||manifest.databaseDigest!==databaseDigest||signature!==approvedDigest||
    !sha.test(signature)||!timingSafeEqual(expected,Buffer.from(signature,'hex'))) throw new Error('Media manifest authentication failed');
  const eligible=new Map(Array.from(plan(database,now)(),row=>[row.id,row]));
  const selected=[];
  const nonces=new Set();
  for (const entry of manifest.objects) {
    const {row,nonce}=entry;
    if (row.objectKey!=='objects/'+row.id||!/^[a-f0-9-]{36}$/.test(row.id)||
      !/^[a-f0-9]{24}$/.test(nonce)||nonces.has(nonce)||row.bytes<1||row.bytes>maxBytes) throw new Error('Invalid media archive entry');
    nonces.add(nonce);
    const current=eligible.get(row.id);
    if (!current) {
      if(await bucket.head(row.objectKey)) throw new Error('Excluded media is present in the restore target');
      continue;
    }
    if (!equalMetadata(row,current)) throw new Error('Restored media version or attributes differ');
    eligible.delete(row.id);
    selected.push(entry);
  }
  if (eligible.size) throw new Error('Required media is missing from backup');
  const verify=async ({row,nonce,sha256})=>{
    const encrypted=await readBounded(join(directory,row.id+'.bin'),row.bytes+16);
    if (encrypted.length!==row.bytes+16||hash(encrypted)!==sha256) throw new Error('Media backup checksum mismatch');
    const cipher=createDecipheriv('aes-256-gcm',secret.object,Buffer.from(nonce,'hex'));
    cipher.setAAD(aad(manifest,row));
    cipher.setAuthTag(encrypted.subarray(-16));
    const bytes=Buffer.concat([cipher.update(encrypted.subarray(0,-16)),cipher.final()]);
    if (hash(bytes)!==row.sha256) throw new Error('Restored media content checksum mismatch');
    return bytes;
  };
  for (const entry of selected) await verify(entry);
  let restored=0;
  for (const entry of selected) {
    const {row}=entry;
    const bytes=await verify(entry);
    const inserted=await bucket.put(row.objectKey,bytes,{onlyIf:{etagDoesNotMatch:'*'},
      customMetadata:{sha256:row.sha256},httpMetadata:{contentType:row.mime}});
    if (!inserted) await objectBytes(bucket,row);
    restored++;
  }
  return {restored,excluded:manifest.objects.length-selected.length};
}

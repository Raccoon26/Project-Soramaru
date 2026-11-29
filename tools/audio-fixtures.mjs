import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {mkdir,readFile,rename,stat,unlink,writeFile} from 'node:fs/promises';
import process from 'node:process';
import {URL,fileURLToPath,pathToFileURL} from 'node:url';
import {promisify} from 'node:util';
import {indexAudio} from '../services/api/src/audio-catalog.ts';
import {inspectAudio} from '../services/api/src/audio-format.ts';
import {MediaStore} from '../services/api/src/media.ts';
import {digest,query} from '../services/api/src/platform.ts';
import {inspectPhoto} from '../services/api/src/photo-format.ts';
import {syntheticJpeg} from './photo-fixtures.mjs';
import {migrate,simulator} from './local-backend.mjs';

const run=promisify(execFile);
const localFfmpeg=fileURLToPath(new URL('../.local/sdk/ffmpeg/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe',import.meta.url));
export const ffmpeg=process.env.SORAMARU_FFMPEG ?? (existsSync(localFfmpeg)?localFfmpeg:'ffmpeg');
const root=new URL('../.local/dev-09-audio/',import.meta.url);

export async function createAudio(seconds,bitrate,hz=440,progressive=true) {
  if(!Number.isInteger(seconds)||seconds<1||seconds>3600||![96,128].includes(bitrate))
    throw new RangeError('Invalid synthetic audio settings');
  // Use a distinct, deterministic tone and quiet pink noise, never recordings.
  await mkdir(root,{recursive:true});
  const file=new URL('tone-'+seconds+'s-'+bitrate+'k-'+hz+(progressive?'':'-tail')+'.m4a',root);
  if(!existsSync(file)) {
    const path=fileURLToPath(new URL(randomUUID()+'.m4a',root));
    try {
      await run(ffmpeg,['-v','error','-nostdin','-y','-f','lavfi','-i',
      `sine=frequency=${hz}:sample_rate=48000:duration=${seconds}`,
      '-f','lavfi','-i',`anoisesrc=color=pink:r=48000:d=${seconds}:a=0.06:s=0909`,
      '-filter_complex','amix=inputs=2:normalize=0','-map_metadata','-1','-map_chapters','-1',
      '-ac','1','-c:a','aac','-profile:a','aac_low','-b:a',bitrate+'k',...(progressive?['-movflags','+faststart']:[]),path],
      {timeout:180000,windowsHide:true});
      await rename(path,file);
    } finally {
      await unlink(path).catch(()=>undefined);
    }
  }
  return file;
}

const prefix='09000000-0000-4000-8000-';
const fixture=n=>prefix+String(n).padStart(12,'0');
export const syntheticVoice=fixture(6);
export const syntheticRadio=fixture(7);
export const syntheticArtist=fixture(1);
export const syntheticTrack=fixture(11);

export async function seedAudio(env,now=Date.now()) {
  const db=env.DB;
  const [artist,grantor,reviewer,identity,role]=[1,2,3,4,5].map(fixture);
  if(await query(db,'SELECT id FROM content_items WHERE id=?',syntheticVoice).first()) return;
  await db.batch([artist,grantor,reviewer].flatMap((id,index)=>[
    query(db,'INSERT INTO member_numbers VALUES (?,0) ON CONFLICT DO NOTHING','AUDFIX000'+index),
    query(db,"INSERT INTO members(id,auth_uid,member_no,state,joined_at,updated_at) VALUES (?,NULL,?,'active',0,0) ON CONFLICT DO NOTHING",
      id,'AUDFIX000'+index),
  ]));
  await db.batch([
    query(db,"INSERT INTO official_identities VALUES (?,?,'合成音声担当',1) ON CONFLICT DO NOTHING",identity,artist),
    query(db,"INSERT INTO role_grants VALUES (?,?,'artist',?,?,0,NULL,NULL) ON CONFLICT DO NOTHING",role,artist,grantor,reviewer),
  ]);
  const owner={id:artist,sessionId:artist,role:'artist'};
  const store=new MediaStore(env,()=>now);
  let cover=null;
  for(const purpose of ['gallery','thumbnail']) {
    const side=purpose==='gallery'?320:160;
    const bytes=syntheticJpeg(side,side*9/16,53);
    const reservation=await store.reserve(owner,'fixture-audio-cover-'+purpose,bytes.byteLength,'image/jpeg',{
      purpose,hash:await digest(bytes),variant:cover,
    });
    if(reservation.state==='reserved') await store.quarantine(owner,reservation.id,bytes);
    await store.approve(owner,reservation.id,async data=>inspectPhoto(data,purpose));
    if(purpose==='gallery') cover=reservation.id;
  }
  const stmts=[];
  for(const [id,kind,title,description,tracks] of [
    [syntheticVoice,'voice','空色ボイス','合成音源で楽しむソラの便り',[[11,10,96,440],[12,60,96,490]]],
    [syntheticRadio,'radio','星空ラジオ','夜空の合成テスト放送',[[13,10,128,555]]],
  ]) {
    stmts.push(query(db,"INSERT INTO content_items VALUES (?,?,?,?,'approved','members',?,?,?,1)",id,artist,kind,title,now,now,now));
    stmts.push(query(db,"INSERT INTO audio_catalog(content_id,identity_id,cover_id,description,rights_state,stream_allowed,download_allowed) VALUES (?,?,?,?,'synthetic',1,0)",
      id,identity,cover,description));
    const labels=[];
    for(const [position,[number,seconds,bitrate,hz]] of tracks.entries()) {
      const file=await createAudio(seconds,bitrate,hz);
      const bytes=Uint8Array.from(await readFile(file)).buffer;
      const details=inspectAudio(bytes);
      if(!details) throw new Error('Synthetic audio failed structural validation');
      await run(ffmpeg,['-v','error','-nostdin','-xerror','-i',fileURLToPath(file),'-f','null','-'],{timeout:45000,windowsHide:true});
      const reservation=await store.reserve(owner,'fixture-audio-'+number,bytes.byteLength,'audio/mp4');
      if(reservation.state==='reserved') await store.quarantine(owner,reservation.id,bytes);
      await store.approve(owner,reservation.id,async data=>inspectAudio(data)!==null);
      const name='星の合成トラック '+(position+1);
      labels.push(name);
      stmts.push(query(db,'INSERT INTO audio_tracks VALUES (?,?,?,?,?,?,?,?,?)',fixture(number),id,position,name,reservation.id,
        details.durationMs,details.sampleRate,details.channels,bitrate));
    }
    stmts.push(indexAudio(db,id,kind,1,title,description,labels));
  }
  await db.batch(stmts);
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  if(process.argv[2]==='sizes') {
    const values=[];
    for(const length of [10,60,300,1800,3600]) for(const kbps of [96,128]) {
      const file=await createAudio(length,kbps);
      const bytes=(await stat(file)).size;
      values.push({seconds:length,kbps,bytes,actualKbps:Math.round(bytes*8/length/1000*100)/100});
    }
    await writeFile(new URL('encoding-sizes.json',root),JSON.stringify(values,null,2)+'\n');
    globalThis.console.table(values);
  } else {
    const runtime=simulator('local',{persist:true});
    try {
      const DB=await runtime.getD1Database('DB');
      await migrate(DB);
      await seedAudio({APP_ENV:'local',DB,PRIVATE_MEDIA:await runtime.getR2Bucket('PRIVATE_MEDIA'),
        QUARANTINE:await runtime.getR2Bucket('QUARANTINE')});
      if(process.argv[2]==='download') {
        await query(DB,"UPDATE audio_catalog SET download_allowed=1 WHERE content_id=? AND rights_state='synthetic'",syntheticVoice).run();
      }
      globalThis.console.log('Local synthetic VOICE and RADIO ready');
    } finally {await runtime.dispose();}
  }
}

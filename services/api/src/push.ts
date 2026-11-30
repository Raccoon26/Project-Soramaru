import {base64url} from './firebase.ts';
import {query,digest,isId,type Database} from './platform.ts';
import {enqueue,type Handlers} from './jobs.ts';
import type {MembershipContext} from './membership-store.ts';
import {rewardSession} from './reward-member.ts';
import {notificationVisible} from './notifications.ts';
import {HttpError} from './http.ts';

const encoder=new TextEncoder();
const decoder=new TextDecoder('utf-8',{fatal:true});
const stale=30*86_400_000;
export type PushResult={state:'sent'|'retry'|'invalid'|'failed';retryAfter?:number};
export type PushSender=(token:string,message:{id:string;channel:string})=>Promise<PushResult>;

export async function pushStorageKey(secret:Uint8Array<ArrayBuffer>) {
  if(secret.byteLength!==32) throw new Error('Push key not configured');
  return crypto.subtle.importKey('raw',secret,'AES-GCM',false,['encrypt','decrypt']);
}

async function encrypt(token:string,installation:string,key:CryptoKey) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(installation)},key,encoder.encode(token));
  return base64url(iv)+'.'+base64url(new Uint8Array(data));
}

function decode(raw:string) {
  return Uint8Array.from(atob(raw.replaceAll('-','+').replaceAll('_','/')),x=>x.charCodeAt(0));
}

async function decrypt(raw:string,installation:string,key:CryptoKey) {
  const [iv,data]=raw.split('.');
  if(!iv||!data) throw new Error('Invalid push registration');
  return decoder.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(iv),additionalData:encoder.encode(installation)},key,decode(data)));
}

export async function setInstallation(db:Database,actor:MembershipContext,id:string,now:number,body:Record<string,unknown>,key:CryptoKey) {
  const {platform,token,permission}=body;
  if(Object.keys(body).length!==3||platform!=='android'&&platform!=='ios'||
    permission!=='authorized'&&permission!=='provisional'||typeof token!=='string'||!/^[A-Za-z0-9_:-]{20,1024}$/.test(token))
    throw new HttpError(400,'invalid_request');
  const tokenDigest=await digest(token);
  const guard=rewardSession(actor,8);
  const existing=await query(db,`SELECT token_digest FROM push_installations WHERE id=? AND member_id=? AND session_id=?
    AND permission=? AND platform=? AND updated_at>?`,id,actor.member.id,actor.session.id,permission,platform,now-86_400_000)
    .first<{token_digest:string}>();
  if(existing?.token_digest===tokenDigest) return;
  const encrypted=await encrypt(token,id,key);
  await db.batch([
    // A rotated installation with the same token replaces old delivery state.
    query(db,`DELETE FROM push_installations WHERE token_digest=?7 AND id<>?2 AND ${guard.sql}
      AND NOT EXISTS(SELECT 1 FROM push_installations WHERE id=?2 AND member_id<>?3)`,
    now,id,actor.member.id,actor.session.id,platform,permission,tokenDigest,...guard.values),
    query(db,`INSERT INTO push_installations(id,member_id,session_id,platform,permission,token_digest,encrypted_token,updated_at)
      SELECT ?2,?3,?4,?5,?6,?7,?13,?1 WHERE ${guard.sql}
      ON CONFLICT(id) DO UPDATE SET member_id=excluded.member_id,session_id=excluded.session_id,platform=excluded.platform,permission=excluded.permission,
        token_digest=excluded.token_digest,encrypted_token=excluded.encrypted_token,updated_at=excluded.updated_at,version=push_installations.version+1
      WHERE member_id=excluded.member_id OR token_digest=excluded.token_digest`,
    now,id,actor.member.id,actor.session.id,platform,permission,tokenDigest,...guard.values,encrypted),
  ]);
}

export function deleteInstallation(db:Database,actor:MembershipContext,id:string) {
  return query(db,'DELETE FROM push_installations WHERE id=? AND member_id=? AND session_id=?',id,actor.member.id,actor.session.id).run();
}

export function fcmSender(project:string,accessToken:()=>Promise<string>,fetcher:typeof fetch=fetch):PushSender {
  if(!/^[a-z][a-z0-9-]{4,29}$/.test(project)||project.startsWith('demo-')) throw new Error('FCM project not configured');
  return async (token,message)=>{
    let response:Response;
    try {
      const authorization=await accessToken();
      response=await fetcher('https://fcm.googleapis.com/v1/projects/'+project+'/messages:send',{
        method:'POST',redirect:'manual',signal:AbortSignal.timeout(6000),
        headers:{'authorization':'Bearer '+authorization,'content-type':'application/json'},
        body:JSON.stringify({message:{token,data:{notificationId:message.id},
          notification:{title:'ぐーもるそらまる',body:'新しいお知らせがあります'},
          android:{priority:'normal',ttl:'600s',notification:{channel_id:message.channel,tag:message.id}},
          apns:{headers:{'apns-push-type':'alert','apns-priority':'10','apns-collapse-id':message.id},
            payload:{aps:{'thread-id':message.channel}}}}}),
      });
    } catch {return {state:'retry'};}
    if(response.ok) return {state:'sent'};
    let code:unknown;
    try {
      const payload=await response.json() as {error?:{details?:{errorCode?:unknown}[]}};
      code=payload.error?.details?.find(detail=>typeof detail.errorCode==='string')?.errorCode;
    } catch { /* Provider errors are never echoed. */ }
    if(response.status===404&&code==='UNREGISTERED') return {state:'invalid'};
    if(response.status===429||response.status>=500) {
      const header=response.headers.get('Retry-After');
      const retryAfter=header===null?0:/^\d+$/.test(header)?Number(header)*1000:Date.parse(header)-Date.now();
      return {state:'retry',retryAfter:Math.min(86_400_000,Math.max(response.status===429?60_000:0,Number.isFinite(retryAfter)?retryAfter:0))};
    }
    return {state:'failed'};
  };
}

export async function queuePersonalPush(db:Database,notificationId:string,now:number,cutoff:number) {
  await db.batch([query(db,`INSERT INTO push_attempts
    SELECT n.id,p.id,p.version,'queued',0,?2,?2
    FROM notifications n JOIN push_installations p ON p.member_id=n.recipient_id
    JOIN notification_preferences pref ON pref.member_id=p.member_id AND pref.enabled=1
    WHERE n.id=?1 AND coalesce((SELECT created_at FROM outbox WHERE id=n.id),n.created_at)>=max(?3,?2-3600000)
      AND p.updated_at>?2-?4
      AND NOT EXISTS(SELECT 1 FROM json_each(pref.muted) WHERE value=n.event_kind)
    ORDER BY p.updated_at DESC LIMIT 20 ON CONFLICT DO NOTHING`,notificationId,now,cutoff,stale),
  query(db,`INSERT INTO scheduled_jobs(id,kind,dedupe_key,payload,state,run_at)
    SELECT ?4,'push_fanout','push:fanout:'||n.id,json_object('id',n.id),'ready',?2
    FROM notifications n JOIN outbox o ON o.id=n.id WHERE n.id=?1 AND n.recipient_id IS NULL
      AND o.created_at>=max(?3,?2-3600000) ON CONFLICT DO NOTHING`,notificationId,now,cutoff,crypto.randomUUID())]);
}

export function pushFanout(db:Database,clock=Date.now):Handlers {
  return {push_fanout:async (payload,jobId)=>{
    const data=payload as {id:string;after?:string};
    if(!isId(data.id)||data.after!==undefined&&!isId(data.after)) throw new Error('Invalid fanout job');
    const now=clock();
    const rows=(await query(db,`SELECT p.id,p.version FROM push_installations p
      JOIN notification_preferences pref ON pref.member_id=p.member_id AND pref.enabled=1
      JOIN member_sessions s ON s.id=p.session_id AND s.member_id=p.member_id
      JOIN members m ON m.id=p.member_id AND m.state='active'
      JOIN notifications n ON n.id=?1 AND n.recipient_id IS NULL JOIN outbox o ON o.id=n.id
      WHERE p.id>?2 AND p.updated_at>?3-?4 AND o.created_at>?3-3600000 AND s.revoked_at IS NULL AND s.expires_at>?3
        AND NOT EXISTS(SELECT 1 FROM json_each(pref.muted) WHERE value=n.event_kind)
      ORDER BY p.id LIMIT 13`,data.id,data.after??'',now,stale).all<{id:string;version:number}>()).results;
    const selected=rows.slice(0,12);
    if(!selected.length) return;
    await db.batch([...selected.map(item=>query(db,`INSERT INTO push_attempts VALUES (?,?,?,'queued',0,?,?) ON CONFLICT DO NOTHING`,
      data.id,item.id,item.version,now,now)),
    ...(rows.length>12?[enqueue(db,'push_fanout','push:next:'+jobId,{id:data.id,after:selected.at(-1)!.id},now)]:[])]);
  }};
}

export async function deliverPendingPush(db:Database,key:CryptoKey,send:PushSender,now:number) {
  const attempts=(await query(db,`UPDATE push_attempts SET state='sending',attempts=attempts+1,retry_at=?1+60000,updated_at=?1
    WHERE (notification_id,installation_id) IN (SELECT notification_id,installation_id FROM push_attempts
      WHERE state IN ('queued','retry','sending') AND attempts<5 AND retry_at<=?1
      ORDER BY retry_at LIMIT 4)
    RETURNING notification_id AS notification,installation_id AS installation,attempts,token_version AS version`,now).all<{
      notification:string;installation:string;attempts:number;version:number;
    }>()).results;
  for(const attempt of attempts) {
    const installation=await query(db,`SELECT p.member_id AS member,p.encrypted_token AS ciphertext FROM push_installations p
      JOIN member_sessions s ON s.id=p.session_id AND s.member_id=p.member_id
      JOIN notification_preferences pref ON pref.member_id=p.member_id AND pref.enabled=1
      JOIN notifications n ON n.id=?3 AND (n.recipient_id=p.member_id OR n.recipient_id IS NULL)
      JOIN members m ON m.id=p.member_id AND m.state='active'
      WHERE p.id=?1 AND p.version=?2 AND p.updated_at>?4-?5 AND s.expires_at>?4 AND s.revoked_at IS NULL
        AND s.firebase_auth_at>=m.revoked_before AND n.created_at>?4-3600000 AND
        NOT EXISTS(SELECT 1 FROM json_each(pref.muted) WHERE value=n.event_kind)
        AND EXISTS(SELECT 1 FROM feature_flags WHERE name='notifications_enabled' AND enabled=1)`,
    attempt.installation,attempt.version,attempt.notification,now,stale).first<{member:string;ciphertext:string}>();
    const item=installation?await notificationVisible(db,installation.member,attempt.notification,now):null;
    let result:PushResult|{state:'skipped'}={state:'skipped'};
    if(installation&&item) {
      const channel=['voice','radio','word'].includes(item.targetKind)?'audio':item.kind.startsWith('official.')?'official':item.targetKind==='card'||item.targetKind==='badge'?'rewards':
        item.targetKind==='personal'?'service':'community';
      try { result=await send(await decrypt(installation.ciphertext,attempt.installation,key),{id:attempt.notification,channel}); }
      catch { result={state:'retry'}; }
    }
    if(result.state==='invalid') {
      await query(db,'DELETE FROM push_installations WHERE id=? AND version=?',attempt.installation,attempt.version).run();
    } else {
      const retry=result.state==='retry'&&attempt.attempts<5;
      const delay=retry?Math.max((result as PushResult).retryAfter??0,1000*2**attempt.attempts+Math.floor(Math.random()*500)):0;
      await query(db,`UPDATE push_attempts SET state=?1,retry_at=?2,updated_at=?3 WHERE notification_id=?4 AND installation_id=?5
        AND state='sending' AND attempts=?6`,retry?'retry':result.state==='retry'?'failed':result.state,
      now+delay,now,attempt.notification,attempt.installation,attempt.attempts).run();
    }
  }
  await query(db,`UPDATE push_attempts SET state='failed',updated_at=?1 WHERE (notification_id,installation_id) IN
    (SELECT notification_id,installation_id FROM push_attempts WHERE state='sending' AND attempts=5 AND retry_at<=?1 LIMIT 10)`,now).run();
}

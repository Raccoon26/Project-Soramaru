import {HttpError} from './http.ts';
import {enqueue,type JobKind,type Handlers} from './jobs.ts';
import {MediaStore} from './media.ts';
import {digest,query,isId,type Env,type Database} from './platform.ts';
import type {FirebaseIdentity} from './firebase.ts';

export type DeleteIdentity=(uid:string)=>Promise<void>;
const receiptPattern=/^[A-Za-z0-9_-]{43}$/;
const days=86_400_000;

export async function deletionReceipt(db:Database,receipt:string,now:number) {
  if(!receiptPattern.test(receipt)) throw new HttpError(404,'not_found');
  const row=await query(db,`SELECT r.id,r.requested_at AS requestedAt,p.stage FROM deletion_progress p
    JOIN deletion_requests r ON r.id=p.request_id WHERE p.receipt_digest=? AND p.receipt_expires_at>?`,
  await digest(receipt),now).first<{id:string;requestedAt:number;stage:string}>();
  if(!row) throw new HttpError(404,'not_found');
  return row;
}

export async function requestDeletion(db:Database,identity:FirebaseIdentity,receipt:string,now:number,appSession?:string) {
  if(!receiptPattern.test(receipt)) throw new HttpError(400,'invalid_request');
  if(!identity.verifiedEmail||identity.authAt>now||now-identity.authAt>300_000) throw new HttpError(401,'recent_auth_required');
  const receiptDigest=await digest(receipt);
  const id=crypto.randomUUID();
  const guard=appSession===undefined?'1':`EXISTS(SELECT 1 FROM member_sessions s WHERE s.member_id=m.id
    AND s.session_hash=?5 AND s.revoked_at IS NULL AND s.expires_at>?2 AND s.firebase_auth_at BETWEEN max(m.revoked_before,?6) AND ?4)`;
  if(appSession!==undefined&&!receiptPattern.test(appSession)) throw new HttpError(401,'authentication_required');
  const owns=`SELECT member_id FROM deletion_requests WHERE id=?2`;
  const params=appSession===undefined?[]:[await digest(appSession),identity.validSince??0];
  const parts=await db.batch([
    query(db,`INSERT INTO deletion_requests(id,member_id,state,requested_at,updated_at)
      SELECT ?1,m.id,'requested',?2,?2 FROM members m WHERE m.auth_uid=?3 AND m.state NOT IN ('deleting','deleted')
        AND ?4>=m.revoked_before AND ${guard} ON CONFLICT(member_id) DO NOTHING RETURNING member_id`,
    id,now,identity.uid,identity.authAt,...params),
    query(db,`INSERT INTO deletion_progress(request_id,stage,receipt_digest,receipt_expires_at,updated_at)
      SELECT id,'database',?3,?4,?1 FROM deletion_requests WHERE id=?2`,now,id,receiptDigest,now+45*days),
    query(db,`UPDATE members SET state='deleting',revoked_before=max(revoked_before,?1),updated_at=?1,version=version+1
      WHERE id IN (${owns})`,now,id),
    query(db,`UPDATE member_sessions SET revoked_at=max(created_at,?1) WHERE member_id IN (${owns}) AND revoked_at IS NULL`,now,id),
    query(db,`UPDATE staff_sessions SET revoked_at=?1 WHERE member_id IN (${owns}) AND revoked_at IS NULL`,now,id),
    query(db,`DELETE FROM staff_registration_slots WHERE ?1>=0 AND member_id IN (${owns})`,now,id),
    query(db,`UPDATE role_grants SET revoked_at=max(starts_at,?1) WHERE member_id IN (${owns}) AND revoked_at IS NULL`,now,id),
    query(db,`UPDATE content_operator_grants SET revoked_at=max(starts_at,?1) WHERE member_id IN (${owns}) AND revoked_at IS NULL`,now,id),
    query(db,`UPDATE official_identities SET active=0 WHERE ?1>=0 AND member_id IN (${owns})`,now,id),
    query(db,`DELETE FROM push_installations WHERE ?1>=0 AND member_id IN (${owns})`,now,id),
    query(db,`INSERT INTO scheduled_jobs(id,kind,dedupe_key,payload,required,state,run_at,max_attempts)
      SELECT ?2,'member_deletion','deletion:'||member_id,json_object('memberId',member_id),1,'ready',?1,10
      FROM deletion_requests WHERE id=?2 ON CONFLICT(dedupe_key) DO NOTHING`,now,id),
  ]);
  if(!parts[0]?.results.length) {
    const retry=await query(db,`SELECT 1 FROM deletion_progress p JOIN deletion_requests r ON r.id=p.request_id
      JOIN members m ON m.id=r.member_id WHERE m.auth_uid=? AND p.receipt_digest=?`,identity.uid,receiptDigest).first();
    if(!retry) throw new HttpError(401,'authentication_required');
  }
  return deletionReceipt(db,receipt,now);
}

const size=25;
const own=(table:string,condition:string)=>`DELETE FROM ${table} WHERE rowid IN
  (SELECT rowid FROM ${table} WHERE ${condition} LIMIT ${size})`;
const content=`SELECT id FROM posts WHERE author_id=?1 AND displayed_identity_id IS NULL
  AND NOT EXISTS(SELECT 1 FROM official_publications p WHERE p.id=posts.id)`;
const comment=`SELECT id FROM comments WHERE author_id=?1 OR post_id IN (${content})`;
const cleanup = [
  own('search_documents',`kind='member' AND target=?1 OR kind='post' AND target IN (${content})`),
  own('post_media',`post_id IN (${content})`),own('post_tags',`post_id IN (${content})`),
  own('post_photo_origins',`post_id IN (${content})`),
  own('comment_media',`comment_id IN (${comment})`),
  own('reactions',`member_id=?1 OR post_id IN (${content}) OR comment_id IN (${comment})`),
  own('favorite_posts',`owner_id=?1 OR target_id IN (${content})`),
  own('collection_entries',`post_id IN (${content})`),
  `UPDATE comments SET body='',stamp_id=NULL,state='deleted',updated_at=max(updated_at,?2),version=version+1
    WHERE rowid IN (SELECT rowid FROM comments WHERE (author_id=?1 OR post_id IN (${content}))
      AND (state<>'deleted' OR body<>'' OR stamp_id IS NOT NULL) LIMIT ${size})`,
  `UPDATE posts SET body='',content_hash=NULL,quote_post_id=NULL,quote_album_id=NULL,state='deleted',pin_rank=0,
    updated_at=max(updated_at,?2),version=version+1 WHERE rowid IN (SELECT rowid FROM posts WHERE id IN (${content})
      AND (state<>'deleted' OR body<>'' OR content_hash IS NOT NULL) LIMIT ${size})`,
  ...['collection_folders','recent_albums','favorite_tags','playlists'].map(t=>own(t,'owner_id=?1')),
  own('favorite_members','owner_id=?1 OR target_id=?1'),own('blocks','blocker_id=?1 OR blocked_id=?1'),
  ...['applied_badges','badge_awards','card_deliveries','birthday_card_opt_ins','member_profiles','terms_acceptances',
    'policy_acceptances','staff_challenges','staff_registration_slots','staff_sessions','staff_credentials','idempotency_keys','notification_reads',
    'notification_watermarks','notification_preferences','support_tickets','push_installations','member_sessions']
    .map(t=>own(t,t==='idempotency_keys'?'actor_id=?1':'member_id=?1')),
  own('notifications','recipient_id=?1 OR id IN (SELECT notification_id FROM notification_entries WHERE actor_id=?1)'),
  own('personal_notices','recipient_id=?1'),
  `UPDATE community_reports SET detail='' WHERE rowid IN
     (SELECT rowid FROM community_reports WHERE (reporter_id=?1 OR target_member_id=?1) AND detail<>'' LIMIT ${size})`,
  `UPDATE outbox SET event_payload='{}' WHERE id IN (
    SELECT id FROM outbox WHERE json_extract(event_payload,'$.recipientId')=?1
      OR json_extract(event_payload,'$.actorId')=?1 LIMIT ${size})`,
];

export function memberDeletionJobs(env:Env,removeIdentity?:DeleteIdentity,clock=Date.now):Handlers {
  const db=env.DB;
  return {member_deletion:async (payload,jobId)=>{
    const member=(payload as {memberId?:unknown}|null)?.memberId;
    if(typeof member!=='string'||!isId(member)) throw new Error('Invalid deletion job');
    const now=clock();
    await query(db,`INSERT INTO deletion_progress(request_id,stage,updated_at)
      SELECT id,'database',?2 FROM deletion_requests WHERE member_id=?1 AND state<>'completed'
      ON CONFLICT DO NOTHING`,member,now).run();
    const request=await query(db,`SELECT r.id,p.stage,p.cursor,m.auth_uid AS uid FROM deletion_requests r
      JOIN deletion_progress p ON p.request_id=r.id JOIN members m ON m.id=r.member_id
      WHERE r.member_id=? AND m.state='deleting'`,member).first<{id:string;stage:string;cursor:number;uid:string|null}>();
    if(!request||request.stage==='completed'||request.stage==='review') return;
    const advance=(stage:string,cursor:number)=>query(db,`UPDATE deletion_progress SET stage=?1,cursor=?2,updated_at=?3
      WHERE request_id=?4 AND stage=?5 AND cursor=?6`,stage,cursor,now,request.id,request.stage,request.cursor);
    if(request.stage==='database') {
      const statements=cleanup.slice(request.cursor,request.cursor+5);
      if(statements.length) {
        // Drain dependent rows before touching the rows they reference.
        // These writes are idempotent if a lease expires before progress commits.
        let next=request.cursor;
        for(const sql of statements) {
          const result=await query(db,sql,member,...(sql.includes('?2')?[now]:[])).run();
          if(result.meta.changes>=size) break;
          next++;
        }
        await db.batch([advance('database',next),
          query(db,`UPDATE deletion_requests SET state='scrubbing',updated_at=? WHERE id=? AND state<>'completed'`,now,request.id),
          enqueue(db,'member_deletion','deletion:next:'+jobId,{memberId:member},now,{required:true,maxAttempts:10})]);
        return;
      }
      await db.batch([advance('media',0),
        enqueue(db,'member_deletion','deletion:next:'+jobId,{memberId:member},now,{required:true,maxAttempts:10})]);
      return;
    }
    if(request.stage==='media') {
      const pending=await new MediaStore(env,clock).eraseMemberMedia(member);
      if(pending==='review') {
        // Retaining disconnected official material for review must not retain
        // the member's login or link their Firebase identifier to the record.
        if(request.uid) {
          if(!removeIdentity) throw new Error('Identity deletion unavailable');
          await removeIdentity(request.uid);
        }
        await db.batch([
          query(db,`UPDATE members SET auth_uid=NULL,updated_at=max(updated_at,?2),version=version+1
            WHERE id=?1 AND auth_uid IS NOT NULL AND state='deleting' AND EXISTS(
              SELECT 1 FROM deletion_progress WHERE request_id=?3 AND stage='media' AND cursor=?4)`,
          member,now,request.id,request.cursor),
          advance('review',0),
        ]);
        return;
      }
      await db.batch([advance(pending?'media':'identity',0),
        enqueue(db,'member_deletion','deletion:next:'+jobId,{memberId:member},now,{required:true,maxAttempts:10})]);
      return;
    }
    if(request.uid) {
      if(!removeIdentity) throw new Error('Identity deletion unavailable');
      await removeIdentity(request.uid);
    }
    await db.batch([
      query(db,`UPDATE members SET state='deleted',auth_uid=NULL,updated_at=max(updated_at,?2),version=version+1
        WHERE id=?1 AND state='deleting' AND EXISTS(SELECT 1 FROM deletion_progress WHERE request_id=?3 AND stage='identity')`,member,now,request.id),
      query(db,`UPDATE deletion_requests SET state='completed',updated_at=?2 WHERE id=?1
        AND EXISTS(SELECT 1 FROM members WHERE id=?3 AND state='deleted')`,request.id,now,member),
      advance('completed',0),
    ]);
  }};
}

export const deletionJobKind:JobKind='member_deletion';

import {HttpError} from './http.ts';
import {officialGrant} from './official-authorization.ts';
import {openCursor,pageSize,sealCursor} from './paging.ts';
import {isId,query,type Database} from './platform.ts';
import {rewardVisible} from './reward-access.ts';
import {eligibleRewardMember,rewardSession} from './reward-member.ts';
import {acceptedComment,memberVisible,postVisible} from './visibility.ts';
import type {MembershipContext} from './membership-store.ts';
import type {EventDelivery} from './jobs.ts';

const interactions=['comment.created','reply.created','reaction.added'];
const cardEvents=['card.delivered','welcome_card.delivered','birthday_card.delivered','anniversary_card.delivered'];
const officialKinds=['post','notice','word','voice','radio','gallery'];
export const notificationKinds=[...interactions,...cardEvents,'badge.awarded','personal.notice','service.notice',
  ...officialKinds.map(kind=>'official.'+kind)];
const windowMs=90*86_400_000;

// A single SQL predicate gates projection, inbox, count and queued pushes.
// Context fields are server-generated from the existing Outbox event.
const source = 'notifications n JOIN notification_entries e ON e.notification_id=n.id';
const inboxRows=`WITH candidates AS MATERIALIZED (
  SELECT * FROM notifications WHERE recipient_id=?1 AND created_at BETWEEN ?2-${windowMs} AND ?2
  UNION ALL SELECT * FROM notifications WHERE recipient_id IS NULL AND created_at BETWEEN ?2-${windowMs} AND ?2
) `;
const interactionVisible=`n.recipient_id=?1 AND e.actor_id<>?1 AND ${memberVisible('e.actor_id','?1')}
  AND EXISTS(SELECT 1 FROM posts p WHERE p.id=e.post_id AND ${postVisible('p','?1','?2')}
    AND ((n.target_kind='post' AND p.id=n.target_id AND p.author_id=?1) OR
      (n.target_kind='comment' AND EXISTS(SELECT 1 FROM comments c WHERE c.id=n.target_id
        AND c.post_id=p.id AND c.author_id=?1 AND ${acceptedComment('c','?1')})))
    AND CASE WHEN n.event_kind='reaction.added' THEN EXISTS(SELECT 1 FROM reactions r WHERE r.member_id=e.actor_id
      AND ((n.target_kind='post' AND r.post_id=n.target_id) OR (n.target_kind='comment' AND r.comment_id=n.target_id)))
    ELSE EXISTS(SELECT 1 FROM comments c WHERE c.id=e.comment_id AND c.author_id=e.actor_id AND c.post_id=p.id
      AND (n.target_kind='post' AND c.parent_id IS NULL OR n.target_kind='comment' AND c.parent_id=n.target_id)
      AND ${acceptedComment('c','?1')}) END)`;
function officialVisible(id:string,now:string,viewer?:string) {
  return `EXISTS(SELECT 1 FROM official_publications o WHERE o.id=${id} AND o.state='released'
    AND o.publish_at<=${now} AND o.authorization_until>${now}
    AND ${viewer?memberVisible('o.owner_id',viewer):"EXISTS(SELECT 1 FROM members WHERE id=o.owner_id AND state='active')"}
    AND ${officialGrant('o.owner_id','o.identity_id','o.kind',now)}
    AND (o.kind<>'post' OR EXISTS(SELECT 1 FROM posts p WHERE p.id=o.id AND p.state='approved'))
    AND (o.kind='post' OR EXISTS(SELECT 1 FROM content_items c WHERE c.id=o.id AND c.state='approved' AND c.visibility='members')))`;
}
const serviceVisible=(id:string,now:string)=>`EXISTS(SELECT 1 FROM staff_service_notices s
  WHERE s.id=${id} AND s.publish_at<=${now} AND s.withdrawn_at IS NULL)`;
const visible=`(n.recipient_id IS NULL OR n.recipient_id=?1) AND n.created_at BETWEEN ?2-${windowMs} AND ?2 AND
  CASE
    WHEN n.event_kind IN ('comment.created','reply.created','reaction.added') THEN ${interactionVisible}
    WHEN n.event_kind GLOB 'official.*' THEN ${officialVisible('n.target_id','?2','?1')}
    WHEN n.event_kind='badge.awarded' THEN EXISTS(SELECT 1 FROM badge_awards b
      JOIN badge_catalog c ON c.id=b.badge_id JOIN badge_details d ON d.badge_id=c.id
      WHERE b.member_id=?1 AND b.badge_id=n.target_id AND c.state='approved' AND ${rewardVisible('d','badge','?2')})
    WHEN n.target_kind='card' THEN EXISTS(SELECT 1 FROM card_deliveries d JOIN card_templates t ON t.id=d.template_id
      WHERE d.id=n.target_id AND d.member_id=?1 AND t.state='released' AND ${rewardVisible('t','card','?2')}
      AND (t.kind<>'birthday' OR EXISTS(SELECT 1 FROM birthday_card_opt_ins WHERE member_id=?1)))
    WHEN n.event_kind='personal.notice' THEN EXISTS(SELECT 1 FROM personal_notices p
      WHERE p.id=n.target_id AND p.recipient_id=?1 AND p.publish_at<=?2 AND p.withdrawn_at IS NULL)
    WHEN n.event_kind='service.notice' THEN ${serviceVisible('n.target_id','?2')}
    ELSE 0 END`;
const isRead=`(n.read_at IS NOT NULL OR e.sequence<=coalesce((SELECT sequence FROM notification_watermarks WHERE member_id=?1),0)
  OR EXISTS(SELECT 1 FROM notification_reads r WHERE r.member_id=?1 AND r.notification_id=n.id))`;
export const notificationVisible=(db:Database,member:string,id:string,now:number)=>
  query(db,`SELECT n.event_kind AS kind,n.target_kind AS targetKind,n.target_id AS targetId,
      e.post_id AS postId,e.comment_id AS commentId FROM ${source}
    WHERE n.id=?3 AND ${visible} AND ${eligibleRewardMember('?1')}`,member,now,id)
    .first<{kind:string;targetKind:string;targetId:string;postId:string|null;commentId:string|null}>();

function eventTarget(event: Parameters<EventDelivery>[0]) {
  if (!event.payload || typeof event.payload!=='object') return null;
  const p=event.payload as Record<string,unknown>;
  const id=(key:string)=>typeof p[key]==='string'&&isId(p[key])?p[key]:null;
  if (event.kind==='official.published'&&typeof p['kind']==='string'&&officialKinds.includes(p['kind'])) {
    const target=id('id'),version=p['version'];
    if(target&&typeof version==='number'&&Number.isSafeInteger(version)&&version>=1)
      return {kind:'official.'+p['kind'],targetKind:p['kind'],target,recipient:null,actor:null,post:null,comment:null,version};
  }
  const recipient=id('recipientId'),target=id('targetId');
  if(event.kind==='service.notice'&&target) {
    return {kind:event.kind,targetKind:'personal',target,recipient:null,actor:null,post:null,comment:null,version:1};
  }
  if(!recipient||!target) return null;
  if (interactions.includes(event.kind)) {
    const actor=id('actorId'),post=id('postId'),comment=id('commentId');
    if(actor&&actor!==recipient&&post&&(p['targetKind']==='post'||p['targetKind']==='comment')) {
      return {kind:event.kind,targetKind:p['targetKind'],target,recipient,actor,post,comment,version:1};
    }
  }
  if(event.kind==='badge.awarded'||cardEvents.includes(event.kind)||event.kind==='personal.notice') {
    return {kind:event.kind,targetKind:event.kind==='badge.awarded'?'badge':event.kind==='personal.notice'?'personal':'card',
      target,recipient,actor:null,post:null,comment:null,version:1};
  }
  return null;
}

export async function projectNotification(db:Database,event:Parameters<EventDelivery>[0],now:number) {
  const entry=eventTarget(event);
  if(!entry) return;
  await db.batch([
    query(db,`INSERT INTO notifications(id,recipient_id,event_kind,target_kind,target_id,dedupe_key,created_at)
      SELECT ?1,?2,?3,?4,?5,?6,?7 WHERE (?2 IS NOT NULL OR
        CASE WHEN ?3='service.notice' THEN ${serviceVisible('?5','?7')} ELSE ${officialVisible('?5','?7')} END)
      ON CONFLICT DO NOTHING`,event.id,entry.recipient,entry.kind,entry.targetKind,entry.target,'inbox:'+event.id,now),
    query(db,`INSERT INTO notification_entries(notification_id,actor_id,post_id,comment_id,source_version)
      SELECT ?1,?2,?3,?4,?5 WHERE EXISTS(SELECT 1 FROM notifications WHERE id=?1)
      ON CONFLICT(notification_id) DO NOTHING`,event.id,entry.actor,entry.post,entry.comment,entry.version),
    ...(entry.recipient?[query(db,`DELETE FROM notifications WHERE id=?3 AND NOT EXISTS(SELECT 1 FROM ${source}
      WHERE n.id=?3 AND ${visible} AND ${eligibleRewardMember('?1')})`,entry.recipient,now,event.id)]:[]),
  ]);
}

export class Inbox {
  private readonly db:Database;
  private readonly actor:MembershipContext;
  private readonly now:number;
  constructor(db:Database,actor:MembershipContext,now:number) {
    this.db=db;
    this.actor=actor;
    this.now=now;
  }
  private get member() { return this.actor.member.id; }

  async list(params:URLSearchParams,key:CryptoKey,personal:boolean) {
    if([...params.keys()].some(name=>name!=='cursor'&&name!=='limit')) throw new HttpError(400,'invalid_request');
    const scope=`inbox:${this.member}:${personal?'personal':'all'}`;
    const raw=params.get('cursor');
    const cursor=raw===null?null:await openCursor(key,raw,scope,this.now);
    const limit=pageSize(params.get('limit'));
    const cutoff=cursor?.cutoff??(await query(this.db,'SELECT max(sequence) AS sequence FROM notification_entries').first<{sequence:number|null}>())?.sequence??0;
    const rows=(await query(this.db,`${inboxRows}SELECT n.id,n.event_kind kind,n.target_kind targetKind,n.target_id targetId,e.post_id postId,
      e.comment_id commentId,n.created_at createdAt,e.sequence,${isRead} AS seen
      FROM candidates n JOIN notification_entries e ON e.notification_id=n.id WHERE ${visible} AND e.sequence<=?3 AND e.sequence<?4
        ${personal?"AND n.event_kind IN ('personal.notice','service.notice')":''} ORDER BY e.sequence DESC LIMIT ?5`,
    this.member,this.now,cutoff,cursor?.created??cutoff+1,limit+1).all<{
      id:string;kind:string;targetKind:string;targetId:string;postId:string|null;commentId:string|null;createdAt:number;sequence:number;seen:number;
    }>()).results;
    const items=rows.slice(0,limit),last=items.at(-1);
    const nextCursor=last&&rows.length>limit?await sealCursor(key,{
      cutoff,created:last.sequence,id:last.id,expires:cursor?.expires??this.now+900_000,scope,
    }):null;
    return {items:items.map(item=>({id:item.id,kind:item.kind,targetKind:item.targetKind,targetId:item.targetId,
      postId:item.postId,commentId:item.commentId,createdAt:item.createdAt,read:item.seen===1})),nextCursor};
  }

  async unread() {
    return await query(this.db,`${inboxRows}SELECT count(*) AS unread FROM candidates n
      JOIN notification_entries e ON e.notification_id=n.id WHERE ${visible} AND NOT ${isRead}`,this.member,this.now)
      .first<{unread:number}>();
  }

  async read(id:string) {
    if(!await notificationVisible(this.db,this.member,id,this.now)) throw new HttpError(404,'not_found');
    const guard=rewardSession(this.actor,4,'?2');
    await query(this.db,`INSERT INTO notification_reads(member_id,notification_id,read_at)
      SELECT ?1,n.id,?2 FROM ${source} WHERE n.id=?3 AND ${visible} AND NOT ${isRead} AND ${guard.sql}
      ON CONFLICT DO NOTHING`,this.member,this.now,id,...guard.values).run();
  }

  async readAll() {
    const guard=rewardSession(this.actor,3,'?2');
    await query(this.db,`INSERT INTO notification_watermarks(member_id,sequence)
      SELECT ?1,coalesce(max(sequence),0) FROM notification_entries WHERE ${guard.sql}
      HAVING count(*)>0 AND ${guard.sql}
      ON CONFLICT(member_id) DO UPDATE SET sequence=excluded.sequence
        WHERE excluded.sequence>notification_watermarks.sequence`,
    this.member,this.now,...guard.values).run();
  }

  async notice(id:string) {
    const notice=await query(this.db,`SELECT p.id,p.title,p.body,p.publish_at AS publishedAt,
      '運営からのお知らせ' AS issuer FROM personal_notices p
      WHERE p.id=?3 AND p.recipient_id=?1 AND p.publish_at<=?2 AND p.withdrawn_at IS NULL
      UNION ALL SELECT id,title,body,publish_at,'運営からのお知らせ' FROM staff_service_notices s
      WHERE s.id=?3 AND s.publish_at<=?2 AND s.withdrawn_at IS NULL LIMIT 1`,this.member,this.now,id).first();
    if(!notice) throw new HttpError(404,'not_found');
    return notice;
  }
}

import {bearer,type MembershipDependencies} from './membership-api.ts';
import {MembershipStore} from './membership-store.ts';
import {Budget} from './cost.ts';
import {allowRate} from './rate.ts';
import {HttpError,readJson} from './http.ts';
import {isId,query,type Env} from './platform.ts';
import {reconcileRewards} from './reward-delivery.ts';
import {elapsedDays,jstDate} from './reward-calendar.ts';
import {rewardVisible,visibleBadges} from './reward-access.ts';
import {rewardSession} from './reward-member.ts';
import {openCursor,pageSize,sealCursor} from './paging.ts';
import {handleRewardStudio,rewardStudioTarget} from './reward-studio.ts';
import {requireEmptyBody} from './community-api.ts';

export function memberRewardsTarget(path:string) {
  switch(path) {
    case '/v1/me/card':return {kind:'memberCard',methods:'GET'} as const;
    case '/v1/me/rewards/sync':return {kind:'sync',methods:'POST'} as const;
    case '/v1/me/message-cards/birthday-opt-in':return {kind:'consent',methods:'GET, PUT'} as const;
    case '/v1/me/badges/applied':return {kind:'applied',methods:'PUT'} as const;
    case '/v1/me/badges':return {kind:'badges',methods:'GET'} as const;
    case '/v1/me/message-cards':return {kind:'cards',methods:'GET'} as const;
  }
  const item=/^\/v1\/me\/(badges|message-cards)\/([a-f0-9-]{36})(\/read)?$/.exec(path);
  if(!item||item[1]==='badges'&&item[3]) return null;
  return {kind:item[1]==='badges'?'badge':item[3]?'read':'card',id:item[2]!,methods:item[3]?'PUT':'GET'} as const;
}

export function rewardsTarget(path:string) {return rewardStudioTarget(path)??memberRewardsTarget(path);}
export const ok=(data:unknown,status=200)=>({data,status});
export function rewardId(value:unknown) {
  if(typeof value!=='string'||!isId(value)) throw new HttpError(400,'invalid_request');
  return value;
}

export async function handleRewards(request:Request,url:URL,target:NonNullable<ReturnType<typeof rewardsTarget>>,
  env:Env,deps:MembershipDependencies,now:number,network:string) {
  const {DB:db}=env;
  const identity=await deps.verify(bearer(request),now);
  if(!identity) throw new HttpError(401,'authentication_required');
  const context=await new MembershipStore(db,now,deps.key).context(identity,request.headers.get('x-app-session')??'');
  if(context.phase!=='active') throw new HttpError(403,'access_denied');
  const read=request.method==='GET', subject=context.member.id;
  const budget=await new Budget(db).admit(read?'standard':target.kind==='sync'||target.kind==='studio'?'optional-write':'essential',
    {requests:1,d1Reads:target.kind==='studio'&&target.id&&read?5200:target.kind==='sync'?240:130,
      d1Writes:read?6:20,d1IndexWrites:read?6:16},now);
  if(!budget.allowed) throw new HttpError(503,'cost_limited',60);
  const limits=await allowRate(db,[{kind:'user',key:'rewards:'+target.kind+':'+subject,limit:read?60:12},
    {kind:'network',key:'rewards:'+target.kind+':'+network,limit:read?450:120}],now);
  if(!limits.allowed) throw new HttpError(429,'rate_limited',limits.retryAfter);
  if(url.search&&target.kind!=='cards') throw new HttpError(400,'invalid_request');
  if(target.kind==='studio') return handleRewardStudio(request,target,context,db,now);
  if(target.kind==='memberCard') {
    const m=context.member;
    return ok({nickname:m.nickname,memberNumber:m.member_no,joinedAt:m.joined_at,joinedDay:jstDate(m.joined_at),
      asOfDay:jstDate(now),elapsedDays:elapsedDays(m.joined_at,now),status:m.state,avatarMediaId:m.avatar_media_id,
      appliedBadge:(await visibleBadges(db,[subject],now)).get(subject)??null});
  }
  if(target.kind==='sync') {
    await requireEmptyBody(request);
    await reconcileRewards(db,subject,now,starts=>rewardSession(context,starts),now,async count=>{
      const write=await new Budget(db).admit('optional-write',{d1Reads:55*count,d1Writes:5*count,d1IndexWrites:8*count},now);
      if(!write.allowed) throw new HttpError(503,'cost_limited',60);
    });
    return ok(null,204);
  }
  if(target.kind==='consent') {
    if(read) return ok({enabled:!!await query(db,'SELECT 1 FROM birthday_card_opt_ins WHERE member_id=?',subject).first(),
      available:context.member.birth_month!==null});
    const input=await readJson(request,256);
    if(Object.keys(input).length!==1||typeof input.enabled!=='boolean') throw new HttpError(400,'invalid_request');
    const guard=rewardSession(context,3);
    if(input.enabled) {
      const row=await query(db,`INSERT INTO birthday_card_opt_ins SELECT ?2,?1 FROM member_profiles p
        WHERE p.member_id=?2 AND p.birth_month IS NOT NULL AND ${guard.sql} ON CONFLICT(member_id) DO NOTHING`,now,subject,...guard.values).run();
      if(!row.meta.changes&&!await query(db,'SELECT 1 FROM birthday_card_opt_ins WHERE member_id=?',subject).first()) throw new HttpError(409,'conflict');
    } else {
      await query(db,`DELETE FROM birthday_card_opt_ins WHERE member_id=?2 AND ${guard.sql}`,now,subject,...guard.values).run();
    }
    return ok(null,204);
  }
  if(target.kind==='applied') {
    const input=await readJson(request,256);
    if(Object.keys(input).length!==1) throw new HttpError(400,'invalid_request');
    if(input.badgeId===null) {
      const guard=rewardSession(context,3);
      await query(db,`DELETE FROM applied_badges WHERE member_id=?2 AND ${guard.sql}`,now,subject,...guard.values).run();
    } else {
      const guard=rewardSession(context,4);
      const found=await query(db,`INSERT INTO applied_badges SELECT ?2,b.id FROM badge_catalog b JOIN badge_details d ON d.badge_id=b.id
        JOIN badge_awards a ON a.member_id=?2 AND a.badge_id=b.id WHERE b.id=?3 AND b.state='approved' AND d.recipients_public=1
        AND ${rewardVisible('d','badge','?1')} AND ${guard.sql} ON CONFLICT(member_id) DO UPDATE SET badge_id=excluded.badge_id`,
      now,subject,rewardId(input.badgeId),...guard.values).run();
      if(!found.meta.changes) throw new HttpError(404,'not_found');
    }
    return ok(null,204);
  }
  if(target.kind==='badges'||target.kind==='badge') {
    const id=target.kind==='badge'?rewardId(target.id):null;
    const result=await query(db,`SELECT b.id,b.label,d.description,d.icon,d.rule,d.threshold,d.media_id AS mediaId,
      a.awarded_at AS awardedAt,ap.badge_id=b.id AS applied,d.recipients_public AS wearable
      FROM badge_catalog b JOIN badge_details d ON d.badge_id=b.id
      LEFT JOIN badge_awards a ON a.badge_id=b.id AND a.member_id=?2
      LEFT JOIN applied_badges ap ON ap.member_id=?2
      WHERE b.state='approved' AND (d.recipients_public=1 AND d.stopped=0 OR a.member_id IS NOT NULL)
      AND ${rewardVisible('d','badge','?1')} AND (?3 IS NULL OR b.id=?3)
      ORDER BY a.awarded_at IS NULL,d.publish_at DESC,b.id DESC LIMIT 50`,now,subject,id).all();
    if(id&&!result.results[0]) throw new HttpError(404,'not_found');
    return ok(id?result.results[0]:{items:result.results});
  }
  if(target.kind!=='cards'&&target.kind!=='card'&&target.kind!=='read') throw new HttpError(404,'not_found');
  const cardSource=`FROM card_deliveries d JOIN card_templates t ON t.id=d.template_id WHERE d.member_id=?2 AND t.state='released'
    AND ${rewardVisible('t','card','?1')} AND (t.kind<>'birthday' OR EXISTS(SELECT 1 FROM birthday_card_opt_ins WHERE member_id=?2))`;
  const id=target.kind==='cards'?null:rewardId(target.id);
  if(target.kind==='read') {
    await requireEmptyBody(request);
    const guard=rewardSession(context,4);
    const changed=await query(db,`UPDATE card_deliveries SET read_at=coalesce(read_at,?1) WHERE id=(SELECT d.id ${cardSource} AND d.id=?3)
      AND ${guard.sql}`,now,subject,id,...guard.values).run();
    if(!changed.meta.changes) throw new HttpError(404,'not_found');
    return ok(null,204);
  }
  if([...url.searchParams.keys()].some(key=>key!=='limit'&&key!=='cursor')) throw new HttpError(400,'invalid_request');
  const scope=JSON.stringify(['member-cards',subject]),cursorValue=url.searchParams.get('cursor');
  const cursor=cursorValue?await openCursor(deps.key,cursorValue,scope,now):null;
  const limit=id?1:pageSize(url.searchParams.get('limit'));
  const rows=await query(db,`SELECT d.id,d.created_at AS createdAt,d.applied_day AS day,d.read_at AS readAt,t.kind,t.title,t.icon,
    t.media_id AS mediaId,d.years,t.personalize,CASE WHEN ?3 IS NULL THEN NULL ELSE t.body END body ${cardSource}
    AND (?3 IS NULL OR d.id=?3) AND d.created_at<=?4 ${cursor?'AND (d.created_at,d.id)<(?5,?6)':''}
    ORDER BY d.created_at DESC,d.id DESC LIMIT ?`,now,subject,id,cursor?.cutoff??now,...(cursor?[cursor.created,cursor.id]:[]),limit+1)
    .all<{id:string;createdAt:number;personalize:number;body:string|null}>();
  const items=rows.results.slice(0,limit);
  if(id) {
    if(!items[0]) throw new HttpError(404,'not_found');
    const {personalize,...item}=items[0];
    return ok({...item,recipientName:personalize===1?context.member.nickname:null});
  }
  const last=items.at(-1);
  return ok({items,nextCursor:last&&rows.results.length>limit?await sealCursor(deps.key,{
    created:last.createdAt,id:last.id,cutoff:cursor?.cutoff??now,expires:cursor?.expires??now+900_000,scope,
  }):null});
}

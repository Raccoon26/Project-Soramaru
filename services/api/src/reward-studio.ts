import {moderate} from './community-input.ts';
import {HttpError,readJson} from './http.ts';
import {inputText,type MembershipContext} from './membership-store.ts';
import {isId,query,type Database} from './platform.ts';
import {rewardAuthority} from './reward-access.ts';
import {dayMillis,jstDate} from './reward-calendar.ts';
import {badgeStatements,cardStatement} from './reward-delivery.ts';
import {rewardSession} from './reward-member.ts';
import {idempotent} from './writes.ts';
import {enqueue} from './jobs.ts';

type Category='badge'|'card';
type StudioTarget={kind:'studio';id?:string;issue?:boolean;methods:string};
export function rewardStudioTarget(path:string):StudioTarget|null {
  if(path==='/v1/official/rewards') return {kind:'studio',methods:'GET, POST'};
  const match=/^\/v1\/official\/rewards\/([a-f0-9-]{36})(\/issue)?$/.exec(path);
  return match?{kind:'studio',id:match[1]!,issue:!!match[2],methods:match[2]?'POST':'GET, PATCH'}:null;
}

const invalid=()=>{throw new HttpError(400,'invalid_request');};
const denied=()=>{throw new HttpError(403,'access_denied');};
const missing=()=>{throw new HttpError(404,'not_found');};
const conflict=()=>{throw new HttpError(409,'conflict');};
const result=(data:unknown,status=200)=>({data,status});
function idOf(input:unknown) {return typeof input==='string'&&isId(input)?input:invalid();}

function fields(input:Record<string,unknown>,category:Category,now:number) {
  const allowed=['category','identityId','title','message','icon','rule','threshold','mediaId','publishAt','expiresAt','wearable','personalize'];
  if(Object.keys(input).some(key=>!allowed.includes(key))) invalid();
  const title=inputText(input.title,1,100);
  const message=typeof input.message==='string'&&[...input.message].length<=600?input.message.trim():invalid();
  if(category==='card'&&!message) invalid();
  moderate(title);
  if(message) moderate(message);
  const icon=typeof input.icon==='string'&&['sun','star','flower','ribbon'].includes(input.icon)?input.icon:invalid();
  const rules=category==='badge'?['welcome','special','days','years','manual']:['welcome','special','birthday','anniversary','individual'];
  const rule=typeof input.rule==='string'&&rules.includes(input.rule)?input.rule:invalid();
  const threshold=input.threshold??0;
  if(typeof threshold!=='number'||!Number.isInteger(threshold)||threshold<0||threshold>36500||
    (rule==='days'||rule==='years'?threshold<1||rule==='years'&&threshold>100:threshold!==0)) return invalid();
  const publishAt=input.publishAt===undefined||input.publishAt===0?now:input.publishAt;
  const expiresAt=input.expiresAt??null;
  if(typeof publishAt!=='number'||!Number.isSafeInteger(publishAt)||publishAt<0||publishAt>now+180*dayMillis||
    expiresAt!==null&&(typeof expiresAt!=='number'||!Number.isSafeInteger(expiresAt)||expiresAt<=publishAt)||
    input.wearable!==undefined&&typeof input.wearable!=='boolean'||input.personalize!==undefined&&typeof input.personalize!=='boolean') return invalid();
  return {title,message,icon,rule,threshold,publishAt,expiresAt,mediaId:input.mediaId==null?null:idOf(input.mediaId),
    wearable:input.wearable!==false,personalize:input.personalize===true};
}

const studioEntries=`SELECT b.id,'badge' AS category,d.rule,b.label AS title,d.description AS message,d.icon,d.threshold,
  d.media_id AS mediaId,d.identity_id AS identityId,d.grant_id AS grantId,d.owner_id AS ownerId,d.version,
  d.recipients_public AS wearable,0 AS personalize,d.stopped,d.publish_at AS publishAt,d.expires_at AS expiresAt,
  CASE b.state WHEN 'approved' THEN 'released' WHEN 'retired' THEN 'withdrawn' ELSE 'draft' END AS state
  FROM badge_catalog b JOIN badge_details d ON d.badge_id=b.id
  UNION ALL SELECT t.id,'card',t.kind,t.title,t.body,t.icon,0,t.media_id,t.identity_id,t.grant_id,t.owner_id,t.version,
  0,t.personalize,t.stopped,t.publish_at,t.expires_at,t.state FROM card_templates t`;
type Entry={id:string;category:Category;identityId:string;grantId:string;version:number;state:string;rule:string;publishAt:number;stopped:number;
  title:string;message:string;icon:string;threshold:number;mediaId:string|null;expiresAt:number|null;wearable:number;personalize:number};

async function capabilities(db:Database,owner:string,now:number) {
  return (await query(db,`WITH grants AS (SELECT id,member_id FROM role_grants WHERE member_id=?2 AND role='artist'
    UNION ALL SELECT id,member_id FROM content_operator_grants WHERE member_id=?2)
    SELECT o.id AS identityId,o.display_name AS name,g.id AS grantId,k.value AS category FROM official_identities o
    JOIN grants g ON g.member_id=o.member_id CROSS JOIN json_each('["badge","card"]') k
    WHERE o.member_id=?2 AND (k.value='badge' AND ${rewardAuthority('?2','o.id','g.id','badge','?1')}
      OR k.value='card' AND ${rewardAuthority('?2','o.id','g.id','card','?1')}) ORDER BY o.id,k.value LIMIT 30`,now,owner)
    .all<{identityId:string;grantId:string;category:Category;name:string}>()).results;
}

const ownedArtwork=`EXISTS(SELECT 1 FROM media_reservations r JOIN official_publications p ON p.id=r.official_publication
  WHERE r.id=?9 AND r.owner_id=?2 AND r.purpose='gallery' AND r.mime='image/jpeg' AND r.state IN ('approved','attached')
    AND p.identity_id=?4 AND p.owner_id=?2 AND p.state IN ('draft','released'))`;

export async function handleRewardStudio(request:Request,target:StudioTarget,context:MembershipContext,db:Database,now:number) {
  const owner=context.member.id;
  const permissions=await capabilities(db,owner,now);
  if(permissions.length===0) return denied();
  if(request.method==='GET'&&!target.id) {
    const rows=(await query(db,`SELECT * FROM (${studioEntries}) WHERE ownerId=? ORDER BY publishAt DESC,id LIMIT 50`,owner).all<Entry>()).results;
    return result({capabilities:permissions.map(({identityId,name,category})=>({identityId,name,category})),items:rows.filter(item=>permissions.some(cap=>
      cap.identityId===item.identityId&&cap.category===item.category&&cap.grantId===item.grantId)).map(entry=>({
      id:entry.id,identityId:entry.identityId,category:entry.category,version:entry.version,state:entry.state,rule:entry.rule,
      publishAt:entry.publishAt,stopped:entry.stopped,title:entry.title,message:entry.message,icon:entry.icon,threshold:entry.threshold,
      mediaId:entry.mediaId,expiresAt:entry.expiresAt,wearable:entry.wearable,personalize:entry.personalize,
    }))});
  }
  if(request.method==='GET'&&target.id) {
    const entry=await query(db,`SELECT * FROM (${studioEntries}) WHERE id=? AND ownerId=?`,idOf(target.id),owner).first<Entry>();
    if(!entry) return missing();
    if(!permissions.some(cap=>cap.category===entry.category&&cap.identityId===entry.identityId&&cap.grantId===entry.grantId)) return denied();
    const broadcast=entry.rule==='special'||entry.rule==='welcome';
    const cap=5001;
    const audience=broadcast?await query(db,`SELECT count(*) n FROM (SELECT id FROM members WHERE state='active' LIMIT ?)`,cap).first<{n:number}>():null;
    const candidateCount=audience?.n??null;
    return result({candidateCount,capped:candidateCount===cap,writeEstimate:candidateCount===null?null:candidateCount*(entry.category==='badge'?8:7),
      rule:entry.rule,publishAt:entry.publishAt});
  }
  const key=request.headers.get('idempotency-key')??'';
  if(!/^[A-Za-z0-9_-]{16,80}$/.test(key)) return invalid();
  const body=await readJson(request,8192);
  if(!target.id) {
    const category=body.category==='badge'||body.category==='card'?body.category:invalid();
    const identity=idOf(body.identityId);
    const grant=permissions.find(cap=>cap.category===category&&cap.identityId===identity)?.grantId;
    if(!grant) return denied();
    const fieldsIn={...body};
    // The selected server time is derived after fingerprinting the caller's intent.
    const data=fields(fieldsIn,category,now);
    const id=crypto.randomUUID(),guard=rewardSession(context,16);
    const {title,message,icon,rule,threshold,publishAt,expiresAt,mediaId,wearable,personalize}=data;
    const authority=rewardAuthority('?2','?4','?5',category,'?1');
    const statement=category==='badge'?`INSERT INTO badge_catalog SELECT ?3,?6,'draft'`:
      `INSERT INTO card_templates(id,owner_id,identity_id,grant_id,kind,title,body,icon,state,media_id,version,personalize,publish_at,expires_at)
       SELECT ?3,?2,?4,?5,?8,?6,?7,?10,'draft',?9,1,?11,?12,?13`;
    const entry=query(db,`${statement} WHERE ${authority} AND ${guard.sql} AND (?9 IS NULL OR ${ownedArtwork})`,
      now,owner,id,identity,grant,title,message,rule,mediaId,icon,personalize?1:0,publishAt,expiresAt,threshold,wearable?1:0,...guard.values);
    return result(await idempotent(db,owner,'rewards.create',key,{category,identity,...data,publishAt:typeof body.publishAt==='number'?body.publishAt:0},now,()=>({
      result:{id,version:1},statements:category==='badge'?[query(db,`INSERT INTO badge_details
        (badge_id,owner_id,identity_id,grant_id,description,icon,rule,threshold,media_id,version,recipients_public,publish_at,expires_at)
        VALUES (?,?,?,?,?,?,?,?,?,1,?,?,?)`,id,owner,identity,grant,message,icon,rule,threshold,mediaId,wearable?1:0,publishAt,expiresAt)]:[],
    }),entry),201);
  }
  const id=idOf(target.id),entry=await query(db,`SELECT * FROM (${studioEntries}) WHERE id=? AND ownerId=?`,id,owner).first<Entry>();
  if(!entry) return missing();
  if(!permissions.some(cap=>cap.category===entry.category&&cap.identityId===entry.identityId&&cap.grantId===entry.grantId)) return denied();
  const category=entry.category;
  if(target.issue) {
    const subject=idOf(body.memberId);
    if(Object.keys(body).length!==1||entry.state!=='released'||entry.stopped===1||entry.publishAt>now||
      !(category==='badge'?['manual','special']:['individual','special']).includes(entry.rule)) return conflict();
    const occurrence=`${entry.rule}:${id}`;
    const exists=category==='badge'?await query(db,'SELECT 1 FROM badge_awards WHERE member_id=? AND badge_id=?',subject,id).first():
      await query(db,'SELECT 1 FROM card_deliveries WHERE member_id=? AND occurrence=?',subject,occurrence).first();
    const guard=rewardSession(context,category==='badge'?4:8);
    const [required,...remaining]=exists?[]:category==='badge'?badgeStatements(db,subject,id,now,guard,'manual'):
      [cardStatement(db,subject,id,occurrence,jstDate(now),now,null,guard)];
    return result(await idempotent(db,owner,'rewards.issue',key,{category,id,subject},now,()=>({
      result:{accepted:true,issued:!exists},statements:remaining,
    }),required));
  }
  const version=Number(/^"([1-9]\d{0,8})"$/.exec(request.headers.get('if-match')??'')?.[1]);
  if(!Number.isInteger(version)) return invalid();
  const {action,...input}=body;
  if(action==='reschedule') {
    const at=input.publishAt;
    if(Object.keys(input).length!==1||typeof at!=='number'||!Number.isSafeInteger(at)||at<=now||at>now+180*dayMillis) return invalid();
    const guard=rewardSession(context,8);
    const authority=rewardAuthority('?2','?4','?5',category,'?1');
    const table=category==='badge'?'badge_details':'card_templates';
    const scope=category==='badge'?"badge_id=?3 AND EXISTS(SELECT 1 FROM badge_catalog WHERE id=?3 AND state='approved')":"id=?3 AND state='released'";
    const write=query(db,`UPDATE ${table} SET publish_at=?7,version=version+1 WHERE ${scope} AND version=?6 AND stopped=0
      AND publish_at>?1 AND (expires_at IS NULL OR expires_at>?7) AND ${authority} AND ${guard.sql}`,
    now,owner,id,entry.identityId,entry.grantId,version,at,...guard.values);
    return result(await idempotent(db,owner,'rewards.schedule',key,{id,version,at},now,()=>({result:{id,version:version+1},
      statements:[query(db,"UPDATE scheduled_jobs SET run_at=? WHERE dedupe_key=? AND state='ready'",at,'reward:campaign:'+id)],
    }),write));
  }
  if(action==='edit') {
    const data=fields(input,category,now),guard=rewardSession(context,16);
    const authority=rewardAuthority('?2','?4','?5',category,'?1');
    const sql=category==='badge'?`UPDATE badge_details SET description=?7,icon=?10,rule=?8,threshold=?14,media_id=?9,
      version=version+1,recipients_public=?15,publish_at=?12,expires_at=?13 WHERE badge_id=?3 AND version=?6
      AND EXISTS(SELECT 1 FROM badge_catalog WHERE id=?3 AND state='draft')`:
      `UPDATE card_templates SET title=?15,body=?7,icon=?10,kind=?8,media_id=?9,version=version+1,personalize=?11,
       publish_at=?12,expires_at=?13 WHERE id=?3 AND version=?6 AND state='draft'`;
    const statement=query(db,`${sql} AND ${authority} AND ${guard.sql} AND (?9 IS NULL OR ${ownedArtwork})`,
      now,owner,id,entry.identityId,entry.grantId,version,data.message,data.rule,data.mediaId,data.icon,data.personalize?1:0,data.publishAt,
      data.expiresAt,data.threshold,category==='card'?data.title:data.wearable?1:0,...guard.values);
    return result(await idempotent(db,owner,'rewards.edit',key,{id,version,...data,publishAt:typeof input.publishAt==='number'?input.publishAt:0},now,()=>({
      result:{id,version:version+1},statements:category==='badge'?[query(db,'UPDATE badge_catalog SET label=? WHERE id=?',data.title,id)]:[],
    }),statement));
  }
  if(Object.keys(input).length||!['release','stop','withdraw'].includes(String(action))) return invalid();
  const guard=rewardSession(context,7),auth=rewardAuthority('?2','?4','?5',category,'?1');
  const nextState=action==='release'?'released':action==='withdraw'?'withdrawn':null;
  const currentState=action==='release'?'draft':'released';
  const badgeState=action==='release'?'approved':action==='withdraw'?'retired':null;
  const badgeCondition=currentState==='draft'?'draft':'approved';
  const table=category==='badge'?'badge_details':'card_templates';
  const scope=category==='badge'?`badge_id=?3 AND EXISTS(SELECT 1 FROM badge_catalog WHERE id=?3 AND state='${badgeCondition}')`:
    `id=?3 AND state='${currentState}'`;
  const update=category==='card'&&nextState?`state='${nextState}',`:(action==='stop'?'stopped=1,':'');
  const room=action!=='release'?'1':category==='badge'?
    "(SELECT count(*) FROM badge_catalog WHERE state='approved')<100":
    "(SELECT count(*) FROM card_templates WHERE state='released' AND stopped=0 AND (expires_at IS NULL OR expires_at>?1))<100";
  const statement=query(db,`UPDATE ${table} SET ${update}version=version+1 WHERE ${scope} AND version=?6 AND ${auth} AND ${guard.sql} AND ${room}`,
    now,owner,id,entry.identityId,entry.grantId,version,...guard.values);
  const work=category==='badge'&&badgeState?[query(db,'UPDATE badge_catalog SET state=? WHERE id=?',badgeState,id)]:[];
  if(action==='release'&&['welcome','special','days','years'].includes(entry.rule)) {
    work.push(enqueue(db,'reward_campaign','reward:campaign:'+id,{id,category},Math.max(now,entry.publishAt)));
  }
  return result(await idempotent(db,owner,'rewards.state',key,{id,version,action:String(action)},now,()=>({
    result:{id,version:version+1},statements:work,
  }),statement));
}

import type {Actor} from './auth.ts';
import {inspectAudio} from './audio-format.ts';
import {postRequestBytes} from './community-input.ts';
import {Budget} from './cost.ts';
import {HttpError,readJson} from './http.ts';
import {MediaStore,type Reservation} from './media.ts';
import {bearer,type MembershipDependencies} from './membership-api.ts';
import {MembershipStore} from './membership-store.ts';
import {officialVisibility} from './official-authorization.ts';
import {kindOf,PublishingStore,publishingCapabilities} from './official-store.ts';
import {inspectPhoto,type PhotoPurpose} from './photo-format.ts';
import {digest,isId,query,type Env} from './platform.ts';
import {allowRate} from './rate.ts';
import {memberVisible} from './visibility.ts';

export function officialTarget(path:string) {
  if(path==='/v1/official/access') return {kind:'access',methods:'GET'} as const;
  if(path==='/v1/official/publications') return {kind:'publications',methods:'GET, POST'} as const;
  const notice=/^\/v1\/notices(?:\/([^/]+))?$/.exec(path);
  if(notice) return {kind:'notice',id:notice[1],methods:'GET'} as const;
  const match=/^\/v1\/official\/publications\/([^/]+)(?:\/(release|withdraw|uploads)(?:\/([^/]+)(?:\/(body|complete))?)?)?$/.exec(path);
  if(!match) return null;
  const [,id,action,mediaId,step]=match;
  if(action==='uploads') return {kind:'upload',methods:step==='body'?'PUT':step==='complete'||!mediaId?'POST':'GET, DELETE',id,mediaId,step} as const;
  if(mediaId) return null;
  return {kind:'publication',id,action,methods:action?'POST':'GET, PATCH, DELETE'} as const;
}

type Target=NonNullable<ReturnType<typeof officialTarget>>;
const ok=(data:unknown,status=200)=>({data,status});
const empty=()=>ok(null,204);
function idOf(id:unknown) {
  if(typeof id!=='string'||!isId(id)) throw new HttpError(400,'invalid_request');
  return id;
}
function mutation(request:Request) {
  const key=request.headers.get('idempotency-key');
  if(!key||!/^[-_A-Za-z0-9]{16,80}$/.test(key)) throw new HttpError(400,'invalid_request');
  return key;
}
function version(request:Request) {
  const match=/^"([1-9]\d{0,8})"$/.exec(request.headers.get('if-match')??'');
  if(!match) throw new HttpError(400,'invalid_request');
  return Number(match[1]);
}
function status(row:Reservation) {
  return {id:row.id,state:row.state,bytes:row.reserved_bytes,mime:row.mime,purpose:row.purpose,expiresAt:row.expires_at};
}

async function readAsset(request:Request,row:Reservation) {
  if(request.headers.get('content-type')!==row.mime||request.headers.has('content-encoding')) throw new HttpError(415,'unsupported_media_type');
  const length=request.headers.get('content-length');
  if(length!==null&&length!==String(row.reserved_bytes)) throw new HttpError(413,'payload_too_large');
  const reader=request.body?.getReader();
  if(!reader) throw new HttpError(400,'invalid_request');
  const data=new Uint8Array(row.reserved_bytes);
  let offset=0;
  try {
    for(;;) {
      const {done,value}=await reader.read();
      if(done) break;
      if(value.byteLength>data.byteLength-offset) {
        await reader.cancel().catch(()=>undefined);
        throw new HttpError(413,'payload_too_large');
      }
      data.set(value,offset);
      offset+=value.byteLength;
    }
  } finally {reader.releaseLock();}
  if(offset!==data.byteLength) throw new HttpError(400,'invalid_request');
  return data.buffer;
}

async function notices(env:Env,member:string,now:number,id:string|undefined) {
  if(id!==undefined) idOf(id);
  const db=env.DB;
  const rows=(await query(db,`WITH viewer(id,at) AS (VALUES (?,?))
    SELECT c.id,c.title,c.publish_at AS publishedAt,oi.display_name AS author,
    ${id?"json_extract(op.body,'$.description')":'NULL'} AS description,
    (SELECT a.url FROM official_link_approvals a WHERE a.url=json_extract(op.body,'$.link')
      AND a.reviewed_at<=viewer.at AND a.revoked_at IS NULL AND a.expires_at>viewer.at) AS link,
    json_extract(op.body,'$.important') AS important,json_extract(op.body,'$.coverId') AS coverId
    FROM viewer CROSS JOIN content_items c JOIN official_publications op ON op.id=c.id
    JOIN official_identities oi ON oi.id=op.identity_id AND oi.member_id=op.owner_id
    WHERE c.kind='notice' AND c.state='approved' AND c.visibility='members' AND c.publish_at<=viewer.at
      AND ${officialVisibility('c.id','viewer.at')} AND ${memberVisible('c.publisher_id','viewer.id')}
      ${id?'AND c.id=?':''} ORDER BY c.publish_at DESC,c.id DESC LIMIT ${id?1:50}`,
    member,now,...(id?[id]:[])).all()).results;
  if(id&&!rows.length) throw new HttpError(404,'not_found');
  return ok(id?rows[0]:{items:rows});
}

export async function handleOfficial(request:Request,url:URL,target:Target,env:Env,deps:MembershipDependencies,
  clock:()=>number,network:string) {
  if(url.search) throw new HttpError(400,'invalid_request');
  const now=clock(), db=env.DB;
  const token=await deps.verify(bearer(request),now);
  if(!token) throw new HttpError(401,'authentication_required');
  const context=await new MembershipStore(db,now,deps.key).context(token,request.headers.get('x-app-session')??'');
  if(context.phase!=='active') throw new HttpError(403,'access_denied');
  const read=request.method==='GET', group=target.kind==='upload'?'upload':target.kind;
  const budget=new Budget(db);
  const gate=await budget.admit(read?'standard':request.method==='DELETE'||'action' in target&&target.action==='withdraw'?'essential':'optional-write',
    {requests:1,d1Reads:target.kind==='publications'?160:100,d1Writes:read?9:55,d1IndexWrites:read?9:25},now,[]);
  if(!gate.allowed) throw new HttpError(503,'cost_limited',60);
  const member=context.member.id, session=context.session.id;
  const limit=await allowRate(db,[{kind:'user',key:'official:'+group+':'+member,limit:read?85:30},
    {kind:'session',key:'official:'+group+':'+session,limit:read?75:24},
    {kind:'network',key:'official:'+group+':'+network,limit:read?300:100}],now);
  if(!limit.allowed) throw new HttpError(429,'rate_limited',limit.retryAfter);
  if(target.kind==='notice') return notices(env,member,now,target.id);
  if(env.APP_ENV!=='local'&&env.APP_ENV!=='test') throw new HttpError(403,'access_denied');
  const capabilities=await publishingCapabilities(db,member,now);
  if(target.kind==='access') {
    const storage=capabilities.length?await query(db,'SELECT held_bytes AS held FROM official_media_pool WHERE id=1').first<{held:number}>():null;
    return ok({capabilities,storage:storage?{used:storage.held,limit:3_000_000_000}:null});
  }
  if(!capabilities.length) throw new HttpError(403,'access_denied');
  const store=new PublishingStore(db,context,now,env.APP_ENV==='local'||env.APP_ENV==='test');
  if(target.kind==='publications') {
    if(read) return ok({items:await store.visibleHistory()});
    const input=await readJson(request,4096);
    if(Object.keys(input).some(field=>!['id','identityId','kind'].includes(field))) throw new HttpError(400,'invalid_request');
    return ok(await store.create(idOf(input.id),idOf(input.identityId),kindOf(input.kind),mutation(request)),201);
  }
  const publication=await store.own(idOf(target.id));
  if(target.kind==='publication') {
    if(read) return ok(store.view(publication));
    const deleting=request.method==='DELETE', withdrawing=target.action==='withdraw';
    const input=deleting||withdrawing?{}:await readJson(request,publication.kind==='post'?postRequestBytes:16384);
    const action=deleting?'cancelled':withdrawing?'withdrawn':target.action==='release'?'released':'edited';
    const key=mutation(request);
    return ok(await store.mutate(publication,input,action,version(request),key+'.'+await digest(JSON.stringify([action,input]))));
  }
  if(!['draft','released'].includes(publication.state)) throw new HttpError(409,'conflict');
  const media=new MediaStore(env,clock,undefined,budget,{id:session,member,validSince:context.identity.validSince??0},publication.id);
  const actor:Actor={id:member,sessionId:session,role:'member'};
  if(!target.mediaId) {
    const input=await readJson(request,2048);
    if(Object.keys(input).some(key=>!['bytes','sha256','purpose','variantId'].includes(key))||
      typeof input.bytes!=='number'||typeof input.sha256!=='string'||!/^([a-f0-9]{64})$/.test(input.sha256)) throw new HttpError(400,'invalid_request');
    const audio=input.purpose==='audio', content=publication.kind;
    const expected=content==='post'?'post':'gallery';
    const variant=input.variantId==null?null:idOf(input.variantId);
    if(audio&&!['word','voice','radio'].includes(content)||!audio&&!['thumbnail',expected].includes(String(input.purpose))||
      (!!variant)!==(input.purpose==='thumbnail')) throw new HttpError(400,'invalid_request');
    const purpose=audio?null:input.purpose as PhotoPurpose;
    return ok(status(await media.reserve(actor,mutation(request),input.bytes,audio?'audio/mp4':'image/jpeg',
      {purpose,hash:input.sha256,variant})),201);
  }
  const id=idOf(target.mediaId);
  if(request.method==='DELETE') {await media.cancel(actor,id);return empty();}
  const row=await media.status(id,member);
  if(read) return ok(status(row));
  if(target.step==='body') return ok(await media.quarantine(actor,id,await readAsset(request,row)));
  const body=await readJson(request,1024);
  const tier=body.bitrateKbps??96;
  if((tier!==96&&tier!==128)||Object.keys(body).some(key=>key!=='bitrateKbps')) throw new HttpError(400,'invalid_request');
  await media.approve(actor,id,async bytes=>{
    if(row.mime==='image/jpeg'&&row.purpose) return inspectPhoto(bytes,row.purpose)??false;
    if(row.mime!=='audio/mp4') return false;
    const inspected=inspectAudio(bytes);
    return inspected?{...inspected,bitrateKbps:tier}:false;
  });
  return ok(status(await media.status(id,member)));
}

import {AudioCatalog,type AudioKind,type TrackObject} from './audio-catalog.ts';
import {Budget} from './cost.ts';
import {HttpError} from './http.ts';
import {bearer} from './membership-api.ts';
import {type MembershipDependencies,type ReadReservations} from './membership-api.ts';
import {MembershipStore} from './membership-store.ts';
import {isId,type Env} from './platform.ts';
import {allowRate} from './rate.ts';
import {issueDownloadRights} from './offline-rights.ts';

export function audioTarget(path:string) {
  const catalog=/^\/v1\/content\/(voice|radio|word)(?:\/([^/]+))?$/.exec(path);
  if(catalog) return {kind:'catalog',category:catalog[1] as AudioKind,id:catalog[2],methods:'GET'} as const;
  const detail=/^\/v1\/audio\/content\/([^/]+)$/.exec(path);
  if(detail) return {kind:'detail',id:detail[1],methods:'GET'} as const;
  if(path==='/v1/audio/download-rights/renew') return {kind:'downloadRenew',id:undefined,methods:'POST'} as const;
  const playback=/^\/v1\/audio\/([^/]+)\/(stream|grant|download|download-grant)$/.exec(path);
  if(playback) {
    const kind=playback[2] as 'stream'|'grant'|'download'|'download-grant';
    return {kind,id:playback[1],methods:kind==='grant'?'GET':kind==='download-grant'?'POST':'GET, HEAD'} as const;
  }
  return null;
}

export function audioRange(raw:string,size:number) {
  const match=/^bytes=(\d{0,16})-(\d{0,16})$/.exec(raw);
  if(!match||(!match[1]&&!match[2])) return null;
  const first=Number(match[1]),last=Number(match[2]);
  if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)) return null;
  if(!match[1]) return last?{offset:Math.max(0,size-last),length:Math.min(size,last)}:null;
  const end=match[2]?Math.min(size-1,last):size-1;
  return first<=end?{offset:first,length:end-first+1}:null;
}

async function stream(request:Request,track:TrackObject,env:Env) {
  const etag='"'+track.sha256+'"';
  const headers=new Headers({'Accept-Ranges':'bytes','Content-Type':'audio/mp4','Cache-Control':'private, no-store',
    'X-Content-Type-Options':'nosniff','ETag':etag,'X-Media-Version':String(track.version)});
  const match=request.headers.get('if-match');
  if(match!==null&&match!==etag) throw new HttpError(409,'conflict');
  const raw=request.headers.get('range'), ifRange=request.headers.get('if-range');
  const requested=raw!==null&&(ifRange===null||ifRange===etag);
  const range=requested?audioRange(raw,track.bytes):null;
  if(requested&&!range) {
    headers.set('Content-Range','bytes */'+track.bytes);
    return new Response(null,{status:416,headers});
  }
  const object=request.method==='HEAD'?await env.PRIVATE_MEDIA.head(track.objectKey)
    :await env.PRIVATE_MEDIA.get(track.objectKey,range?{range}:undefined);
  if(!object||object.size!==track.bytes||object.customMetadata?.sha256!==track.sha256||
     object.httpMetadata?.contentType!=='audio/mp4') {
    if(object&&'body' in object) await (object.body as ReadableStream).cancel().catch(()=>undefined);
    throw new HttpError(503,'unavailable',15);
  }
  if(range) headers.set('Content-Range',`bytes ${range.offset}-${range.offset+range.length-1}/${track.bytes}`);
  headers.set('Content-Length',String(range?.length??track.bytes));
  return new Response('body' in object?object.body as ReadableStream:null,{status:range?206:200,headers});
}

type Target=NonNullable<ReturnType<typeof audioTarget>>;
export async function handleAudio(request:Request,url:URL,target:Target,env:Env,deps:MembershipDependencies,
  now:number,reads:ReadReservations,network:string):Promise<Response|{data:unknown;status:number}> {
  if((target.id!==undefined||target.kind!=='catalog')&&url.search) throw new HttpError(400,'invalid_request');
  const token=await deps.verify(bearer(request),now);
  if(!token) throw new HttpError(401,'authentication_required');
  const context=await new MembershipStore(env.DB,now,deps.key).context(token,request.headers.get('x-app-session')??'');
  if(context.phase!=='active') throw new HttpError(403,'access_denied');
  const flags=(await env.DB.prepare("SELECT name,enabled FROM feature_flags WHERE name IN ('maintenance_mode','media_grants_enabled','downloads_enabled')")
    .all<{name:string;enabled:number}>()).results;
  if(flags.some(flag=>flag.name==='maintenance_mode'&&flag.enabled===1)) throw new HttpError(503,'maintenance',60);
  const metadata=target.kind==='catalog'||target.kind==='detail';
  if(!metadata&&!flags.some(flag=>flag.name==='media_grants_enabled'&&flag.enabled===1))
    throw new HttpError(503,'cost_limited',60);

  const downloads=target.kind==='download'||target.kind==='download-grant'||target.kind==='downloadRenew';
  if(downloads&&(!deps.offlineSigner||!flags.some(flag=>flag.name==='downloads_enabled'&&flag.enabled===1)))
    throw new HttpError(503,'cost_limited',60);
  const searching=target.kind==='catalog'&&url.searchParams.has('q');
  const group=searching?'search':target.kind, batch=searching||target.kind==='download-grant'||target.kind==='downloadRenew'?1:4, session=context.session.id, member=context.member.id;
  const lease=`audio:${group}:${session}:${network}`;
  const reserve=async()=>{
    const budget=await new Budget(env.DB).admit(searching||downloads?'bulk':'standard',{requests:batch,d1Reads:(searching?3200:group==='catalog'?1700:downloads?520:90)*batch,
      d1Writes:9,d1IndexWrites:12,r2B:group==='stream'||group==='download'?batch:0},now,searching?['search_enabled']:metadata?[]:downloads?['media_grants_enabled','downloads_enabled']:['media_grants_enabled']);
    if(!budget.allowed) throw new HttpError(503,'cost_limited',60);
    const capacity=await allowRate(env.DB,[
      {kind:'user',key:`audio:${group}:${member}`,limit:searching?20:108},
      {kind:'session',key:`audio:${group}:${session}`,limit:searching?16:72},
      {kind:'network',key:`audio:${group}:${network}`,limit:400},
    ],now,batch);
    if(!capacity.allowed) throw new HttpError(429,'rate_limited',capacity.retryAfter);
  };
  if(batch===1) await reserve();
  else await reads.claim(lease,now,reserve);

  const catalog=new AudioCatalog(env.DB,member,now),id=target.id;
  if(id!==undefined&&!isId(id)) throw new HttpError(404,'not_found');
  if(target.kind==='catalog') {
    if(id===undefined) return {data:await catalog.list(target.category,url.searchParams,deps.key),status:200};
    const item=await catalog.detail(id);
    if(item.kind!==target.category) throw new HttpError(404,'not_found');
    return {data:item,status:200};
  }
  if(target.kind==='downloadRenew'||target.kind==='download-grant'&&id)
    return {data:await issueDownloadRights(request,id??null,catalog,context,now,deps.offlineSigner),status:200};
  if(!id) throw new HttpError(404,'not_found');
  if(target.kind==='detail') return {data:await catalog.detail(id),status:200};
  const track=await catalog.track(id,target.kind==='download'?'download':'stream');
  if(target.kind==='grant') return {data:{path:`/v1/audio/${id}/stream`,contentId:track.contentId,
    trackId:id,version:track.version,mode:'relay'},status:200};
  return stream(request,track,env);
}

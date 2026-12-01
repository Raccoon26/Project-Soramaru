import {deletionReceipt,requestDeletion} from './account-deletion.ts';
import {Inbox,notificationKinds,notificationVisible} from './notifications.ts';
import {admit,bearer,type MembershipDependencies,type ReadReservations} from './membership-api.ts';
import {MembershipStore,inputText} from './membership-store.ts';
import {HttpError,readJson} from './http.ts';
import {requireEmptyBody} from './community-api.ts';
import {digest,isId,query,type Env} from './platform.ts';
import {setInstallation,deleteInstallation} from './push.ts';
import {rewardSession} from './reward-member.ts';
import {idempotent} from './writes.ts';
import {moderate} from './community-input.ts';

const categories=['account','community','playback','download','notification','rewards','moderation','privacy','other'];
type Route={kind:string;methods:string;id?:string};

export function memberServicesTarget(path:string):Route|null {
  switch(path) {
    case '/v1/notifications':return {kind:'inbox',methods:'GET'};
    case '/v1/notifications/unread':return {kind:'unread',methods:'GET'};
    case '/v1/notifications/read-all':return {kind:'all-read',methods:'PUT'};
    case '/v1/notifications/personal':return {kind:'personal',methods:'GET'};
    case '/v1/me/notification-preferences':return {kind:'preferences',methods:'GET, PUT'};
    case '/v1/help':return {kind:'help',methods:'GET'};
    case '/v1/help/tickets':return {kind:'ticket',methods:'POST'};
    case '/v1/me/deletion-requests':return {kind:'deletion',methods:'POST'};
    case '/v1/public/deletion-requests':return {kind:'web-deletion',methods:'POST'};
    case '/v1/public/deletion-status':return {kind:'deletion-status',methods:'GET'};
  }
  const match=/^\/v1\/(notifications(?:\/personal)?|push-installations)\/([a-f0-9-]{36})(\/read)?$/.exec(path);
  if(!match||!match[2]||!isId(match[2])) return null;
  if(match[1]==='notifications') return {kind:match[3]?'read':'resolve',id:match[2],methods:match[3]?'PUT':'GET'};
  if(match[3]) return null;
  return {kind:match[1]==='notifications/personal'?'notice':'installation',id:match[2],
    methods:match[1]==='notifications/personal'?'GET':'PUT, DELETE'};
}

export async function handleMemberServices(request:Request,url:URL,route:Route,env:Env,options:MembershipDependencies,
  now:number,network:string,reads:ReadReservations) {
  const {DB:db}=env;
  const {kind,id}=route;
  const result=(data:unknown,status=200)=>({data,status});
  if(url.search&&kind!=='inbox'&&kind!=='personal') throw new HttpError(400,'invalid_request');
  if(kind==='help') return result({categories,policy:'確認・開発用の受付です。個人情報やパスワードは入力しないでください。'});
  if(kind==='deletion-status') {
    await admit(env,now,[{kind:'network',key:'deletion-status:'+network,limit:48}],1,'essential',{extraWrites:1});
    return result(await deletionReceipt(db,bearer(request),now));
  }
  const identity=await options.verify(bearer(request),now);
  if(!identity) throw new HttpError(401,'authentication_required');
  const session=request.headers.get('x-app-session')??'';
  if(kind==='deletion'||kind==='web-deletion') {
    if(kind==='web-deletion') {
      // Exact loopback origin for local HTML, with no cookie-based credentials.
      if(env.APP_ENV!=='local'||url.origin!=='http://127.0.0.1:8787'||request.headers.get('origin')!==url.origin)
        throw new HttpError(403,'access_denied');
    }
    await admit(env,now,[{kind:'user',key:'delete:'+identity.uid,limit:6},{kind:'network',key:'delete:'+network,limit:30}],
      1,'essential',{extraWrites:55});
    const body=await readJson(request,1024);
    if(typeof body['receipt']!=='string'||body['confirm']!==true||Object.keys(body).length!==2) throw new HttpError(400,'invalid_request');
    return result(await requestDeletion(db,identity,body['receipt'],now,kind==='deletion'?session:undefined),202);
  }
  const store=new MembershipStore(db,now,options.key);
  const actor=await store.context(identity,session);
  if(actor.phase!=='active') throw new HttpError(403,'access_denied');
  const read=request.method==='GET';
  const essential=kind==='ticket'||kind==='installation'&&request.method==='DELETE';
  const scope=read?'read':kind;
  const bucket=[{kind:'user' as const,key:'help:'+scope+':'+actor.member.id,limit:read?60:kind==='ticket'?3:18},
    {kind:'network' as const,key:'help:'+scope+':'+network,limit:read?240:60}];
  const lease='member-services:'+(kind==='unread'?'unread:':'read:')+actor.session.id+':'+network;
  const flags=essential?[]:['notifications_enabled' as const];
  const reserve=()=>admit(env,now,bucket,read?4:1,read?'read':essential?'essential':'write',
    {rowsPerRequest:kind==='unread'?1400:320,extraWrites:read?0:10,flags});
  if(read) {
    const current=(await query(db,`SELECT name,enabled FROM feature_flags
      WHERE name IN ('maintenance_mode','notifications_enabled')`).all<{name:string;enabled:number}>()).results;
    if(current.find(flag=>flag.name==='maintenance_mode')?.enabled!==0) throw new HttpError(503,'maintenance',60);
    if(current.find(flag=>flag.name==='notifications_enabled')?.enabled!==1) throw new HttpError(503,'cost_limited',60);
    await reads.claim(lease,now,reserve);
  } else await reserve();
  const inbox=new Inbox(db,actor,now);
  switch(kind) {
    case 'inbox':case 'personal':return result(await inbox.list(url.searchParams,options.key,kind==='personal'));
    case 'unread':return result(await inbox.unread());
    case 'notice':return result(await inbox.notice(id!));
    case 'resolve': {
      const item=await notificationVisible(db,actor.member.id,id!,now);
      if(!item) throw new HttpError(404,'not_found');
      return result(item);
    }
    case 'read':case 'all-read':
      await requireEmptyBody(request);
      if(kind==='read') await inbox.read(id!); else await inbox.readAll();
      return result(null,204);
    case 'preferences': {
      if(!read) {
        const body=await readJson(request,4096);
        const {enabled,muted,version}=body;
        if(Object.keys(body).length!==3||typeof enabled!=='boolean'||!Array.isArray(muted)||muted.length>notificationKinds.length||
          muted.some(value=>typeof value!=='string'||!notificationKinds.includes(value))||new Set(muted).size!==muted.length||
          typeof version!=='number'||!Number.isSafeInteger(version)||version<0) throw new HttpError(400,'invalid_request');
        const guard=rewardSession(actor,6,'?4');
        const updated=await query(db,`INSERT INTO notification_preferences SELECT ?1,?2,?3,1,?4
          WHERE ${guard.sql} AND (?5=0 OR EXISTS(SELECT 1 FROM notification_preferences WHERE member_id=?1))
          ON CONFLICT(member_id) DO UPDATE SET enabled=?2,muted=?3,version=version+1,updated_at=?4
          WHERE version=?5 AND ${guard.sql}`,actor.member.id,enabled?1:0,JSON.stringify(muted),now,version,...guard.values).run();
        if(updated.meta.changes!==1) throw new HttpError(409,'conflict');
      }
      const prefs=await query(db,'SELECT enabled,muted,version FROM notification_preferences WHERE member_id=?',actor.member.id)
        .first<{enabled:number;muted:string;version:number}>();
      return result(prefs?{...prefs,enabled:prefs.enabled===1,muted:JSON.parse(prefs.muted) as string[]}:{enabled:false,muted:[],version:0});
    }
    case 'installation':
      if(request.method==='DELETE') await deleteInstallation(db,actor,id!);
      else {
        if(!options.pushKey) throw new HttpError(503,'unavailable',60);
        await setInstallation(db,actor,id!,now,await readJson(request,4096),options.pushKey);
      }
      return result(null,204);
    case 'ticket': {
      const body=await readJson(request,14_000);
      if(Object.keys(body).some(key=>!['title','body','category','appVersion'].includes(key))) throw new HttpError(400,'invalid_request');
      const category=inputText(body['category'],1,25),title=inputText(body['title'],1,100);
      if(typeof body['body']!=='string') throw new HttpError(400,'invalid_request');
      const detail=body['body'].replace(/\r\n?/g,'\n').trim();
      inputText(detail.replaceAll('\n',' '),1,3000);
      const version=body['appVersion']===undefined?null:inputText(body['appVersion'],1,24);
      if(!categories.includes(category)||version!==null&&!/^\d+\.\d+\.\d+(?:[.+-]\d+)?$/.test(version)) throw new HttpError(400,'invalid_request');
      moderate(title+' '+detail);
      const fingerprint=await digest(JSON.stringify([category,title,detail,version]));
      const ticket=crypto.randomUUID();
      const guard=rewardSession(actor,9,'?6');
      const saved=await idempotent(db,actor.member.id,'support.ticket',request.headers.get('idempotency-key')??'',fingerprint,now,
        ()=>({result:{id:ticket,state:'received'},statements:[]}),
        query(db,`INSERT INTO support_tickets(id,member_id,category,title,body,submitted_at,app_version,fingerprint)
          SELECT ?1,?2,?3,?4,?5,?6,?7,?8 WHERE ${guard.sql} AND NOT EXISTS(SELECT 1 FROM support_tickets
            WHERE member_id=?2 AND fingerprint=?8 AND submitted_at>?6-86400000) RETURNING id`,
        ticket,actor.member.id,category,title,detail,now,version,fingerprint,...guard.values));
      return result(saved,201);
    }
  }
  throw new HttpError(404,'not_found');
}

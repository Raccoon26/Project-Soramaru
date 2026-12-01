import {Budget,costConfiguration,metricDefinitions} from '../../../services/api/src/cost.ts';
import {failure,HttpError,jsonResponse,readJson,validateUrl} from '../../../services/api/src/http.ts';
import {allowRate,EdgeBurst} from '../../../services/api/src/rate.ts';
import {checkEnvironment,isId,query,type Database,type Env} from '../../../services/api/src/platform.ts';
import {StaffAuth,audit,intentDigest,staffCookie,type StaffConfig,type StaffSession} from './auth.ts';
import {actions,requiresProof} from './actions.ts';
import {acceptRole,recoverCredential,roleAction} from './approvals.ts';
import {rightsAction} from './rights.ts';
import {catalogs,checkScope,choice,denied,identifier,invalid,listRecords,missing,reasons,staffWrite} from './records.ts';

type Fetcher={fetch(request:Request):Promise<Response>};
export type StaffBindings=Partial<Env>&{ASSETS?:Fetcher;STAFF_KEY?:string};
type Dependencies=StaffConfig&{key:CryptoKey;clock?:()=>number;network?:()=>string;signIn?:(body:Record<string,unknown>)=>Promise<unknown>;
  providerReady?:()=>Promise<boolean>};

function browserSecurity(response:Response,asset=false) {
  const headers=new Headers(response.headers);
  headers.set('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'");
  headers.set('X-Frame-Options','DENY');
  headers.set('Referrer-Policy','no-referrer');
  headers.set('X-Content-Type-Options','nosniff');
  headers.set('Permissions-Policy','camera=(), microphone=(), geolocation=(), publickey-credentials-get=(self), publickey-credentials-create=(self)');
  if(!asset||!headers.get('content-type')?.includes('javascript')) headers.set('Cache-Control','no-store');
  return new Response(response.body,{status:response.status,headers});
}

const sectionNames:Record<string,string>={
  '/v1/staff/moderation/members':'members','/v1/staff/moderation/reports':'reports',
  '/v1/staff/moderation/posts':'posts','/v1/staff/moderation/comments':'comments',
  '/v1/staff/support/tickets':'tickets','/v1/staff/support/notices':'notices','/v1/staff/privacy/deletion':'deletion',
  '/v1/staff/official/publications':'official','/v1/staff/official/badges':'badges','/v1/staff/official/cards':'cards',
  '/v1/staff/official/stamps':'stamps','/v1/staff/official/rights':'rights', '/v1/staff/official/roles':'role_requests',
  '/v1/staff/official/reviews':'editorial',
  '/v1/staff/operations/jobs':'jobs','/v1/staff/operations/audit':'audit','/v1/staff/operations/backups':'backups',
  '/v1/staff/operations/recovery':'recovery',
  '/v1/staff/operations/push':'push',
};
const actionsRoute='/v1/staff/actions';
const opaque=/^[A-Za-z0-9_-]{43}$/;
const authKinds=['login','registration','step_up'] as const;
const actionable=/^[a-z][a-z_]{1,30}$/;

async function details(env:Env,session:StaffSession,kind:string,id:string,url:URL,now:number,requestId:string) {
  const {DB:db}=env;
  const reason=choice(url.searchParams.get('reason'),reasons);
  if(kind==='tickets') {
    checkScope(session,'support');
    const result=await db.batch([
      query(db,`SELECT id,category,title,body,app_version AS appVersion,submitted_at AS submittedAt,state,version,assignee_id AS assignee
        FROM support_tickets WHERE id=?`,id),
      query(db,`SELECT a.created_at AS at,a.internal_note AS note,p.body AS reply,a.actor_id AS actor
        FROM staff_support_actions a LEFT JOIN personal_notices p ON p.id=a.notice_id
        WHERE a.ticket_id=? ORDER BY a.created_at DESC,a.id DESC LIMIT 20`,id),
      audit(db,session.member,'support','ticket_view',id,reason,now,requestId),
    ]);
    if(!result[0]?.results.length) throw missing();
    return {ticket:result[0].results[0],history:result[1]?.results??[]};
  }
  if(kind==='reports') {
    checkScope(session,'moderation');
    const result=await db.batch([
      query(db,`SELECT id,category,detail,target_kind AS targetKind,target_id AS targetId,target_member_id AS target,
        created_at AS createdAt FROM community_reports WHERE id=?`,id),
      query(db,`SELECT action,reason_code AS reason,created_at AS at FROM staff_audit WHERE scope='moderation'
        AND target_id=? ORDER BY created_at DESC,id DESC LIMIT 20`,id),
      query(db,`SELECT 'post' AS kind,p.id,p.author_id AS authorId,substr(p.body,1,500) AS preview,p.state,p.version FROM posts p
        JOIN community_reports r ON r.target_kind='post' AND r.target_id=p.id WHERE r.id=?1 UNION ALL
        SELECT 'comment',c.id,c.author_id,substr(c.body,1,500),c.state,c.version FROM comments c
        JOIN community_reports r ON r.target_kind='comment' AND r.target_id=c.id WHERE r.id=?1 LIMIT 1`,id),
      query(db,`SELECT p.media_id AS id FROM post_media p JOIN community_reports r ON r.target_kind='post' AND r.target_id=p.post_id
        WHERE r.id=?1 UNION ALL SELECT c.media_id FROM comment_media c JOIN community_reports r
        ON r.target_kind='comment' AND r.target_id=c.comment_id WHERE r.id=?1 LIMIT 10`,id),
      audit(db,session.member,'moderation','report_view',id,reason,now,requestId),
    ]);
    if(!result[0]?.results.length) throw missing();
    return {report:result[0].results[0],history:result[1]?.results??[],content:result[2]?.results[0]??null,media:result[3]?.results??[]};
  }
  if(kind==='members') {
    checkScope(session,'members');
    const result=await db.batch([
      query(db,`SELECT m.id,m.member_no AS memberNumber,m.state,m.joined_at AS joinedAt,m.version,p.nickname
        FROM members m LEFT JOIN member_profiles p ON p.member_id=m.id WHERE m.id=?`,id),
      query(db,`SELECT id,device_os AS os,created_at AS createdAt,expires_at AS expiresAt,revoked_at AS revokedAt
        FROM member_sessions WHERE member_id=? ORDER BY created_at DESC,id LIMIT 20`,id),
      query(db,`SELECT id,target_kind AS kind,category,created_at AS createdAt
        FROM community_reports WHERE target_member_id=? ORDER BY created_at DESC,id LIMIT 10`,id),
      audit(db,session.member,'members','member_view',id,reason,now,requestId),
    ]);
    if(!result[0]?.results.length) throw missing();
    return {member:result[0].results[0],sessions:result[1]?.results??[],reports:result[2]?.results??[]};
  }
  if(kind==='official') {
    checkScope(session,'official');
    const results=await db.batch([
      query(db,`SELECT p.id,p.kind,p.state,p.version,p.publish_at AS publishAt,p.authorization_until AS authorizedUntil,
        json_extract(p.body,'$.title') AS title,i.display_name AS identity FROM official_publications p
        JOIN official_identities i ON i.id=p.identity_id AND i.member_id=p.owner_id WHERE p.id=?`,id),
      query(db,`SELECT state,count(*) AS items FROM (SELECT state FROM media_reservations WHERE official_publication=? LIMIT 25)
        GROUP BY state`,id),
      query(db,`SELECT action,version,created_at AS at FROM official_publication_audit WHERE publication_id=?
        ORDER BY version DESC LIMIT 20`,id),
      query(db,`SELECT rights_ref AS category,evidence_ref AS evidence,state,starts_at AS createdAt,expires_at AS expiresAt
        FROM staff_rights_decisions WHERE target_kind='publication' AND target_id=? ORDER BY starts_at DESC,id LIMIT 8`,id),
      audit(db,session.member,'official','publication_view',id,reason,now,requestId),
    ]);
    if(!results[0]?.results.length) throw missing();
    return {publication:results[0].results[0],media:results[1]?.results??[],history:results[2]?.results??[],rights:results[3]?.results??[]};
  }
  throw missing();
}

type WorkloadSample={at:number;data:Record<string,number>|null};
class WorkloadSamples {
  private readonly samples=new WeakMap<Database,{at:number;sample:WorkloadSample|null}>();

  async get(db:Database,now:number) {
    const previous=this.samples.get(db);
    if(previous&&now>=previous.at&&now-previous.at<30_000) return previous.sample;
    const active={at:now,sample:null as WorkloadSample|null};
    this.samples.set(db,active);
    active.sample=await this.sample(db,now).catch(()=>null);
    return active.sample;
  }

  private async sample(db:Database,now:number):Promise<WorkloadSample|null> {
    if(!(await new Budget(db).admit('bulk',{d1Reads:30_000},now,['scheduled_jobs_enabled'])).allowed) return null;
    const data=await query(db,`WITH recent AS MATERIALIZED (SELECT state,joined_at FROM members ORDER BY rowid DESC LIMIT 5001),
      sessions AS MATERIALIZED (SELECT member_id,last_seen,revoked_at FROM member_sessions ORDER BY rowid DESC LIMIT 5001),
      reports AS MATERIALIZED (SELECT report.id,coalesce(c.state,'new') AS state FROM community_reports report
        LEFT JOIN staff_report_cases c ON c.report_id=report.id ORDER BY report.rowid DESC LIMIT 1001),
      tickets AS MATERIALIZED (SELECT state FROM support_tickets ORDER BY rowid DESC LIMIT 1001),
      member_totals AS (SELECT count(*) AS registered,count(CASE WHEN state='active' THEN 1 END) AS active,
        count(CASE WHEN state='suspended' THEN 1 END) AS suspended,count(CASE WHEN state='deleting' THEN 1 END) AS deleting,
        count(CASE WHEN joined_at>=?1-86400000 THEN 1 END) AS newMembers FROM recent),
      active_totals AS (SELECT count(DISTINCT CASE WHEN revoked_at IS NULL AND last_seen>=?1-86400000 THEN member_id END) AS dau,
        count(DISTINCT CASE WHEN revoked_at IS NULL AND last_seen>=?1-2592000000 THEN member_id END) AS mau,
        count(*) AS sampledSessions FROM sessions),
      report_totals AS (SELECT count(*) AS sampledReports,
        count(CASE WHEN state IN ('new','reviewing','reopened','needs_information') THEN 1 END) AS openReports FROM reports),
      support_totals AS (SELECT count(*) AS sampledTickets,count(CASE WHEN state='received' THEN 1 END) AS openTickets FROM tickets)
      SELECT * FROM member_totals CROSS JOIN active_totals CROSS JOIN report_totals CROSS JOIN support_totals`,now)
      .first<Record<string,number>>();
    return {at:now,data};
  }
}

async function dashboard(env:Env,session:StaffSession,now:number,samples:WorkloadSamples,providerReady?:()=>Promise<boolean>) {
  checkScope(session,'operations');
  const db=env.DB;
  if(!(await new Budget(db).admit('essential',{d1Reads:300,d1Writes:3,r2B:2},now)).allowed) throw new HttpError(503,'cost_limited',60);
  const [data,storage,firebase,workload]=await Promise.all([db.batch([
    query(db,"SELECT day,month,counters,snapshot_at AS snapshotAt,snapshot FROM usage_windows WHERE name='service'"),
    query(db,'SELECT held_bytes AS held FROM media_capacity WHERE singleton=1'),
    query(db,'SELECT held_bytes AS held FROM official_media_pool WHERE id=1'),
    query(db,'SELECT name,enabled,version,updated_at AS updatedAt FROM feature_flags ORDER BY name'),
    query(db,'SELECT name,byte_limit AS bytes,version,updated_at AS updatedAt FROM staff_limits ORDER BY name'),
    query(db,'SELECT max(version) AS schema FROM schema_migrations'),
    query(db,`SELECT id,kind,state,attempts,last_error AS error,run_at AS at
      FROM scheduled_jobs WHERE state IN ('ready','leased','dead') ORDER BY run_at,id LIMIT 12`),
    query(db,`SELECT id,scope,action,target_id AS target,reason_code AS reason,created_at AS at
      FROM staff_audit WHERE scope='operations' ORDER BY created_at DESC,id DESC LIMIT 12`),
    query(db,`SELECT id,kind,publish_at AS publishAt FROM official_publications WHERE state='released' AND publish_at>?1
      AND authorization_until>publish_at ORDER BY publish_at,id LIMIT 12`,now),
    query(db,'SELECT max(verified_at) AS backupAt FROM staff_backup_manifests'),
  ]),Promise.all([env.PRIVATE_MEDIA.head('readiness'),env.QUARANTINE.head('readiness')]).then(()=>true).catch(()=>false),
  providerReady?providerReady().catch(()=>false):Promise.resolve(null),samples.get(db,now)]);
  const usage=data[0]?.results[0] as {snapshotAt:number;counters:string;snapshot:string;day:string;month:string}|undefined;
  if(!usage) throw new HttpError(503,'unavailable');
  return {at:now,health:'local',schema:data[5]?.results[0]??null,flags:data[3]?.results??[],limits:data[4]?.results??[],
    readiness:{d1:true,r2:storage,firebase,push:'unconnected'},workload:workload?.data??null,workloadAt:workload?.at??null,
    schedule:data[8]?.results??[],lastBackup:data[9]?.results[0]??null,
    estimate:JSON.parse(usage.counters) as unknown,provider:usage.snapshotAt>0?JSON.parse(usage.snapshot) as unknown:null,
    observedAt:usage.snapshotAt||null,stale:usage.snapshotAt<=0||now-usage.snapshotAt>costConfiguration().snapshotTtl,
    day:usage.day,month:usage.month,allowances:metricDefinitions,storage:data[1]?.results[0],officialStorage:data[2]?.results[0],
    jobs:data[6]?.results??[],changes:data[7]?.results??[]};
}

export function createStaffHandler(options:Dependencies) {
  const burst=new EdgeBurst(40);
  const samples=new WorkloadSamples();
  return async (request:Request,binding:StaffBindings) => {
    const requestId=crypto.randomUUID(),now=options.clock?.()??Date.now();
    const json=(value:unknown,status=200,extra:HeadersInit={})=>browserSecurity(jsonResponse(value,requestId,status,extra));
    let stage='routing';
    try {
      const url=validateUrl(request.url);
      const path=url.pathname;
      if(url.origin!==options.origin) throw missing();
      if(!path.startsWith('/v1/staff/')) {
        if(!['GET','HEAD'].includes(request.method)||!(path==='/'||path==='/index.html'||path.startsWith('/assets/'))) throw missing();
        return browserSecurity(binding.ASSETS?await binding.ASSETS.fetch(request):new Response(null,{status:404}),true);
      }
      if(!['GET','POST'].includes(request.method)) return browserSecurity(failure(new HttpError(405,'method_not_allowed'),requestId,'GET, POST'));
      const origin=request.headers.get('origin'),browserSite=request.headers.get('sec-fetch-site');
      if(origin!==null&&origin!==options.origin||browserSite!==null&&!['same-origin','none'].includes(browserSite)) throw denied();
      if(request.method==='POST'&&(request.headers.get('origin')!==options.origin||request.headers.get('x-staff-request')!=='1')) throw denied();
      if(!burst.allow(now)) throw new HttpError(429,'rate_limited',2);
      stage='bindings';
      const env=checkEnvironment(binding);
      const db=env.DB,auth=new StaffAuth(db,options,now);
      const budget=new Budget(db);
      // The console remains reachable during maintenance within existing essential headroom.
      async function enforce(scope:string,member:string,limit:number) {
        stage='budget';
        if(!(await budget.admit('essential',{requests:1,d1Reads:160,d1Writes:14,d1IndexWrites:12},now)).allowed)
          throw new HttpError(503,'cost_limited',60);
        stage='rate';
        const rate=await allowRate(db,[
          {kind:'operation',key:'staff:'+scope,limit:200},
          {kind:'user',key:'staff:'+scope+':'+member,limit},
        ],now);
        if(!rate.allowed) throw new HttpError(429,'rate_limited',rate.retryAfter);
      }
      if(path.startsWith('/v1/staff/auth/')&&request.method==='POST') {
        if(url.search) throw invalid();
        const body=await readJson(request);
        const mode=path.slice('/v1/staff/auth/'.length);
        await enforce('auth',options.network?.()??'local',80);
        stage='authentication';
        if(mode==='token'&&options.signIn) return json(await options.signIn(body));
        if(mode==='accept-role') return json(await acceptRole(db,auth,request,body,now,requestId));
        if(mode==='recover-credential') return json(await recoverCredential(db,auth,request,body,now,requestId));
        if(mode==='logout') {
          const session=await auth.session(request,false);
          await auth.end(session,requestId);
          return json({status:'ended'},200,{'Set-Cookie':staffCookie('',0)});
        }
        if(mode!=='begin'&&mode!=='verify') throw missing();
        const kind=choice(body['kind'],authKinds);
        const session=kind==='step_up'?await auth.session(request):kind==='registration'?await auth.enrollmentSession(request):null;
        const actor=kind==='step_up'?session!:await auth.identity(request);
        if(mode==='begin') {
          let proof:string|null=null;
          if(kind==='registration') proof=await auth.enrollment(actor,body['handoff'],session);
          if(kind==='step_up') {
            const payload=body['intent'];
            if(!payload||typeof payload!=='object'||Array.isArray(payload)) throw invalid();
            proof=await intentDigest(actionsRoute,payload as Record<string,unknown>);
          }
          return json(await auth.begin(kind,actor,session,proof));
        }
        if(kind==='registration') {
          await auth.register(actor,session,body,requestId);
          return json({status:'registered'},201);
        }
        const secret=await auth.authenticate(kind,actor,session,body,requestId,request);
        if(kind==='step_up') return json({proof:secret});
        return json({status:'authenticated'},200,{'Set-Cookie':staffCookie(secret,1800)});
      }
      stage='session';
      const session=await auth.session(request);
      await enforce(request.method==='GET'?'read':'write',session.member,request.method==='GET'?45:20);
      stage='operation';
      if(request.method==='GET') {
        if(path==='/v1/staff/auth/session'&&!url.search) return json({member:session.member,scopes:session.scopes,expiresAt:session.expiresAt});
        if(path==='/v1/staff/auth/credentials'&&!url.search) {
          const rows=await query(db,`SELECT id,alias,device_type AS device,created_at AS createdAt,revoked_at AS revokedAt
            FROM staff_credentials WHERE member_id=? ORDER BY created_at DESC,id LIMIT 12`,session.member).all();
          return json({items:rows.results});
        }
      if(path==='/v1/staff/operations/status'&&!url.search) return json(await dashboard(env,session,now,samples,options.providerReady));
        const match=/^\/v1\/staff\/moderation\/media\/([a-f0-9-]{36})$/.exec(path);
        if(match&&match[1]) {
          checkScope(session,'moderation');
          const report=identifier(url.searchParams.get('report')),reason=choice(url.searchParams.get('reason'),reasons);
          const row=await query(db,`SELECT m.object_key AS key,m.actual_bytes AS bytes FROM community_reports r
            JOIN media_objects m ON m.id=?2 AND m.mime='image/jpeg'
            JOIN media_reservations x ON x.id=m.id AND x.state IN ('approved','attached') WHERE r.id=?1 AND (
              r.target_kind='post' AND EXISTS(SELECT 1 FROM post_media WHERE post_id=r.target_id AND media_id=m.id)
              OR r.target_kind='comment' AND EXISTS(SELECT 1 FROM comment_media WHERE comment_id=r.target_id AND media_id=m.id))`,
          report,match[1]).first<{key:string;bytes:number}>();
          if(!row||row.bytes>800_000||!(await budget.admit('essential',{r2B:1,d1Writes:3},now)).allowed) throw missing();
          await audit(db,session.member,'moderation','evidence_view',report,reason,now,requestId).run();
          const image=await env.PRIVATE_MEDIA.get(row.key);
          if(!image||image.size!==row.bytes) throw missing();
          return browserSecurity(new Response(image.body,{headers:{'Content-Type':'image/jpeg','Content-Length':String(image.size)}}));
        }
        const pair=Object.entries(sectionNames).find(([route])=>path.startsWith(route+'/'));
        const suffix=pair?path.slice(pair[0].length+1):null;
        if(pair&&suffix&&isId(suffix)) return json(await details(env,session,pair[1],suffix,url,now,requestId));
        if(Object.hasOwn(sectionNames,path)) {
          const section=sectionNames[path]!;
          checkScope(session,catalogs[section]!.scope);
          const needle=url.searchParams.get('q');
          if(needle!==null&&!(section==='members'&&/^SM-[0-9A-F]{14}$/i.test(needle))&&
            !(await budget.admit('standard',{d1Reads:12_000,d1Writes:3},now)).allowed) throw new HttpError(503,'cost_limited',60);
          return json(await listRecords(db,options.key,session,section,now,url.searchParams));
        }
        throw missing();
      }
      if(path!==actionsRoute||url.search) throw missing();
      const body=await readJson(request);
      const action=body['action'];
      if(typeof action!=='string'||!actionable.test(action)) throw invalid();
      const supplied=request.headers.get('x-staff-proof');
      if(action==='credential_revoke') {
        if(!supplied||!opaque.test(supplied)) throw denied();
        await auth.revokeCredential(session,identifier(body['target']),supplied,await intentDigest(path,body),requestId);
        return json({status:'saved'});
      }
      const write=await actions(db,session,action,body,now)??await roleAction(db,session,action,body,now)??await rightsAction(db,session,action,body,now);
      if(!write) throw missing();
      const proof=requiresProof(action)?{token:supplied??'',purpose:await intentDigest(path,body)}:undefined;
      if(proof&&!opaque.test(proof.token)) throw denied();
      await staffWrite(db,session,write,now,requestId,proof);
      return json({id:write.target,status:'saved'});
    } catch(error) {
      const outcome=error instanceof HttpError?error:new HttpError(503,'unavailable',30);
      if([403,409,429,503].includes(outcome.status)) console.warn(JSON.stringify({operation:'staff',stage,requestId,
        status:outcome.status,code:outcome.code}));
      return browserSecurity(failure(outcome,requestId));
    }
  };
}

export default {
  async fetch(request:Request,binding:StaffBindings) {
    const url=new URL(request.url);
    if(url.pathname.startsWith('/v1/')||!binding.ASSETS||!['GET','HEAD'].includes(request.method)) {
      return browserSecurity(new Response(null,{status:404}));
    }
    return browserSecurity(await binding.ASSETS.fetch(request),true);
  },
};

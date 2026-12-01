
import type { HealthResponse } from '@soramaru/shared';
import type { Env, QueryMeta } from './platform.ts';
import { checkEnvironment, query, schemaVersion } from './platform.ts';
import { authenticate, denyUnconfigured } from './auth.ts';
import type { Verifier } from './auth.ts';
import { Budget } from './cost.ts';
import { EdgeBurst, allowRate } from './rate.ts';
import type { TrustedNetwork } from './rate.ts';
import { failure, HttpError, jsonResponse, validateUrl } from './http.ts';
import {maintainStaff} from './staff-effects.ts';
import { enqueue, outboxHandler, runJobs } from './jobs.ts';
import { MediaStore } from './media.ts';
import { auditStatement } from './writes.ts';
import { handleMembership,membershipTarget,ReadReservations } from './membership-api.ts';
import type { MembershipDependencies } from './membership-api.ts';
import { observeDatabase } from './membership-metrics.ts';

import { communityTarget,handleCommunity } from './community-api.ts';

import { handlePhoto,photoTarget } from './photo-api.ts';
import { playlistTarget,handlePlaylists } from './playlists.ts';
import { audioTarget,handleAudio } from './audio-api.ts';
import { discoveryTarget,handleDiscovery } from './discovery-api.ts';
import { refreshPopular } from './discovery.ts';
import { pruneDiscoveryData,retentionDue } from './discovery-retention.ts';
import { backfillSearch,type SearchKind } from './search-index.ts';
import {handleOfficial,officialTarget} from './official-api.ts';
import {emitOfficialPublication,pruneRetiredOfficialMedia} from './official-store.ts';
import {isId} from './platform.ts';
import {handleRewards,rewardsTarget} from './reward-api.ts';
import {rewardJobs,rewardTick} from './reward-jobs.ts';
import {handleMemberServices,memberServicesTarget} from './member-services.ts';
import {memberDeletionJobs,type DeleteIdentity} from './account-deletion.ts';
import {projectNotification} from './notifications.ts';
import {deliverPendingPush,pushFanout,queuePersonalPush,type PushSender} from './push.ts';
import {supportWeb} from './support-web.ts';

type Operation = 'health' | 'readiness' | 'session' | 'community' | 'discovery' | 'audio' | 'playlist' | 'photo' | 'official' | 'rewards' | 'membership' | 'member-services' | 'unknown';
interface Event {
  requestId: string;
  operation: Operation;
  status: number;
  durationMs: number;
  estimatedGate: string | null;
  d1: { reads: number; writes: number };
}

interface Dependencies {
  verify: Verifier;
  clock: () => number;
  log: (event: Event) => void;
  network: TrustedNetwork;
  burst: EdgeBurst;
  membership?: MembershipDependencies;
}

function aggregate(meta: QueryMeta[], field: 'rows_read' | 'rows_written') {
  return meta.reduce((sum,item) => sum + item[field],0);
}

export function createApi(overrides: Partial<Dependencies> = {}) {
  const { verify,clock,log,network,burst,membership } = {
    verify: denyUnconfigured,clock: Date.now,log: (event: Event) => console.info(JSON.stringify(event)),
    network: () => null,burst: new EdgeBurst(),...overrides,
  };

  const readReservations=new ReadReservations();

  return function fetch(request: Request, binding?: Partial<Env>): Response | Promise<Response> {
    const id = crypto.randomUUID();
    const start = performance.now();
    let operation: Operation = 'unknown';
    let tier: string | null = null;
    const meta: QueryMeta[] = [];
    const send = (response: Response) => {
      log({ requestId:id,operation,status:response.status,durationMs:Math.max(0,Math.round(performance.now()-start)),
        estimatedGate:tier,d1:{ reads:aggregate(meta,'rows_read'),writes:aggregate(meta,'rows_written') } });
      return response;
    };
    let url: URL;
    try {
      url = validateUrl(request.url);
    } catch {
      return send(failure(new HttpError(400,'invalid_request'),id));
    }
    const support=membership?supportWeb(url.pathname,request,binding?.APP_ENV??''):null;
    if(support) return send(support);
    const target=membership?membershipTarget(url.pathname):null;
    const community=membership?communityTarget(url.pathname):null;
    const photo=membership?photoTarget(url.pathname):null;
    const discovery=membership?discoveryTarget(url.pathname):null;
    const audio=membership?audioTarget(url.pathname):null;
    const playlist=membership?playlistTarget(url.pathname):null;
    const official=membership?officialTarget(url.pathname):null;
    const rewards=membership?rewardsTarget(url.pathname):null;
    const services=membership?memberServicesTarget(url.pathname):null;
    const route=services??rewards??official??audio??playlist??discovery??target??community??photo;
    if (route&&membership) {
      operation=services?'member-services':rewards?'rewards':official?'official':audio?'audio':playlist?'playlist':discovery?'discovery':photo?'photo':community?'community':'membership';
      if (!route.methods.split(', ').includes(request.method)) {
        return send(failure(new HttpError(405,'method_not_allowed'),id,route.methods));
      }
      if ((url.search&&!community&&!photo&&!discovery&&!audio&&!playlist&&!rewards&&!services)||(['GET','DELETE'].includes(request.method)&&request.body!==null)) {
        return send(failure(new HttpError(400,'invalid_request'),id));
      }
      const now=clock();
      if (!burst.allow(now)) return send(failure(new HttpError(429,'rate_limited',1),id));
      return (async()=>{
        try {
          const env=checkEnvironment(binding);
          const observed=observeDatabase(env.DB,value=>meta.push(value));
          const activeEnv={...env,DB:observed};
          const scope=network()??'unattributed';
          const result=services?await handleMemberServices(request,url,services,activeEnv,membership,now,scope,readReservations):
            rewards?await handleRewards(request,url,rewards,activeEnv,membership,now,scope):official?await handleOfficial(request,url,official,activeEnv,membership,clock,scope):audio?await handleAudio(request,url,audio,activeEnv,membership,now,readReservations,scope):playlist?await handlePlaylists(request,url,playlist,activeEnv,membership,now,scope):discovery?await handleDiscovery(request,url,discovery,activeEnv,membership,now,readReservations,scope):photo?await handlePhoto(request,url,photo,activeEnv,membership,clock,readReservations,scope):community
            ? await handleCommunity(request,url,community,activeEnv,membership,now,readReservations,scope)
            : await handleMembership(request,target!,activeEnv,membership,now,readReservations,scope);
          if(result instanceof Response) {
            result.headers.set('X-Request-Id',id);
            return send(result);
          }
          return send(result.status===204
            ? new Response(null,{status:204,headers:{'Cache-Control':'no-store','X-Request-Id':id}})
            : jsonResponse(result.data,id,result.status));
        } catch (error) {
          return send(failure(error instanceof HttpError?error:new HttpError(503,'unavailable',30),id));
        }
      })();
    }
    switch (url.pathname) {
      case '/v1/health': operation = 'health'; break;
      case '/v1/ready': operation = 'readiness'; break;
      case '/v1/me/session': operation = 'session'; break;
      default: return send(failure(new HttpError(404,'not_found'),id));
    }
    if (request.method !== 'GET') return send(failure(new HttpError(405,'method_not_allowed'),id,'GET'));
    if (url.search || request.body !== null) return send(failure(new HttpError(400,'invalid_request'),id));
    if (operation === 'health') {
      return send(jsonResponse({status:'ok'} satisfies HealthResponse,id));
    }
    if (!burst.allow(clock())) return send(failure(new HttpError(429,'rate_limited',1),id));

    return (async () => {
      try {
        const env = checkEnvironment(binding);
        if (operation === 'readiness') {
          const result = await query(env.DB,'SELECT max(version) AS version FROM schema_migrations').all<{ version: number }>();
          meta.push(result.meta);
          if (result.results[0]?.version !== schemaVersion) throw new HttpError(503,'unavailable',30);
          return send(jsonResponse({status:'ready'},id));
        }
        const now = clock();
        // Only the official test harness injects a verifier. The runtime entrypoint
        // never passes one and rejects staging/production configuration.
        const actor = await authenticate(env.DB,request.headers.get('authorization'),
          env.APP_ENV === 'test' ? verify : denyUnconfigured,now,result => meta.push(result));
        const networkKey = network() ?? 'unattributed';
        const scopes = [
          { kind:'user',key:actor.id,limit:60 },
          { kind:'session',key:actor.sessionId,limit:30 },
          { kind:'network',key:networkKey,limit:120 },
          { kind:'operation',key:'session',limit:180 },
        ] as const;
        const admission = await new Budget(env.DB).admit('standard',{
          requests:1,d1Reads:36,d1Writes:scopes.length*2,d1IndexWrites:scopes.length,
        },now);
        meta.push(admission.meta);
        tier = admission.tier ?? 'denied';
        if (!admission.allowed) {
          const flag = await query(env.DB,"SELECT enabled FROM feature_flags WHERE name='maintenance_mode'").all<{enabled:number}>();
          meta.push(flag.meta);
          throw new HttpError(503,flag.results[0]?.enabled === 1 ? 'maintenance' : 'cost_limited',60);
        }
        const limit = await allowRate(env.DB,scopes,now);
        meta.push(limit.meta);
        if (!limit.allowed) throw new HttpError(429,'rate_limited',limit.retryAfter);
        return send(jsonResponse({role:actor.role},id));
      } catch (error) {
        return send(failure(error instanceof HttpError ? error : new HttpError(503,'unavailable',30),id));
      }
    })();
  };
}

type Background={deleteIdentity?:DeleteIdentity;push?:{key:CryptoKey;send:PushSender;cutoff:number}};
type ScheduledInvocation={scheduledTime?:number;cron?:string};

export async function scheduled(controller: ScheduledInvocation | null, bindings: Partial<Env>,background:Background={}) {
    const env = checkEnvironment(bindings);
    const now = Date.now();
    const budget = new Budget(env.DB);
    if(controller?.cron==='1-59/2 * * * *') {
      const due=await query(env.DB,`SELECT 1 FROM scheduled_jobs WHERE kind='member_deletion'
        AND (state='ready' AND run_at<=?1 OR state='leased' AND lease_until<=?1) LIMIT 1`,now).first();
      if(!due) return;
      const deletion=await budget.admit('essential',{jobRuns:1,d1Reads:1800,d1Writes:260,d1IndexWrites:300,r2A:12},now);
      if(deletion.allowed) await runJobs(env.DB,memberDeletionJobs(env,background.deleteIdentity),Date.now,1,true);
      return;
    }
    if(controller?.cron==='*/2 * * * *') {
      const due=await query(env.DB,`SELECT 1 WHERE EXISTS(SELECT 1 FROM scheduled_jobs
        WHERE (kind='deliver_outbox' OR ?2=1 AND kind='push_fanout')
        AND (state='ready' AND run_at<=?1 OR state='leased' AND lease_until<=?1))
        OR (?2=1 AND EXISTS(SELECT 1 FROM push_attempts
          WHERE state IN ('queued','retry','sending') AND retry_at<=?1))`,now,background.push?1:0).first();
      if(!due) return;
      const push=background.push;
      const inbox=await budget.admit('bulk',{jobRuns:4,d1Reads:1200,d1Writes:185,d1IndexWrites:180,
        notificationWork:push?4:0},now,['notifications_enabled','scheduled_jobs_enabled']);
      if(inbox.allowed) {
        await runJobs(env.DB,{deliver_outbox:outboxHandler(env.DB,async event=>{
          await projectNotification(env.DB,event,Date.now());
          if(push) await queuePersonalPush(env.DB,event.id,Date.now(),push.cutoff);
        })},Date.now,push?2:4);
        if(push) {
          await runJobs(env.DB,pushFanout(env.DB),Date.now,1);
          await deliverPendingPush(env.DB,push.key,push.send,Date.now());
        }
      }
      return;
    }
    const admission = await budget.admit('essential',{ jobRuns:1,d1Reads:140,d1Writes:85,
      d1IndexWrites:40,r2A:12,r2B:15 },now);
    if (!admission.allowed) return;
    // Keep revoked/session history for 30 days and prune at most 20 per tick.
    await query(env.DB,`DELETE FROM member_sessions WHERE id IN (
      SELECT id FROM (SELECT id FROM member_sessions WHERE expires_at<? ORDER BY expires_at,id LIMIT 80) expired
      WHERE NOT EXISTS(SELECT 1 FROM push_installations p WHERE p.session_id=expired.id) LIMIT 20)`,now-30*86400000).run();
    const eventTime = controller?.scheduledTime ?? now;
    const window = Math.floor((Number.isSafeInteger(eventTime) && eventTime >= 0 && eventTime <= now ? eventTime : now)/900_000);
    const store = new MediaStore(env);
    const optional = await query(env.DB,`SELECT count(*) AS open FROM feature_flags
      WHERE (name='scheduled_jobs_enabled' AND enabled=1) OR (name='maintenance_mode' AND enabled=0)`).first<{open:number}>();
    const normal=optional?.open===2&&admission.tier==='normal';
    await enqueue(env.DB,'expire_uploads','expiry:' + window,{},now,{required:true}).run();
    if(normal&&window%4===0) await rewardTick(env.DB,now);
    // Bound D1 subrequests per invocation. One reward job may reconcile eight
    // members, and routine R2 and discovery maintenance have independent limits.
    if(normal&&window%4===1&&controller?.cron) {
      await runJobs(env.DB,rewardJobs(env.DB),Date.now,1);
      return;
    }
    if(normal&&window%4===0) {
      if(await retentionDue(env.DB,now)) {
        const retention=await budget.admit('bulk',{d1Reads:2_400,d1Writes:410,d1IndexWrites:250},now,['scheduled_jobs_enabled']);
        if(retention.allowed) await pruneDiscoveryData(env.DB,now);
      }
      const discovery=await budget.admit('optional-write',{d1Reads:580,d1Writes:130,d1IndexWrites:30},now,['search_enabled','scheduled_jobs_enabled']);
      if(discovery.allowed) await enqueue(env.DB,'maintain_discovery','discovery:'+Math.floor(window/4),{hour:Math.floor(window/4)},now).run();
      const pending=await query(env.DB,`SELECT 1 FROM scheduled_jobs WHERE kind='reconcile_media'
        AND state IN ('ready','leased') LIMIT 1`).first();
      if(!pending) await enqueue(env.DB,'reconcile_media','media-scan:'+window,{},now).run();
    }
    await runJobs(env.DB,{
      expire_uploads:async () => {
        await store.expire();
        const staffMaintenance=await budget.admit('essential',{d1Reads:90,d1Writes:62,d1IndexWrites:65},Date.now());
        if(staffMaintenance.allowed) await maintainStaff(env.DB,Date.now());
        if(normal) {await pruneRetiredOfficialMedia(env.DB,now);await store.pruneUnreferenced();}
      },
      ...(normal?{publish_notice:async (payload:unknown)=>{
        const input=payload as {id?:string;version?:number};
        if(typeof input.id!=='string'||!isId(input.id)||typeof input.version!=='number'||!Number.isSafeInteger(input.version)) return;
        await emitOfficialPublication(env.DB,input.id,input.version,Date.now());
      },maintain_discovery:async (payload:unknown)=>{
        const hour=(payload as {hour:number}).hour;
        const kinds:SearchKind[]=['post','member','tag','album'];
        if(!Number.isSafeInteger(hour)||hour<0) throw new Error('Invalid discovery window');
        const budgeted=await budget.admit('bulk',{d1Reads:2_500,d1Writes:250,d1IndexWrites:70},now,
          ['search_enabled','scheduled_jobs_enabled']);
        if(!budgeted.allowed)throw new Error('Discovery budget paused');
        await refreshPopular(env.DB,now);
        await backfillSearch(env.DB,kinds[hour%kinds.length]!,10);
      },reconcile_media:async (payload:unknown,jobId:string)=>{
        const inputs=payload as {quarantine?:string|null;private?:string|null;catalog?:string|null};
        const next:{quarantine:string|null;private:string|null;catalog:string|null}={quarantine:null,private:null,catalog:null};
        for(const bucket of ['quarantine','private'] as const) {
          if(inputs[bucket]!==null) next[bucket]=(await store.reconcile(bucket,inputs[bucket])).cursor;
        }
        if(inputs.catalog!==null) {
          const result=await store.verifyApproved(inputs.catalog);
          next.catalog=result.cursor;
          if(result.missing) await auditStatement(env.DB,'job_failure','failed',Date.now()).run();
        }
        if(next.quarantine||next.private||next.catalog) {
          await enqueue(env.DB,'reconcile_media','media-next:'+jobId,next,now+900_000).run();
        }
      }}:{}),
    },Date.now,5,!normal);
}

export default {fetch:createApi(),scheduled:(controller:ScheduledInvocation|null,bindings:Partial<Env>)=>scheduled(controller,bindings)};

import {openCursor,pageSize,sealCursor} from '../../../services/api/src/paging.ts';
import {HttpError} from '../../../services/api/src/http.ts';
import {digest,isId,query,type Database,type SqlValue,type Statement} from '../../../services/api/src/platform.ts';
import {policyDocuments,policyVersion} from '../../../services/api/src/membership-policy.ts';
import type {Scope,StaffSession} from './auth.ts';

export const reasons=['policy','safety','privacy','rights','capacity','maintenance','recovery','confirmed'] as const;
export const invalid=()=>new HttpError(400,'invalid_request');
export const denied=()=>new HttpError(403,'access_denied');
export const missing=()=>new HttpError(404,'not_found');
export const conflict=()=>new HttpError(409,'conflict');

export function identifier(value:unknown) {
  if(typeof value!=='string'||!isId(value)) throw invalid();
  return value;
}

export function text(value:unknown,max:number,allowBreaks=false) {
  if(typeof value!=='string') throw invalid();
  const clean=value.normalize('NFC').trim();
  if(clean.length<1||[...clean].length>max||/[<>\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(allowBreaks?clean.replaceAll('\n',''):clean)) throw invalid();
  return clean;
}

export function integer(value:unknown,min:number,max:number) {
  if(typeof value!=='number'||!Number.isSafeInteger(value)||value<min||value>max) throw invalid();
  return value;
}

export function choice<T extends string>(value:unknown,choices:readonly T[]):T {
  if(typeof value!=='string'||!choices.includes(value as T)) throw invalid();
  return value as T;
}

type Catalog={scope:Scope;sql:string;id:string;at:string;status?:string;search?:string;author?:string};
export const catalogs:Record<string,Catalog>={
  members:{scope:'members',sql:`SELECT m.id,m.member_no AS memberNumber,p.nickname,m.state,m.version,m.joined_at AS createdAt
    FROM members m LEFT JOIN member_profiles p ON p.member_id=m.id`,id:'m.id',at:'m.joined_at',status:'m.state',search:"m.member_no LIKE ? ESCAPE '!' OR p.nickname LIKE ? ESCAPE '!'"},
  reports:{scope:'moderation',sql:`SELECT r.id,r.target_kind AS targetKind,r.target_id AS targetId,r.target_member_id AS target,
    r.category,r.created_at AS createdAt,coalesce(c.state,'new') AS state,coalesce(c.priority,'normal') AS priority,
    c.assignee_id AS assignee,coalesce(c.version,0) AS version FROM community_reports r LEFT JOIN staff_report_cases c ON c.report_id=r.id`,
    id:'r.id',at:'r.created_at',status:"coalesce(c.state,'new')",author:'r.target_member_id'},
  posts:{scope:'moderation',sql:`SELECT p.id,p.author_id AS authorId,substr(p.body,1,160) AS preview,p.state,p.version,p.created_at AS createdAt
    FROM posts p`,id:'p.id',at:'p.created_at',status:'p.state',search:"p.body LIKE ? ESCAPE '!'",author:'p.author_id'},
  comments:{scope:'moderation',sql:`SELECT c.id,c.post_id AS postId,c.author_id AS authorId,substr(c.body,1,160) AS preview,c.state,c.version,c.created_at AS createdAt
    FROM comments c`,id:'c.id',at:'c.created_at',status:'c.state',search:"c.body LIKE ? ESCAPE '!'",author:'c.author_id'},
  tickets:{scope:'support',sql:`SELECT t.id,t.category,t.title,t.state,t.submitted_at AS createdAt,t.version,t.assignee_id AS assignee
    FROM support_tickets t`,id:'t.id',at:'t.submitted_at',status:'t.state',author:'t.member_id'},
  deletion:{scope:'privacy',sql:`SELECT d.id,d.state,d.requested_at AS createdAt,d.updated_at AS updatedAt,
    p.stage,p.cursor FROM deletion_requests d LEFT JOIN deletion_progress p ON p.request_id=d.id`,id:'d.id',at:'d.requested_at',status:'d.state'},
  official:{scope:'official',sql:`SELECT id,kind,json_extract(body,'$.title') AS title,state,version,
    created_at AS createdAt,publish_at AS publishAt,authorization_until AS authorizedUntil
    FROM official_publications`,id:'id',at:'created_at',status:'state'},
  badges:{scope:'official',sql:`SELECT b.id,b.label,b.state,d.rule,d.threshold,d.version,d.publish_at AS createdAt,d.stopped
    FROM badge_catalog b JOIN badge_details d ON d.badge_id=b.id`,id:'b.id',at:'d.publish_at',status:'b.state'},
  cards:{scope:'official',sql:`SELECT t.id,t.kind,t.title,t.state,t.version,t.publish_at AS createdAt,t.stopped
    FROM card_templates t`,id:'t.id',at:'t.publish_at',status:'t.state'},
  stamps:{scope:'official',sql:`SELECT s.id,s.label,s.state,s.rights_state AS rights,s.version,0 AS createdAt
    FROM stamp_sets s`,id:'s.id',at:'0',status:'s.state'},
  jobs:{scope:'operations',sql:`SELECT id,kind,state,required,attempts,last_error AS error,run_at AS createdAt
    FROM scheduled_jobs`,id:'id',at:'run_at',status:'state'},
  push:{scope:'operations',sql:`SELECT cast(sequence AS TEXT) AS id,notification_id AS notice,state,attempts,
    retry_at AS retryAt,updated_at AS createdAt FROM (SELECT rowid AS sequence,notification_id,state,attempts,retry_at,updated_at
      FROM push_attempts ORDER BY rowid DESC LIMIT 200)`,id:'cast(sequence AS TEXT)',at:'updated_at',status:'state'},
  audit:{scope:'audit',sql:`SELECT id,actor_id AS actor,scope,action,target_id AS target,reason_code AS reason,
    prior_version AS before,next_version AS after,created_at AS createdAt,request_id AS requestId
    FROM staff_audit`,id:'id',at:'created_at',author:'actor_id'},
  role_requests:{scope:'approvals',sql:`SELECT id,target_id AS target,role,state,scopes,identity_label AS identityLabel,
    version,created_at AS createdAt,ends_at AS endsAt,requested_by AS requester,reviewed_by AS reviewer
    FROM staff_role_requests`,id:'id',at:'created_at',status:'state'},
  recovery:{scope:'recovery',sql:`SELECT id,kind,subject_id AS subject,state,version,created_at AS createdAt,
    requested_by AS requester,reviewed_by AS reviewer FROM staff_recovery_cases`,id:'id',at:'created_at',status:'state'},
  backups:{scope:'recovery',sql:`SELECT id,schema_version AS schemaVersion,sha256,verified_at AS verifiedAt,created_at AS createdAt
    FROM staff_backup_manifests`,id:'id',at:'created_at'},
  rights:{scope:'rights',sql:`SELECT id,target_kind AS targetKind,target_id AS targetId,rights_ref AS rightsRef,
    evidence_ref AS evidenceRef,state,starts_at AS createdAt,expires_at AS expiresAt FROM staff_rights_decisions`,
    id:'id',at:'starts_at',status:'state'},
  editorial:{scope:'rights',sql:`SELECT id,subject,kind,state,version,opened_by AS requester,reviewed_by AS reviewer,
    created_at AS createdAt,expires_at AS expiresAt FROM staff_editorial_reviews`,id:'id',at:'created_at',status:'state'},
  notices:{scope:'support',sql:`SELECT id,title,recipient,publish_at AS createdAt,withdrawn_at AS withdrawnAt,version,audience
    FROM (SELECT id,title,recipient_id AS recipient,publish_at,withdrawn_at,version,'member' AS audience FROM personal_notices
      UNION ALL SELECT id,title,NULL,publish_at,withdrawn_at,version,'all' FROM staff_service_notices)`,id:'id',at:'publish_at'},
};

export function checkScope(session:StaffSession,scope:Scope) {
  if(!session.scopes.includes(scope)) throw denied();
}

export async function listRecords(db:Database,key:CryptoKey,session:StaffSession,kind:string,now:number,params:URLSearchParams) {
  const lookup=catalogs[kind];
  if(!lookup||!Object.hasOwn(catalogs,kind)) throw missing();
  checkScope(session,lookup.scope);
  if([...params.keys()].some(item=>!['limit','cursor','q','state','author','from','to','action','target'].includes(item))) throw invalid();
  const filter:string[] = [];
  const binds:SqlValue[]=[];
  const state=params.get('state'),needle=params.get('q'),author=params.get('author');
  const from=params.get('from'),to=params.get('to');
  const action=params.get('action'),target=params.get('target');
  let base=lookup.sql;
  const sampledSource={members:['members','m'],posts:['posts','p'],comments:['comments','c']} as const;
  if(state!==null) {
    if(!lookup.status||!/^[a-z_]{1,30}$/.test(state)) throw invalid();
    filter.push(lookup.status+'=?');binds.push(state);
  }
  if(needle!==null) {
    if(!lookup.search) throw invalid();
    const term=text(needle,40).replace(/[!%_]/g,char=>'!'+char);
    if(kind==='members'&&/^SM-[0-9A-F]{14}$/i.test(term)) {
      filter.push('m.member_no=?');binds.push(term.toUpperCase());
    } else {
      const source=sampledSource[kind as keyof typeof sampledSource];
      if(source) {
        const [table,alias]=source;
        base=base.replace(`FROM ${table} ${alias}`,`FROM (SELECT * FROM ${table} ORDER BY rowid DESC LIMIT 5001) ${alias}`);
      }
      filter.push('('+lookup.search+')');
      binds.push(...Array<string>(lookup.search.match(/\?/g)?.length??0).fill('%'+term+'%'));
    }
  }
  if(author!==null) {
    if(!lookup.author) throw invalid();
    filter.push(lookup.author+'=?');binds.push(identifier(author));
  }
  if(action!==null||target!==null) {
    if(kind!=='audit') throw invalid();
    if(action!==null) {
      if(!/^[a-z_]{2,40}$/.test(action)) throw invalid();
      filter.push('action=?');binds.push(action);
    }
    if(target!==null) {
      if(!/^[a-zA-Z0-9_-]{1,64}$/.test(target)) throw invalid();
      filter.push('target_id=?');binds.push(target);
    }
  }
  for(const [date,operator] of [[from,'>='],[to,'<=']] as const) {
    if(date!==null) {
      if(!/^\d{1,13}$/.test(date)) throw invalid();
      filter.push(lookup.at+operator+'?');binds.push(Number(date));
    }
  }
  const limit=Math.min(pageSize(params.get('limit')),25);
  const raw=params.get('cursor');
  const cursorScope=JSON.stringify(['staff',session.id,kind,state,needle,author,from,to,action,target]);
  const cursor=raw?await openCursor(key,raw,cursorScope,now,value=>/^[a-z][a-z0-9_-]{0,39}$/.test(value)||isId(value)||
    kind==='push'&&/^\d{1,18}$/.test(value)):null;
  const future=['jobs','cards','badges','notices'].includes(kind);
  const cutoff=cursor?.cutoff??now;
  if(!future) {filter.push(lookup.at+'<=?');binds.push(cutoff);}
  const sort=future?`min(${lookup.at},?)`:lookup.at==='0'?'createdAt':lookup.at;
  if(cursor) {
    filter.push(`(${sort},${lookup.id})< (?,?)`);
    binds.push(...(future?[cutoff]:[]),cursor.created,cursor.id);
  }
  // Future work is ordered together at the initial cursor cutoff.
  const rows=(await query(db,`${base} ${filter.length?'WHERE '+filter.join(' AND '):''}
    ORDER BY ${sort} DESC,${lookup.id} DESC LIMIT ?`,...binds,...(future?[cutoff]:[]),limit+1)
    .all<{id:string;createdAt:number}>()).results;
  const items=rows.slice(0,limit),last=items.at(-1);
  const nextCursor=last&&rows.length>limit?await sealCursor(key,{
    cutoff,created:Math.min(cutoff,last.createdAt),id:last.id,expires:cursor?.expires??now+900_000,scope:cursorScope,
  }):null;
  return {items,nextCursor};
}

const validSession=`EXISTS(SELECT 1 FROM staff_sessions s JOIN members m ON m.id=s.member_id AND m.state='active'
  JOIN staff_credentials c ON c.id=s.credential_id AND c.member_id=s.member_id AND c.revoked_at IS NULL
  JOIN role_grants g ON g.id=s.grant_id AND g.member_id=s.member_id AND g.role='administrator'
  JOIN staff_scopes permission ON permission.grant_id=g.id AND permission.scope=?3
  WHERE s.id=?11 AND s.member_id=?2 AND s.revoked_at IS NULL AND s.idle_until>?9 AND s.expires_at>?9
    AND g.revoked_at IS NULL AND g.starts_at<=?9 AND (g.ends_at IS NULL OR g.ends_at>?9)
    AND s.firebase_auth_at>=m.revoked_before
    AND (SELECT count(*) FROM policy_acceptances p WHERE p.member_id=m.id AND p.version=?12)=?13)`;

export type Write={scope:Scope;action:string;target:string;reason:string;before?:number;after?:number;
  primary:Statement;also?:Statement[]};
export async function staffWrite(db:Database,session:StaffSession,write:Write,now:number,requestId:string,
  proof?:{token:string;purpose:string}) {
  checkScope(session,write.scope);
  const id=crypto.randomUUID(),hash=proof?await digest(proof.token):null;
  const proofCondition=proof?`AND EXISTS(SELECT 1 FROM staff_action_proofs p WHERE p.digest=?14 AND p.session_id=?11
    AND p.purpose_digest=?15 AND p.expires_at>?9 AND p.consumed_at IS NULL)`:'';
  try {
    await db.batch([
      query(db,`INSERT INTO staff_audit(id,actor_id,scope,action,target_id,reason_code,prior_version,next_version,created_at,request_id)
        VALUES (CASE WHEN ${validSession} ${proofCondition} THEN ?1 ELSE NULL END,?2,?3,?4,?5,?6,?7,?8,?9,?10)`,
      id,session.member,write.scope,write.action,write.target,write.reason,write.before??null,write.after??null,now,requestId,
      session.id,policyVersion,policyDocuments.length,...(proof?[hash,proof.purpose]:[])),
      ...(proof?[query(db,'UPDATE staff_action_proofs SET consumed_at=? WHERE digest=? AND session_id=?',now,hash,session.id)]:[]),
      write.primary,
      // An unsuccessful conditional edit aborts through the append-only trigger.
      query(db,'UPDATE staff_audit SET reason_code=reason_code WHERE id=? AND changes()<>1',id),
      ...(write.also??[]),
    ]);
  } catch(error) {
    if(error instanceof Error&&error.message.includes('NOT NULL constraint failed: staff_audit.id')) throw denied();
    if(error instanceof Error&&/staff_audit_append_only|UNIQUE constraint failed/.test(error.message)) throw conflict();
    throw error;
  }
}

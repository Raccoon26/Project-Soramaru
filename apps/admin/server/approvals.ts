import {base64url} from '../../../services/api/src/firebase.ts';
import {digest,query,type Database} from '../../../services/api/src/platform.ts';
import {audit,scopes,type StaffAuth,type StaffSession} from './auth.ts';
import {checkScope,choice,conflict,identifier,integer,invalid,missing,reasons,text,type Write} from './records.ts';

const roles=['artist','content_operator','administrator'] as const;
const official=['word','voice','radio','post','notice','gallery','download','badge','card'] as const;
const maxDuration=366*86_400_000;
type RequestRow={id:string;target_id:string;requested_by:string;reviewed_by:string|null;state:string;
  role:typeof roles[number];identity_label:string;version:number;scopes:string;ends_at:number};

function boundScopes(value:unknown,role:typeof roles[number]) {
  if(!Array.isArray(value)||value.length>scopes.length||new Set(value).size!==value.length) throw invalid();
  const choices=role==='administrator'?scopes:role==='content_operator'?official:[];
  if(role!=='artist'&&!value.length) throw invalid();
  return value.map(item=>choice(item,choices));
}

export async function roleAction(db:Database,session:StaffSession,action:string,body:Record<string,unknown>,now:number):Promise<Write|null> {
  const reason=choice(body['reason'],reasons);
  if(action==='role_request') {
    const target=identifier(body['target']),role=choice(body['role'],roles),requested=boundScopes(body['scopes'],role);
    const label=text(body['identityLabel'],60),end=integer(body['until'],now+60_000,now+maxDuration);
    if(target===session.member||!label.startsWith('合成')) throw invalid();
    const id=crypto.randomUUID();
    return {scope:'approvals',reason,action,target:id,primary:query(db,`INSERT INTO staff_role_requests
      (id,target_id,requested_by,role,identity_label,scopes,state,created_at,ends_at)
      SELECT ?1,?2,?3,?4,?5,?6,'pending',?7,?8 WHERE EXISTS(SELECT 1 FROM members WHERE id=?2 AND state='active')
        AND NOT EXISTS(SELECT 1 FROM staff_role_requests WHERE target_id=?2 AND state IN ('pending','approved','active') AND ends_at>?7)`,
    id,target,session.member,role,label,JSON.stringify(requested),now,end)};
  }
  if(action==='role_review') {
    const id=identifier(body['target']),v=integer(body['version'],1,999_999_998);
    const state=choice(body['state'],['approved','rejected']);
    return {scope:'approvals',reason,action,target:id,before:v,after:v+1,primary:query(db,`UPDATE staff_role_requests SET
      state=?1,reviewed_by=?2,version=version+1 WHERE id=?3 AND version=?4 AND state='pending' AND ends_at>?5
        AND requested_by<>?2 AND target_id<>?2`,state,session.member,id,v,now)};
  }
  if(action==='role_revoke') {
    checkScope(session,'approvals');
    const id=identifier(body['target']),v=integer(body['version'],1,999_999_998);
    const row=await query(db,'SELECT * FROM staff_role_requests WHERE id=?',id).first<RequestRow>();
    if(!row) throw missing();
    if(row.target_id===session.member) throw invalid();
    return {scope:'approvals',reason,action,target:id,before:v,after:v+1,primary:query(db,`UPDATE staff_role_requests
      SET state='revoked',version=version+1 WHERE id=? AND state IN ('active','approved') AND version=?`,id,v),
    also:[
      query(db,'UPDATE role_grants SET revoked_at=max(starts_at,?) WHERE id=? AND revoked_at IS NULL',now,id),
      query(db,'UPDATE content_operator_grants SET revoked_at=max(starts_at,?) WHERE id=? AND revoked_at IS NULL',now,id),
      query(db,'UPDATE staff_sessions SET revoked_at=? WHERE grant_id=? AND revoked_at IS NULL',now,id),
      query(db,'DELETE FROM staff_registration_slots WHERE grant_id=?',id),
      query(db,'UPDATE official_publications SET authorization_until=0 WHERE authorization_id=? AND authorization_until>0',id),
      ...(row.role==='administrator'?[]:[query(db,`UPDATE official_identities SET active=0 WHERE member_id=?1 AND active=1
        AND NOT EXISTS(SELECT 1 FROM role_grants WHERE member_id=?1 AND revoked_at IS NULL AND role='artist')
        AND NOT EXISTS(SELECT 1 FROM content_operator_grants WHERE member_id=?1 AND revoked_at IS NULL)`,row.target_id)]),
    ]};
  }
  return null;
}

const hasApprovalScope=(subject:string)=>`EXISTS(SELECT 1 FROM members m JOIN role_grants g ON g.member_id=m.id
  JOIN staff_scopes s ON s.grant_id=g.id AND s.scope='approvals'
  WHERE m.id=${subject} AND m.state='active' AND g.role='administrator' AND g.revoked_at IS NULL
  AND g.starts_at<=?3 AND (g.ends_at IS NULL OR g.ends_at>?3))`;

export async function acceptRole(db:Database,auth:StaffAuth,request:Request,body:Record<string,unknown>,now:number,requestId:string) {
  const actor=await auth.identity(request,false);
  const id=identifier(body['requestId']);
  const row=await query(db,`SELECT * FROM staff_role_requests WHERE id=? AND target_id=? AND state='approved' AND ends_at>?`,
  id,actor.member,now).first<RequestRow>();
  if(!row||!row.reviewed_by) throw missing();
  const principal=row.target_id,reviewer=row.reviewed_by,requester=row.requested_by;
  const scopeList=boundScopes(JSON.parse(row.scopes) as unknown,row.role);
  const result= row.role==='administrator'?base64url(crypto.getRandomValues(new Uint8Array(32))):null;
  const handoff=result?await digest(result):null;
  try {
    await db.batch([
      query(db,`UPDATE staff_role_requests SET state='active',version=version+1 WHERE id=?1 AND target_id=?2
        AND state='approved' AND ends_at>?3 AND version=?4 AND ${hasApprovalScope('requested_by')} AND ${hasApprovalScope('reviewed_by')}
        AND EXISTS(SELECT 1 FROM members m WHERE m.id=?2 AND m.state='active' AND m.revoked_before<=?5)
        AND NOT EXISTS(SELECT 1 FROM role_grants WHERE member_id=?2 AND revoked_at IS NULL)
        AND NOT EXISTS(SELECT 1 FROM content_operator_grants WHERE member_id=?2 AND revoked_at IS NULL)`,
      id,principal,now,row.version,actor.authAt),
      audit(db,principal,'approvals','role_accepted',id,'confirmed',now,requestId,row.version,row.version+1,true),
      row.role==='content_operator'?
        query(db,'INSERT INTO content_operator_grants VALUES (?,?,?,?,?,?,NULL)',id,principal,requester,reviewer,now,row.ends_at):
        query(db,'INSERT INTO role_grants VALUES (?,?,?,?,?,?,?,NULL)',id,principal,row.role,requester,reviewer,now,row.ends_at),
      ...(row.role==='administrator'?[
        ...scopeList.map(entry=>query(db,'INSERT INTO staff_scopes VALUES (?,?)',id,entry)),
        query(db,'INSERT INTO staff_registration_slots VALUES (?,?,?,?)',principal,id,handoff,now+30*60_000),
      ]:[
        query(db,'UPDATE official_identities SET active=0 WHERE member_id=? AND active=1',principal),
        query(db,'INSERT INTO official_identities VALUES (?,?,?,1)',crypto.randomUUID(),principal,row.identity_label),
        ...scopeList.map(entry=>query(db,`INSERT INTO ${entry==='badge'||entry==='card'?'reward_operator_scopes':'official_operator_scopes'} VALUES (?,?)`,id,entry)),
      ]),
    ]);
  } catch(error) {
    if(error instanceof Error&&/NOT NULL constraint failed: staff_audit.id|UNIQUE constraint failed/.test(error.message)) throw conflict();
    throw error;
  }
  return {role:row.role,...(result?{handoff:result}:{})};
}

export async function recoverCredential(db:Database,auth:StaffAuth,request:Request,body:Record<string,unknown>,now:number,requestId:string) {
  const actor=await auth.identity(request);
  const id=identifier(body['requestId']);
  const handoff=base64url(crypto.getRandomValues(new Uint8Array(32)));
  try {
    await db.batch([
      query(db,`UPDATE staff_recovery_cases SET version=version+1 WHERE id=?1 AND subject_id=?2 AND kind='credential_recovery'
        AND state='approved' AND requested_by<>?2 AND reviewed_by<>?2 AND reviewed_by<>requested_by AND created_at>?3-86400000
        AND EXISTS(SELECT 1 FROM role_grants g JOIN members m ON m.id=g.member_id AND m.state='active'
          WHERE g.id=?4 AND g.member_id=?2 AND g.role='administrator' AND g.revoked_at IS NULL
          AND g.starts_at<=?3 AND (g.ends_at IS NULL OR g.ends_at>?3) AND m.revoked_before<=?5)
        AND (SELECT count(DISTINCT g.member_id) FROM role_grants g JOIN staff_scopes s ON s.grant_id=g.id AND s.scope='recovery'
          JOIN members m ON m.id=g.member_id AND m.state='active' WHERE g.role='administrator' AND g.revoked_at IS NULL
          AND g.starts_at<=?3 AND (g.ends_at IS NULL OR g.ends_at>?3) AND g.member_id IN (requested_by,reviewed_by))=2
        AND NOT EXISTS(SELECT 1 FROM staff_audit WHERE action='credential_recovery_consumed' AND target_id=?1)`,
      id,actor.member,now,actor.grant,actor.authAt),
      audit(db,actor.member,'recovery','credential_recovery_consumed',id,'recovery',now,requestId,null,null,true),
      query(db,'UPDATE staff_sessions SET revoked_at=? WHERE member_id=? AND revoked_at IS NULL',now,actor.member),
      query(db,'UPDATE staff_credentials SET revoked_at=? WHERE member_id=? AND revoked_at IS NULL',now,actor.member),
      query(db,'DELETE FROM staff_challenges WHERE member_id=?',actor.member),
      query(db,`INSERT INTO staff_registration_slots VALUES (?,?,?,?) ON CONFLICT(member_id) DO UPDATE SET
        grant_id=excluded.grant_id,handoff_digest=excluded.handoff_digest,expires_at=excluded.expires_at`,
      actor.member,actor.grant,await digest(handoff),now+30*60_000),
    ]);
  } catch(error) {
    if(error instanceof Error&&error.message.includes('NOT NULL constraint failed: staff_audit.id')) throw missing();
    throw error;
  }
  return {handoff};
}

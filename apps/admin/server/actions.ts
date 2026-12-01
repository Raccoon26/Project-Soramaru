import {flags} from '../../../services/api/src/cost.ts';
import {eventStatements} from '../../../services/api/src/jobs.ts';
import {moderate} from '../../../services/api/src/community-input.ts';
import {rewardVisible} from '../../../services/api/src/reward-access.ts';
import {query,type Database} from '../../../services/api/src/platform.ts';
import type {StaffSession} from './auth.ts';
import {checkScope,choice,identifier,integer,invalid,missing,reasons,text,type Write} from './records.ts';

const day=86_400_000;
const handledReport=['new','reviewing','resolved','dismissed','needs_information','reopened'] as const;
const safeJobs=['deliver_outbox','push_fanout','publish_notice','reward_campaign','reward_calendar',
  'expire_uploads','reconcile_media','maintain_discovery'] as const;
const caps={total:8_000_000_000,owner:52_428_800,official:3_000_000_000};
const highRisk=new Set(['flag','limit','member_suspend','member_restore','content_delete','credential_revoke','notice_create',
  'notice_change','rights_record','rights_withdraw','stamp_edit','recovery_request','recovery_review','job_retry','deletion_retry','reward_pause',
  'editorial_request','editorial_review','editorial_withdraw']);
export const requiresProof=(action:string)=>highRisk.has(action)||action.startsWith('role_');

export async function actions(db:Database,staff:StaffSession,action:string,input:Record<string,unknown>,now:number):Promise<Write|null> {
  const reason=choice(input['reason'],reasons);
  const version=()=>integer(input['version'],0,999_999_998);
  const target=()=>identifier(input['target']);
  const fields=(id:string,scope:Write['scope'],v?:number)=>({
    target:id,scope,action,reason,...(v===undefined?{}:{before:v,after:v+1}),
  });
  switch(action) {
    case 'flag': {
      const id=choice(input['target'],flags),v=version(),enabled=input['enabled'];
      if(typeof enabled!=='boolean') throw invalid();
      return {...fields(id,'operations',v),primary:query(db,`UPDATE feature_flags SET enabled=?1,updated_at=?2,version=version+1
        WHERE name=?3 AND version=?4 AND enabled<>?1`,enabled?1:0,now,id,v)};
    }
    case 'reward_pause': {
      const id=target(),v=version(),kind=choice(input['kind'],['badge','card']),stopped=input['stopped'];
      if(typeof stopped!=='boolean') throw invalid();
      const table=kind==='badge'?'badge_details':'card_templates';
      const idColumn=kind==='badge'?'badge_id':'id';
      const published=kind==='badge'?`EXISTS(SELECT 1 FROM badge_catalog WHERE id=d.badge_id AND state='approved')`:`d.state='released'`;
      return {...fields(id,'official',v),primary:query(db,`UPDATE ${table} AS d SET stopped=?1,version=version+1
        WHERE d.${idColumn}=?2 AND d.version=?3 AND d.stopped<>?1
          AND (?1=1 OR (${published} AND ${rewardVisible('d',kind,'?4')}))`,stopped?1:0,id,v,now)};
    }
    case 'limit': {
      const name=choice(input['target'],['total','owner','official']),v=version(),limit=integer(input['bytes'],1,caps[name]);
      return {...fields(name,'operations',v),primary:query(db,`INSERT INTO staff_limits(name,byte_limit,updated_at)
        SELECT ?1,?2,?3 WHERE ?4=0 OR EXISTS(SELECT 1 FROM staff_limits WHERE name=?1)
        ON CONFLICT(name) DO UPDATE SET byte_limit=?2,updated_at=?3,version=staff_limits.version+1 WHERE staff_limits.version=?4`,name,limit,now,v)};
    }
    case 'session_revoke': {
      const member=target();
      const one=input['session']===null?null:identifier(input['session']);
      if(member===staff.member) throw invalid();
      return {...fields(member,'members'),primary:query(db,`UPDATE members SET revoked_before=CASE WHEN ?3 IS NULL THEN max(revoked_before,?1) ELSE revoked_before END,
        updated_at=?1,version=version+1 WHERE id=?2 AND state NOT IN ('deleting','deleted')
        AND EXISTS(SELECT 1 FROM member_sessions WHERE member_id=?2 AND (?3 IS NULL OR id=?3) AND revoked_at IS NULL)`,now,member,one),
      also:[query(db,`UPDATE member_sessions SET revoked_at=max(created_at,?1) WHERE member_id=?2 AND (?3 IS NULL OR id=?3)
        AND revoked_at IS NULL`,now,member,one)]};
    }
    case 'member_suspend':case 'member_restore': {
      const member=target(),v=version(),suspend=action==='member_suspend';
      if(member===staff.member) throw invalid();
      const ends=suspend&&input['until']!=null?integer(input['until'],now+60_000,now+90*day):null;
      const report=input['report']==null?null:identifier(input['report']);
      const sanction=crypto.randomUUID();
      const primary=query(db,`UPDATE members SET state=?3,revoked_before=max(revoked_before,?1),updated_at=?1,version=version+1
        WHERE id=?2 AND version=?4 AND state=?5
        AND NOT EXISTS(SELECT 1 FROM role_grants g WHERE g.member_id=?2 AND g.role='administrator'
          AND g.revoked_at IS NULL AND g.starts_at<=?1 AND (g.ends_at IS NULL OR g.ends_at>?1))
        AND (?6 IS NULL OR EXISTS(SELECT 1 FROM community_reports WHERE id=?6 AND target_member_id=?2))`,
      now,member,suspend?'suspended':'active',v,suspend?'active':'suspended',report);
      return {...fields(member,'moderation',v),primary,also:[
        query(db,'UPDATE member_sessions SET revoked_at=max(created_at,?1) WHERE member_id=?2 AND revoked_at IS NULL',now,member),
        query(db,'DELETE FROM push_installations WHERE member_id=?',member),
        ...(suspend?[query(db,`INSERT INTO staff_sanctions(id,member_id,actor_id,report_id,reason_code,starts_at,ends_at)
          VALUES (?,?,?,?,?,?,?)`,sanction,member,staff.member,report,reason,now,ends)]:
          [query(db,'UPDATE staff_sanctions SET lifted_at=? WHERE member_id=? AND lifted_at IS NULL',now,member)]),
      ]};
    }
    case 'content_visibility':case 'content_delete': {
      const id=target(),v=version(),kind=choice(input['kind'],['post','comment']);
      if(action==='content_delete') {
        const table=kind==='post'?'posts':'comments';
        return {...fields(id,'moderation'),primary:query(db,`INSERT INTO staff_recovery_cases
          (id,kind,subject_id,requested_by,state,reason_code,created_at) SELECT ?1,'content_deletion',?2,?3,'pending',?4,?5
          WHERE EXISTS(SELECT 1 FROM ${table} WHERE id=?2 AND version=?6 AND state='hidden')
            AND NOT EXISTS(SELECT 1 FROM staff_recovery_cases WHERE kind='content_deletion' AND subject_id=?2 AND state='pending')`,
        crypto.randomUUID(),id,staff.member,reason,now,v)};
      }
      const state=choice(input['state'],['hidden','approved']);
      const table=kind==='post'?'posts':'comments';
      return {...fields(id,'moderation',v),primary:query(db,`UPDATE ${table} SET state=?1,updated_at=max(updated_at,?2),version=version+1
        WHERE id=?3 AND version=?4 AND state=?5 AND (?1<>'approved' OR EXISTS(
          SELECT 1 FROM members WHERE id=${table}.author_id AND state='active'))`,state,now,id,v,state==='hidden'?'approved':'hidden')};
    }
    case 'report_update': {
      const id=target(),v=version(),state=choice(input['state'],handledReport);
      const priority=choice(input['priority'],['normal','urgent']);
      const assignee=input['assign']===true?staff.member:null;
      return {...fields(id,'moderation',v),primary:query(db,`INSERT INTO staff_report_cases(report_id,assignee_id,state,priority,updated_at)
        SELECT ?1,?2,?3,?4,?5 WHERE EXISTS(SELECT 1 FROM community_reports WHERE id=?1) AND
          (?6=0 OR EXISTS(SELECT 1 FROM staff_report_cases WHERE report_id=?1))
        ON CONFLICT(report_id) DO UPDATE SET assignee_id=?2,state=?3,priority=?4,updated_at=?5,version=version+1
          WHERE staff_report_cases.version=?6`,id,assignee,state,priority,now,v)};
    }
    case 'ticket_update':case 'ticket_note':case 'ticket_reply': {
      checkScope(staff,'support');
      const id=target(),v=version();
      const state=action==='ticket_update'?choice(input['state'],['received','closed']):null;
      const ticket=await query(db,'SELECT member_id AS member,title FROM support_tickets WHERE id=?',id).first<{member:string;title:string}>();
      if(!ticket) throw missing();
      const message=action==='ticket_update'?null:text(input['message'],2500,true);
      if(message) moderate(message);
      const notice=action==='ticket_reply'?crypto.randomUUID():null;
      return {...fields(id,'support',v),primary:query(db,`UPDATE support_tickets SET state=coalesce(?1,state),
        assignee_id=?2,version=version+1 WHERE id=?3 AND version=?4 AND
        (?5=0 OR (state='received' AND EXISTS(SELECT 1 FROM members m WHERE m.id=support_tickets.member_id
          AND m.state NOT IN ('deleting','deleted'))))`,state,staff.member,id,v,notice?1:0),
      also:[
        ...(notice?[query(db,`INSERT INTO personal_notices(id,recipient_id,issuer_id,title,body,publish_at)
          VALUES (?,?,?,'お問い合わせへの回答',?,?)`,notice,ticket.member,staff.member,message,now),
          ...eventStatements(db,'staff-notice:'+notice+':1','personal.notice',{recipientId:ticket.member,targetId:notice},now)]:[]),
        ...(message?[query(db,`INSERT INTO staff_support_actions VALUES (?,?,?,?,?,?)`,
          crypto.randomUUID(),id,staff.member,notice?null:message,notice,now)]:[]),
      ]};
    }
    case 'notice_create':case 'notice_change': {
      const audience=choice(input['audience'],['member','all']);
      const table=audience==='member'?'personal_notices':'staff_service_notices';
      if(action==='notice_change') {
        const id=target(),v=version();
        const withdraw=input['withdraw']===true;
        const title=withdraw?null:text(input['title'],120),message=withdraw?null:text(input['message'],2500,true);
        if(message) moderate(message);
        return {...fields(id,'support',v),primary:query(db,`UPDATE ${table} SET title=coalesce(?1,title),body=coalesce(?2,body),
          withdrawn_at=?3,version=version+1 WHERE id=?4 AND version=?5 AND withdrawn_at IS NULL`,title,message,withdraw?now:null,id,v)};
      }
      const recipient=audience==='member'?target():null;
      const id=crypto.randomUUID(),title=text(input['title'],120),message=text(input['message'],2500,true);
      moderate(title+' '+message);
      const publishAt=input['publishAt']==null?now:integer(input['publishAt'],now-60_000,now+90*day);
      return {...fields(id,'support'),primary:recipient?query(db,`INSERT INTO personal_notices(id,recipient_id,issuer_id,title,body,publish_at)
        SELECT ?1,?2,?3,?4,?5,?6 WHERE EXISTS(SELECT 1 FROM members WHERE id=?2 AND state='active')`,id,recipient,staff.member,title,message,publishAt):
        query(db,'INSERT INTO staff_service_notices(id,issuer_id,title,body,publish_at) VALUES (?,?,?,?,?)',id,staff.member,title,message,publishAt),
      also:eventStatements(db,'staff-notice:'+id+':1',recipient?'personal.notice':'service.notice',
        {recipientId:recipient,targetId:id},Math.max(now,publishAt))};
    }
    case 'job_retry': {
      const id=target();
      return {...fields(id,'operations'),primary:query(db,`UPDATE scheduled_jobs SET state='ready',attempts=0,run_at=?1,last_error=NULL
        WHERE id=?2 AND state='dead' AND kind IN (SELECT value FROM json_each(?3))`,now,id,JSON.stringify(safeJobs))};
    }
    case 'recovery_request': {
      const kind=choice(input['kind'],['restore','credential_recovery','privacy_review','content_deletion']);
      const subject=target(),id=crypto.randomUUID();
      if(kind==='credential_recovery'&&subject===staff.member) throw invalid();
      const table=kind==='restore'?'staff_backup_manifests':kind==='privacy_review'?'deletion_requests':
        kind==='content_deletion'?'posts':'members';
      return {...fields(id,'recovery'),primary:query(db,`INSERT INTO staff_recovery_cases
        (id,kind,subject_id,requested_by,state,reason_code,created_at) SELECT ?1,?2,?3,?4,'pending',?5,?6
        WHERE EXISTS(SELECT 1 FROM ${table} WHERE id=?3 ${kind==='content_deletion'?"AND state='hidden'":''}) AND NOT EXISTS(
          SELECT 1 FROM staff_recovery_cases WHERE kind=?2 AND subject_id=?3 AND state='pending')`,
      id,kind,subject,staff.member,reason,now)};
    }
    case 'recovery_review': {
      const id=target(),v=version(),state=choice(input['state'],['approved','rejected']);
      const primary=query(db,`UPDATE staff_recovery_cases SET state=?1,reviewed_by=?2,version=version+1
        WHERE id=?3 AND version=?4 AND requested_by<>?2 AND state='pending'
          AND (kind<>'credential_recovery' OR subject_id<>?2)
          AND (?1='rejected' OR kind<>'content_deletion' OR EXISTS(SELECT 1 FROM posts WHERE id=subject_id AND state='hidden')
            OR EXISTS(SELECT 1 FROM comments WHERE id=subject_id AND state='hidden'))`,state,staff.member,id,v);
      return {...fields(id,'recovery',v),primary,also:state==='rejected'?[]:[
        ...['posts','comments'].map(table=>query(db,`UPDATE ${table} SET state='deleted',updated_at=max(updated_at,?1),version=version+1
          WHERE state='hidden' AND id IN (SELECT subject_id FROM staff_recovery_cases WHERE id=?2 AND kind='content_deletion' AND state='approved')`,now,id)),
      ]};
    }
    case 'deletion_retry': {
      checkScope(staff,'privacy');
      const id=target();
      const row=await query(db,`SELECT member_id FROM deletion_requests WHERE id=? AND state<>'completed'`,id).first<{member_id:string}>();
      if(!row) throw missing();
      const reviewed=`EXISTS(SELECT 1 FROM deletion_progress p JOIN staff_recovery_cases c ON c.subject_id=p.request_id
        JOIN deletion_requests d ON d.id=p.request_id
        WHERE p.request_id=?3 AND d.member_id=?2 AND p.stage='review'
          AND c.kind='privacy_review' AND c.state='approved')`;
      return {...fields(id,'privacy'),primary:query(db,`UPDATE scheduled_jobs SET state='ready',attempts=0,run_at=?1,last_error=NULL
        WHERE id=(SELECT id FROM scheduled_jobs WHERE kind='member_deletion' AND (state='dead' OR state='done' AND ${reviewed})
          AND json_extract(payload,'$.memberId')=?2 ORDER BY run_at DESC,id LIMIT 1)
        AND NOT EXISTS(SELECT 1 FROM scheduled_jobs WHERE kind='member_deletion' AND state IN ('ready','leased')
          AND json_extract(payload,'$.memberId')=?2)`,now,row.member_id,id),
      also:[query(db,`UPDATE deletion_progress SET stage='media',cursor=0,updated_at=?1
        WHERE request_id=?3 AND ${reviewed}`,now,row.member_id,id)]};
    }
    case 'credential_revoke':return null;
  }
  return null;
}

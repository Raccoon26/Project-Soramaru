import {query,type Database} from './platform.ts';

export async function maintainStaff(db:Database,now:number) {
  const rows=(await query(db,`SELECT s.id,s.member_id FROM staff_sanctions s JOIN members m ON m.id=s.member_id
    WHERE s.lifted_at IS NULL AND s.ends_at<=? AND m.state='suspended' ORDER BY s.ends_at,s.id LIMIT 4`,now)
    .all<{id:string;member_id:string}>()).results;
  await db.batch([
    ...rows.flatMap(row=>[
      query(db,`UPDATE members SET state='active',updated_at=?1,version=version+1 WHERE id=?2 AND state='suspended'
        AND EXISTS(SELECT 1 FROM staff_sanctions WHERE id=?3 AND lifted_at IS NULL AND ends_at<=?1)`,now,row.member_id,row.id),
      query(db,`UPDATE staff_sanctions SET lifted_at=?1 WHERE id=?2 AND lifted_at IS NULL AND changes()=1`,now,row.id),
      query(db,`INSERT INTO staff_audit(id,actor_id,scope,action,target_id,reason_code,created_at,request_id)
        SELECT ?1,actor_id,'moderation','sanction_expired',member_id,'policy',?2,?3 FROM staff_sanctions
        WHERE id=?4 AND changes()=1`,crypto.randomUUID(),now,crypto.randomUUID(),row.id),
    ]),
    query(db,`DELETE FROM staff_challenges WHERE digest IN (SELECT digest FROM staff_challenges
      WHERE expires_at<=? ORDER BY expires_at LIMIT 20)`,now),
    query(db,`DELETE FROM staff_action_proofs WHERE digest IN (SELECT digest FROM staff_action_proofs
      WHERE expires_at<=? ORDER BY expires_at LIMIT 20)`,now),
    query(db,`DELETE FROM staff_sessions WHERE id IN (SELECT id FROM staff_sessions
      WHERE idle_until<=? ORDER BY idle_until,id LIMIT 10)`,now-86_400_000),
  ]);
}

// Existing locally approved fixtures keep their original policy. Once a staff rights
// decision exists, the most recent decision controls access within its scope.
export function staffRights(kind:string,id:string,at:string,mode?:'stream'|'download') {
  return `coalesce((SELECT CASE WHEN r.state='synthetic' AND r.starts_at<=${at} AND r.expires_at>${at}
      ${mode?`AND json_extract(r.scope,'$.${mode}')=1`:''} THEN 1 ELSE 0 END
    FROM staff_rights_decisions r WHERE r.target_kind='${kind}' AND r.target_id=${id}
    ORDER BY r.starts_at DESC,CASE WHEN r.state='withdrawn' THEN 0 ELSE 1 END,r.id DESC LIMIT 1),1)=1`;
}

export function staffPublicationDeadline(id:string) {
  return `coalesce((SELECT CASE WHEN r.state='synthetic' THEN r.expires_at-1 ELSE -1 END
    FROM staff_rights_decisions r WHERE r.target_kind='publication' AND r.target_id=${id}
    ORDER BY r.starts_at DESC,CASE WHEN r.state='withdrawn' THEN 0 ELSE 1 END,r.id DESC LIMIT 1),9007199254740991)`;
}

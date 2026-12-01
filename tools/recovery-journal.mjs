import { createHmac, timingSafeEqual } from 'node:crypto';
import { isId } from '../services/api/src/platform.ts';
import { recoveryStatements } from './local-backup.mjs';

const sha = /^[a-f0-9]{64}$/;
export const emptyHead = Object.freeze({ sequence:0, hash:'0'.repeat(64) });
const maxEntries = 100_000;
const hiddenContent = {
  post_hidden: 'posts',
  comment_hidden: 'comments',
  content_hidden: 'content_items',
};

function mac(key, value) {
  if (!(key instanceof Uint8Array) || key.byteLength!==32) throw new Error('Invalid recovery journal key');
  return createHmac('sha256',key).update(JSON.stringify(value)).digest('hex');
}

function validHash(actual, expected) {
  return typeof actual==='string' && sha.test(actual) && timingSafeEqual(
    globalThis.Buffer.from(actual,'hex'),globalThis.Buffer.from(expected,'hex'));
}

function headValid(head) {
  return Number.isSafeInteger(head?.sequence) && head.sequence>=0 && sha.test(head.hash);
}

function validateEntry(entry, after, through) {
  const {kind,id,subject,at}=entry;
  if (!Number.isSafeInteger(at) || at<after || at>through) throw new Error('Invalid journal event time');
  const kinds=['account','post','comment','content','session','staff_session','credential','role','operator_role','media','suspension','right'];
  const isRight=kind==='right';
  const validSubject=isRight && ['publication','badge','card','stamp','link'].includes(subject);
  if (!(kinds.includes(kind) || Object.hasOwn(hiddenContent,kind)) ||
    (isRight ? !validSubject : subject!==undefined)) throw new Error('Invalid journal event kind');
  const idValid=subject==='link'?/^https:\/\/[a-z0-9.-]+\.invalid\/[a-zA-Z0-9/_-]*$/.test(id):
    subject==='stamp'?/^[a-z][a-z0-9_-]{0,39}$/.test(id):isId(id);
  if (typeof id!=='string'||!idValid) throw new Error('Invalid journal subject');
  return subject===undefined?{kind,id,at}:{kind,id,at,subject};
}

// The returned head must be kept independently of the snapshot and journal file.
export function sealJournal(key, baseline, after, through, events) {
  if (!headValid(baseline) || !Number.isSafeInteger(after) || after<0 ||
    !Number.isSafeInteger(through) || through<after || !Array.isArray(events) || events.length>maxEntries) {
    throw new Error('Invalid recovery journal window');
  }
  let head=baseline, time=after;
  const seen=new Set();
  const entries=events.map(raw=>{
    const event=validateEntry(raw,time,through);
    const identity=JSON.stringify(event);
    if (seen.has(identity)) throw new Error('Duplicate recovery journal event');
    seen.add(identity);
    time=event.at;
    const sequence=head.sequence+1;
    if (!Number.isSafeInteger(sequence)) throw new Error('Recovery journal sequence exhausted');
    const hash=mac(key,['soramaru-journal-entry-v2',head.hash,sequence,event]);
    head={sequence,hash};
    return {sequence,event,hash};
  });
  const checkpoint=mac(key,['soramaru-journal-checkpoint-v2',baseline,after,through,head]);
  return {journal:{baseline,after,through,entries},head:{...head,through,checkpoint}};
}

export function authenticatedEvents(key, baseline, at, journal, trustedHead, {now=Date.now(),maxAge=300_000}={}) {
  if (!journal || !headValid(trustedHead) || journal.after!==at || !headValid(journal.baseline) ||
    journal.baseline.sequence!==baseline.sequence || journal.baseline.hash!==baseline.hash ||
    journal.through!==trustedHead.through || trustedHead.through<now-maxAge || trustedHead.through>now ||
    !Array.isArray(journal.entries) || journal.entries.length>maxEntries) throw new Error('Recovery journal is incomplete or stale');
  const {journal:verified,head}=sealJournal(key,baseline,at,journal.through,journal.entries.map(entry=>entry.event));
  if (trustedHead.sequence!==head.sequence || !validHash(trustedHead.hash,head.hash) ||
    !validHash(trustedHead.checkpoint,head.checkpoint) ||
    verified.entries.some((entry,i)=>entry.sequence!==journal.entries[i]?.sequence ||
      !validHash(journal.entries[i]?.hash,entry.hash))) throw new Error('Recovery journal does not match trusted head');
  return verified.entries.map(entry=>entry.event);
}

const changes={
  session:'UPDATE member_sessions SET revoked_at=max(created_at,?1) WHERE id=?2 AND revoked_at IS NULL',
  staff_session:'UPDATE staff_sessions SET revoked_at=max(created_at,?1) WHERE id=?2 AND revoked_at IS NULL',
  credential:'UPDATE staff_credentials SET revoked_at=?1 WHERE id=?2 AND revoked_at IS NULL',
  role:'UPDATE role_grants SET revoked_at=max(starts_at,?1) WHERE id=?2 AND revoked_at IS NULL',
  operator_role:'UPDATE content_operator_grants SET revoked_at=max(starts_at,?1) WHERE id=?2 AND revoked_at IS NULL',
  media:"UPDATE media_reservations SET state='deleting',updated_at=max(updated_at,?1) WHERE id=?2 AND state IN ('reserved','quarantined','approved','attached')",
  suspension:"UPDATE members SET state='suspended',revoked_before=max(revoked_before,?1),updated_at=max(updated_at,?1),version=version+1 WHERE id=?2 AND state NOT IN ('suspended','deleting','deleted')",
};

const eventSources=[
  ['account','deletion_requests','member_id','requested_at'],
  ['post','posts','id','updated_at',"state='deleted'"],
  ['comment','comments','id','updated_at',"state='deleted'"],
  ['content','content_items','id','updated_at',"state='deleted'"],
  ...Object.entries(hiddenContent).map(([kind,table])=>[kind,table,'id','updated_at',"state='hidden'"]),
  ['session','member_sessions','id','revoked_at'],
  ['staff_session','staff_sessions','id','revoked_at'],
  ['credential','staff_credentials','id','revoked_at'],
  ['role','role_grants','id','revoked_at'],
  ['operator_role','content_operator_grants','id','revoked_at'],
  ['media','media_reservations','id','updated_at',"state IN ('deleting','deleted','expired','cancelled')"],
  ['suspension','members','id','updated_at',"state='suspended'"],
];

// Local drill only. A live service needs its own independently retained event
// stream because rows may be scrubbed or changed before a fresh collection.
export function collectRecoveryEvents(db,after,through) {
  const selects=eventSources.map(([kind,table,id,time,where='1'])=>
    "SELECT '"+kind+"' AS kind,"+id+" AS id,"+time+" AS at,NULL AS subject FROM "+table+
    ' WHERE '+where+' AND '+time+' BETWEEN ?1 AND ?2');
  selects.push("SELECT 'right',target_id,starts_at,target_kind FROM staff_rights_decisions "+
    "WHERE state='withdrawn' AND target_kind<>'link' AND starts_at BETWEEN ?1 AND ?2",
  "SELECT 'right',url,revoked_at,'link' FROM official_link_approvals WHERE revoked_at BETWEEN ?1 AND ?2");
  const rows=db.prepare(selects.join(' UNION ')+' ORDER BY at,kind,id,subject LIMIT '+(maxEntries+1)).all({'1':after,'2':through});
  if (rows.length>maxEntries) throw new Error('Journal exceeds the local rehearsal window');
  return rows.map(({subject,...event})=>subject===null?event:{...event,subject});
}

export function applyRecovery(db, entries, through) {
  const adapter={prepare:sql=>({bind:(...args)=>({sql,args})})};
  for (const entry of entries) {
    const {kind,id,at}=entry;
    if (Object.hasOwn(hiddenContent,kind)) {
      db.prepare('UPDATE '+hiddenContent[kind]+
        " SET state='hidden',updated_at=max(updated_at,?),version=version+1 WHERE id=? AND state='approved'").run(at,id);
    } else if (Object.hasOwn(changes,kind)) {
      db.prepare(changes[kind]).run({'1':at,'2':id});
    } else {
      const record=kind==='account'?{...entry,memberId:id}:entry;
      for (const {sql,args} of recoveryStatements(adapter,record,through)) {
        const statement=db.prepare(sql);
        if (/\?\d/.test(sql)) statement.run(Object.fromEntries(args.map((value,i)=>[String(i+1),value])));
        else statement.run(...args);
      }
    }
  }
  for (const table of ['member_sessions','staff_sessions']) {
    db.prepare('UPDATE '+table+' SET revoked_at=max(created_at,?) WHERE revoked_at IS NULL').run(through);
  }
  for (const table of ['staff_registration_slots','staff_challenges','staff_action_proofs']) db.exec('DELETE FROM '+table);
}

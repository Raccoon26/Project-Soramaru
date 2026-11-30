import assert from 'node:assert/strict';
import {randomBytes,randomUUID as uuid} from 'node:crypto';
import {createStaffHandler} from '../apps/admin/server/worker.ts';
import {migrate,simulator} from './local-backend.mjs';
import {digest,query} from '../services/api/src/platform.ts';
import {policyDocuments,policyVersion} from '../services/api/src/membership-policy.ts';

const now=Date.UTC(2026,11,1,6),origin='http://localhost:8790';
const cookie=randomBytes(32).toString('base64url');
const key=await globalThis.crypto.subtle.importKey('raw',randomBytes(32),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
for(const size of [100,500,1000,5000]) {
  const runtime=simulator('test');
  try {
    const db=await runtime.getD1Database('DB');
    await migrate(db);
    const ids=Array.from({length:size},uuid);
    const totals={reads:0,writes:0,calls:0};
    function capture(result) {
      totals.reads+=result.meta.rows_read;totals.writes+=result.meta.rows_written;totals.calls++;
      return result;
    }
    function tracked(statement) {
      return {statement,bind:(...values)=>tracked(statement.bind(...values)),
        first:async()=>capture(await statement.all()).results[0]??null,
        all:async()=>capture(await statement.all()),run:async()=>capture(await statement.run())};
    }
    const env={APP_ENV:'test',DB:{prepare:sql=>tracked(db.prepare(sql)),
      batch:async statements=>(await db.batch(statements.map(entry=>entry.statement))).map(capture)},
    PRIVATE_MEDIA:await runtime.getR2Bucket('PRIVATE_MEDIA'),QUARANTINE:await runtime.getR2Bucket('QUARANTINE')};
    for(let start=0;start<ids.length;start+=250) {
      const chunk=JSON.stringify(ids.slice(start,start+250));
      await db.batch([
        query(db,`INSERT INTO member_numbers SELECT 'LOAD-STAFF-'||(cast(key AS INTEGER)+?2),?3 FROM json_each(?1)`,chunk,start,now),
        query(db,`INSERT INTO members(id,member_no,state,joined_at,updated_at)
          SELECT value,'LOAD-STAFF-'||(cast(key AS INTEGER)+?2),'active',?3,?3 FROM json_each(?1)`,chunk,start,now),
        query(db,`INSERT INTO member_profiles(member_id,nickname,updated_at)
          SELECT value,'合成負荷',?2 FROM json_each(?1)`,chunk,now),
      ]);
    }
    const [actor,submitter,reviewer]=ids,grant=uuid(),credential=uuid();
    await db.batch([
      query(db,`INSERT INTO role_grants VALUES (?,?,'administrator',?,?,?,?,NULL)`,grant,actor,submitter,reviewer,now,now+3600_000),
      ...['operations','members','audit'].map(scope=>query(db,'INSERT INTO staff_scopes VALUES (?,?)',grant,scope)),
      ...policyDocuments.map(doc=>query(db,'INSERT INTO policy_acceptances VALUES (?,?,?,?)',actor,doc.kind,policyVersion,now)),
      query(db,'INSERT INTO staff_credentials(id,member_id,credential_id,public_key,created_at) VALUES (?,?,?,?,?)',credential,actor,uuid(),'local-fixture',now),
      query(db,`INSERT INTO staff_sessions(id,token_digest,member_id,grant_id,credential_id,firebase_auth_at,created_at,idle_until,expires_at)
        VALUES (?,?,?,?,?,?,?,?,?)`,uuid(),await digest(cookie),actor,grant,credential,now,now,now+600_000,now+1800_000),
    ]);
    const handler=createStaffHandler({key,clock:()=>now,origin,rpId:'localhost',verify:async()=>null});
    for(const [operation,path] of [['dashboard','/operations/status'],['memberPage','/moderation/members?state=active'],
      ['memberSearch','/moderation/members?q=LOAD-STAFF-10'],['audit','/operations/audit']]) {
      Object.assign(totals,{reads:0,writes:0,calls:0});
      const request=new globalThis.Request(origin+'/v1/staff'+path,{headers:{cookie:'__Host-soramaru-staff='+cookie}});
      const response=await handler(request,env);
      assert.equal(response.status,200,operation);
      await response.json();
      globalThis.console.log(JSON.stringify({size,operation,...totals}));
    }
  } finally {await runtime.dispose();}
}

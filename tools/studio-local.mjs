import process from 'node:process';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {createAudio} from './audio-fixtures.mjs';
import {simulator} from './local-backend.mjs';
import {isId,query} from '../services/api/src/platform.ts';

// Called by the opt-in Flutter integration. No listener and no production bindings.
if(process.env.SORAMARU_LOCAL_STUDIO_FIXTURE!=='1'||!isId(process.argv[2]??'')) {
  throw new Error('Local synthetic studio member ID and explicit fixture mode required');
}
const owner=process.argv[2];
const runtime=simulator('local',{persist:true});
try {
  const db=await runtime.getD1Database('DB');
  const member=await query(db,`SELECT m.id FROM members m JOIN member_profiles p ON p.member_id=m.id
    WHERE m.id=? AND m.state='active' AND m.auth_uid IS NOT NULL AND p.nickname='合成収録試験'`,owner).first();
  if(!member) throw new Error('Synthetic publishing account is missing');
  const id=randomUUID(), now=Date.now(), reviewers=[randomUUID(),randomUUID()];
  await db.batch([
    ...reviewers.flatMap(id=>[
      query(db,'INSERT INTO member_numbers VALUES (?,?)','STU'+id.replaceAll('-','').slice(0,9),now),
      query(db,`INSERT INTO members(id,member_no,state,joined_at,updated_at) VALUES (?,?,'inactive',?,?)`,
        id,'STU'+id.replaceAll('-','').slice(0,9),now,now),
    ]),
    query(db,"INSERT INTO official_identities VALUES (?,?,'合成公式データ',1)",id,owner),
    query(db,"INSERT INTO role_grants VALUES (?,?,'artist',?,?,?,NULL,NULL)",randomUUID(),owner,...reviewers,now),
  ]);
  globalThis.console.log(JSON.stringify({identity:id,source:fileURLToPath(await createAudio(10,96,792))}));
} finally { await runtime.dispose(); }

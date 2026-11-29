import assert from 'node:assert/strict';
import {URLSearchParams} from 'node:url';
import {CommunityStore} from '../services/api/src/community-store.ts';
import {deliverRewardBatch} from '../services/api/src/reward-delivery.ts';
import {policyDocuments,policyVersion} from '../services/api/src/membership-policy.ts';
import {query} from '../services/api/src/platform.ts';
import {migrate,simulator} from './local-backend.mjs';

const now=Date.UTC(2026,10,30);
const uuid=()=>globalThis.crypto.randomUUID();
const fixture=n=>'fff00000-0000-4000-8000-'+String(n).padStart(12,'0');
const runtime=simulator();
try {
  const db=await runtime.getD1Database('DB');
  const bucket=await runtime.getR2Bucket('PRIVATE_MEDIA');
  await migrate(db);
  const series=`WITH RECURSIVE numbers(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM numbers WHERE n<5003)`;
  const member="printf('fff00000-0000-4000-8000-%012d',n)";
  const number="printf('BENEFIT%06d',n)";
  await db.batch([
    query(db,`${series} INSERT INTO member_numbers SELECT ${number},? FROM numbers`,now),
    query(db,`${series} INSERT INTO members(id,member_no,state,joined_at,updated_at)
      SELECT ${member},${number},'active',?,? FROM numbers`,now-1,now),
    query(db,`${series} INSERT INTO member_profiles(member_id,nickname,configured_at,updated_at)
      SELECT ${member},'合成会員',?,? FROM numbers`,now,now),
    ...policyDocuments.map(doc=>query(db,`${series} INSERT INTO policy_acceptances
      SELECT ${member},?,?,? FROM numbers`,doc.kind,policyVersion,now)),
  ]);
  const owner=fixture(5001),identity=uuid(),grant=uuid();
  await db.batch([
    query(db,"INSERT INTO official_identities VALUES (?,?,'合成発行',1)",identity,owner),
    query(db,"INSERT INTO role_grants VALUES (?,?,'artist',?,?,?,NULL,NULL)",grant,owner,fixture(5002),fixture(5003),now-1),
  ]);
  for(const size of [100,500,1000,5000]) {
    const badge=uuid(),card=uuid(), started=globalThis.performance.now();
    const objectCount=(await bucket.list()).objects.length;
    await db.batch([
      query(db,"INSERT INTO badge_catalog VALUES (?,'合成バッジ','approved')",badge),
      query(db,`INSERT INTO badge_details(badge_id,owner_id,identity_id,grant_id,description,icon,rule,threshold,
        version,recipients_public,publish_at) VALUES (?,?,?,?,'合成配布','star','special',0,1,1,?)`,badge,owner,identity,grant,now),
      query(db,`INSERT INTO card_templates(id,owner_id,identity_id,grant_id,kind,title,body,icon,state,version,personalize,publish_at)
        VALUES (?,?,?,?,'special','合成カード','配布テスト','sun','released',1,0,?)`,card,owner,identity,grant,now),
    ]);
    let reads=0,writes=0,replayWrites=0,sizeAfter=null;
    for(let n=1;n<=size;n+=50) {
      const batch=Array.from({length:Math.min(50,size-n+1)},(_,index)=>fixture(n+index));
      for(const [kind,template] of [['badge',badge],['card',card]]) {
        const result=await deliverRewardBatch(db,batch,template,kind,now);
        for(const item of result) {reads+=item.meta.rows_read;writes+=item.meta.rows_written;sizeAfter=item.meta.size_after??sizeAfter;}
        if(n===1) {
          const replay=await deliverRewardBatch(db,batch,template,kind,now);
          replayWrites+=replay.reduce((sum,item)=>sum+item.meta.rows_written,0);
        }
      }
    }
    const counts=await query(db,`SELECT
      (SELECT count(*) FROM badge_awards WHERE badge_id=?1) badges,
      (SELECT count(*) FROM card_deliveries WHERE template_id=?2) cards,
      (SELECT count(*) FROM outbox WHERE event_type='badge.awarded' AND json_extract(event_payload,'$.targetId')=?1)
        +(SELECT count(*) FROM card_deliveries d JOIN outbox o ON o.id=d.id WHERE d.template_id=?2) events`,badge,card).first();
    assert.deepEqual(counts,{badges:size,cards:size,events:2*size});
    assert.equal(replayWrites,0);
    const r2NewObjects=(await bucket.list()).objects.length-objectCount;
    assert.equal(r2NewObjects,0);
    globalThis.console.log(JSON.stringify({size,batch:50,...counts,reads,writes,replayWrites,sizeAfter,
      r2NewObjects,elapsedMs:Math.round(globalThis.performance.now()-started)}));
    if(size===100) {
      const authors=Array.from({length:20},(_,index)=>fixture(index+1));
      await db.batch(authors.flatMap(author=>[
        query(db,'INSERT INTO applied_badges VALUES (?,?)',author,badge),
        query(db,`INSERT INTO posts(id,author_id,body,state,created_at,updated_at,publish_at)
          VALUES (?,?,'掲示板の計測','approved',?,?,?)`,uuid(),author,now,now,now),
      ]));
      const metrics={base:{calls:0,reads:0,writes:0},badges:{calls:0,reads:0,writes:0}};
      const measured={prepare(sql){
        const counters=sql.includes('FROM applied_badges a')?metrics.badges:metrics.base;
        return {bind(...params){return {async all(){
          const result=await db.prepare(sql).bind(...params).all();
          counters.calls++;
          counters.reads+=result.meta.rows_read;
          counters.writes+=result.meta.rows_written;
          return result;
        }};}};
      }};
      const page=await new CommunityStore(measured,{member:{id:owner}},now).list(new URLSearchParams(),null);
      assert.equal(page.items.filter(item=>item.badge?.id===badge).length,20);
      assert.equal(metrics.badges.calls,1);
      assert.equal(metrics.badges.writes,0);
      globalThis.console.log(JSON.stringify({feedAuthors:20,...metrics}));
    }
    await query(db,"UPDATE card_templates SET state='withdrawn' WHERE id=?",card).run();
    assert.equal((await deliverRewardBatch(db,[owner],card,'card',now))[0].meta.changes,0);
  }
} finally {await runtime.dispose();}

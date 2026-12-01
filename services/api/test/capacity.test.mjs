import assert from 'node:assert/strict';
import {test} from 'node:test';
import {demoMember,migrate,migrations,seed,simulator} from '../../../tools/local-backend.mjs';
import {Budget,costConfiguration,utcWindows} from '../src/cost.ts';
import {ReadReservations} from '../src/membership-api.ts';
import {allowRate} from '../src/rate.ts';
import {reconcileProviderUsage} from '../src/provider-usage.ts';
import {pruneDiscoveryData} from '../src/discovery-retention.ts';
import {schemaVersion,query} from '../src/platform.ts';

const now=Date.UTC(2026,10,30,12);

test('concurrent leases share counter writes without adding capacity to multiple instances',async ()=>{
  const runtime=simulator('test');
  try {
    const db=await runtime.getD1Database('DB');
    await migrate(db);
    const reserve=async(key,at,limit)=>{
      const result=await allowRate(db,[{kind:'operation',key,limit}],at,4);
      if (!result.allowed) throw new Error('limited');
    };
    const before=await Promise.allSettled(Array.from({length:12},()=>reserve('baseline',now,12)));
    assert.equal(before.filter(result=>result.status==='fulfilled').length,3);
    const first=new ReadReservations(),second=new ReadReservations();
    let grants=0;
    const same=()=>first.claim('authorized-route',now,async()=>{await reserve('coalesced',now,12);grants++;});
    await Promise.all(Array.from({length:12},same));
    assert.equal(grants,3);
    await assert.rejects(second.claim('authorized-route',now,()=>reserve('coalesced',now,12)),/limited/);
    await assert.rejects(same(),/limited/);
    await second.claim('authorized-route',now+60_000,()=>reserve('coalesced',now+60_000,12));
    assert.equal((await db.prepare('SELECT count(*) AS counter FROM rate_limits WHERE count=12').first()).counter,1);
  } finally {await runtime.dispose();}
});

test('provider reconciliation distinguishes delayed, partial, throttled and account-wide pressure',async ()=>{
  const runtime=simulator('test');
  try {
    const db=await runtime.getD1Database('DB');
    await migrate(db);
    const budget=new Budget(db,costConfiguration({limits:{requests:1000}}));
    const account={requests:880,d1Reads:12,d1Writes:8,d1DatabaseBytes:101,d1AccountBytes:105,
      r2A:15,r2B:21,r2StoredBytes:2_000_000};
    const reading=(payload,status=200)=>()=>Promise.resolve({payload,status});
    const normal={...utcWindows(now),account,project:{requests:20},capturedAt:now-60_000};
    assert.equal((await reconcileProviderUsage(budget,reading(null,429),now)).status,'throttled');
    assert.equal((await reconcileProviderUsage(budget,reading(null,503),now)).status,'unavailable');
    assert.equal((await reconcileProviderUsage(budget,reading({...normal,project:{requests:1000}}),now)).status,'invalid');
    assert.equal((await reconcileProviderUsage(budget,reading({...normal,account:{r2A:1}}),now)).status,'incomplete');
    assert.equal((await reconcileProviderUsage(budget,reading({...normal,capturedAt:now-3_600_000}),now)).status,'delayed');
    assert.equal((await budget.admit('standard',{requests:18},now)).allowed,true);
    assert.equal((await reconcileProviderUsage(budget,reading(normal),now)).status,'current');
    assert.equal((await reconcileProviderUsage(budget,reading(normal),now)).status,'older');
    assert.equal((await budget.admit('optional-write',{requests:2},now)).allowed,false);
    assert.equal((await budget.admit('essential',{requests:2},now)).allowed,true);
  } finally {await runtime.dispose();}
});

test('v19 upgrades in place and privacy retention remains bounded by dependency state',async ()=>{
  const runtime=simulator('test');
  const id=()=>globalThis.crypto.randomUUID();
  try {
    const db=await runtime.getD1Database('DB');
    const migrationsList=await migrations();
    assert.equal(await migrate(db,migrationsList.slice(0,19)),19);
    await seed(db);
    const old=id(),recent=id(),active=id(),receipt=id();
    const ancient=now-95*86_400_000;
    const insert=(target,at)=>query(db,"INSERT INTO notifications(id,event_kind,target_kind,target_id,dedupe_key,created_at) VALUES (?,'service.notice','service',?,?,?)",
      target,target,target,at);
    await db.batch([
      insert(old,ancient),insert(recent,now),
      query(db,'INSERT INTO notification_entries(notification_id) VALUES (?), (?)',old,recent),
      query(db,"INSERT INTO deletion_requests VALUES (?,?,'requested',?,?)",receipt,demoMember,ancient,ancient),
      query(db,"INSERT INTO deletion_progress VALUES (?,'database',0,?,?,?)",receipt,'1'.repeat(64),now-1,ancient),
      query(db,"INSERT INTO scheduled_jobs(id,kind,dedupe_key,payload,state,run_at) VALUES (?,'deliver_outbox',?,'{}','ready',?)",active,active,ancient),
      query(db,"INSERT INTO outbox VALUES (?,?,'test','{}',?,?,NULL)",id(),active,active,ancient),
    ]);
    const legacy=(await query(db,'SELECT version,checksum FROM schema_migrations ORDER BY version').all()).results;
    assert.equal(await migrate(db),schemaVersion);
    assert.deepEqual((await query(db,'SELECT version,checksum FROM schema_migrations WHERE version<=19 ORDER BY version').all()).results,legacy);
    const plan=(await query(db,'EXPLAIN QUERY PLAN SELECT id FROM notifications WHERE created_at<? ORDER BY created_at,id LIMIT 80',now).all()).results;
    assert.ok(plan.some(row=>row.detail.includes('retention_notifications_created')));
    await pruneDiscoveryData(db,now);
    assert.deepEqual((await query(db,'SELECT id FROM notifications').all()).results,[{id:recent}]);
    assert.equal((await query(db,'SELECT receipt_digest,stage FROM deletion_progress').first()).receipt_digest,null);
    assert.equal((await query(db,'SELECT stage FROM deletion_progress').first()).stage,'database');
    assert.equal((await query(db,'SELECT state FROM scheduled_jobs WHERE id=?',active).first()).state,'ready');
    assert.equal((await query(db,'SELECT count(*) AS n FROM outbox').first()).n,1);
  } finally {await runtime.dispose();}
});

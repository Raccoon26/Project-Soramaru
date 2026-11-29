import {rewardVisible} from './reward-access.ts';
import {calendarParts,dateInYear,dayMillis,jstDate,jstMidnight} from './reward-calendar.ts';
import {deliverRewardBatch,reconcileRewards} from './reward-delivery.ts';
import {Budget} from './cost.ts';
import {enqueue,type Handlers} from './jobs.ts';
import {isId,query,type Database} from './platform.ts';

const batchSize=8;
const serviceGuard=()=>({sql:'1',values:[]});

export async function rewardTick(db:Database,now:number) {
  const at=jstMidnight(now);
  await db.batch([at-dayMillis,at].map(day=>enqueue(db,'reward_calendar','reward:calendar:'+jstDate(day),{at:day},now)));
}

export function rewardJobs(db:Database,clock=Date.now):Handlers {
  async function reserve(now:number,size:number,fast=false) {
    return (await new Budget(db).admit('bulk',{d1Reads:(fast?65:900)*size,d1Writes:(fast?8:125)*size,d1IndexWrites:(fast?9:95)*size},
      now,['scheduled_jobs_enabled'])).allowed;
  }
  async function defer(kind:'reward_member'|'reward_calendar'|'reward_campaign',id:string,payload:object,now:number) {
    const next=(Math.floor(now/dayMillis)+1)*dayMillis+60_000;
    await enqueue(db,kind,'reward:defer:'+id,payload,next).run();
  }
  return {
    reward_member:async (payload,jobId)=>{
      const id=(payload as {memberId?:unknown}).memberId;
      if(typeof id!=='string'||!isId(id)) throw new Error('Invalid reward member');
      const now=clock();
      if(!await reserve(now,1)) {await defer('reward_member',jobId,{memberId:id},now);return;}
      await reconcileRewards(db,id,now,serviceGuard);
    },
    reward_calendar:async (payload,jobId)=>{
      const data=payload as {at:number;after?:string};
      const now=clock();
      if(!Number.isSafeInteger(data.at)||data.at>now||data.at<now-31*dayMillis||
        data.after!==undefined&&!isId(data.after)) throw new Error('Invalid calendar reward window');
      const [year,month,day]=calendarParts(data.at);
      const leapFallback=month===2&&day===28&&dateInYear(year,2,29)===data.at;
      const date=jstDate(data.at).slice(5);
      if(!await reserve(now,batchSize)) {await defer('reward_calendar',jobId,data,now);return;}
      const members=await query(db,`WITH dates AS (
        SELECT p.member_id id FROM member_profiles p JOIN birthday_card_opt_ins o ON o.member_id=p.member_id
          WHERE p.birth_month=?1 AND p.birth_day=?2 AND p.member_id>?3
        UNION SELECT p.member_id FROM member_profiles p JOIN birthday_card_opt_ins o ON o.member_id=p.member_id
          WHERE ?4=1 AND p.birth_month=2 AND p.birth_day=29 AND p.member_id>?3
        UNION SELECT m.id FROM members m WHERE m.state='active' AND strftime('%m-%d',joined_at/1000+32400,'unixepoch')=?5 AND m.id>?3
        UNION SELECT m.id FROM members m WHERE ?4=1 AND m.state='active' AND strftime('%m-%d',joined_at/1000+32400,'unixepoch')='02-29' AND m.id>?3
        UNION SELECT m.id FROM badge_details d JOIN badge_catalog b ON b.id=d.badge_id JOIN members m ON m.state='active'
          AND m.joined_at>=?6-d.threshold*86400000 AND m.joined_at<?6+(1-d.threshold)*86400000
          WHERE d.rule='days' AND d.stopped=0 AND b.state='approved' AND ${rewardVisible('d','badge','?7')} AND m.id>?3
        ) SELECT id FROM dates ORDER BY id LIMIT ?8`,month,day,data.after??'',leapFallback?1:0,date,data.at,now,batchSize+1).all<{id:string}>();
      const batch=members.results.slice(0,batchSize);
      for(const member of batch) await reconcileRewards(db,member.id,now,serviceGuard,Math.min(now,data.at+dayMillis-1));
      if(members.results.length>batchSize) await enqueue(db,'reward_calendar','reward:next:'+jobId,
        {at:data.at,after:batch.at(-1)!.id},now).run();
    },
    reward_campaign:async (payload,jobId)=>{
      const input=payload as {id:string;category:string;joined?:number;after?:string};
      if(!isId(input.id)||input.category!=='badge'&&input.category!=='card'||
        input.after!==undefined&&(!isId(input.after)||!Number.isSafeInteger(input.joined))) throw new Error('Invalid reward campaign');
      const now=clock();
      const ready=input.category==='badge'?await query(db,`SELECT d.rule FROM badge_details d JOIN badge_catalog b ON b.id=d.badge_id
        WHERE b.id=?1 AND b.state='approved' AND d.stopped=0 AND ${rewardVisible('d','badge','?2')}`,input.id,now).first<{rule:string}>():
        await query(db,`SELECT t.kind AS rule FROM card_templates t WHERE t.id=?1 AND t.state='released' AND t.stopped=0
          AND ${rewardVisible('t','card','?2')}`,input.id,now).first<{rule:string}>();
      if(!ready) return;
      const simple=ready.rule==='welcome'||ready.rule==='special';
      const limit=simple?50:batchSize;
      if(!await reserve(now,limit,simple)) {await defer('reward_campaign',jobId,input,now);return;}
      const rows=await query(db,`SELECT id,joined_at FROM members WHERE state='active' AND (joined_at,id)>(?,?)
        ORDER BY joined_at,id LIMIT ?`,input.joined??0,input.after??'',limit+1).all<{id:string;joined_at:number}>();
      const batch=rows.results.slice(0,limit);
      if(simple&&batch.length) await deliverRewardBatch(db,batch.map(m=>m.id),input.id,input.category,now);
      if(!simple) for(const member of batch) await reconcileRewards(db,member.id,now,serviceGuard);
      if(rows.results.length>limit) await enqueue(db,'reward_campaign','reward:next:'+jobId,
        {id:input.id,category:input.category,joined:batch.at(-1)!.joined_at,after:batch.at(-1)!.id},now).run();
    },
  };
}

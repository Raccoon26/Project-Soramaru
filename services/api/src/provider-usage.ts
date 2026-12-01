import { Budget, costConfiguration, metricDefinitions, utcWindows, type Usage } from './cost.ts';

type Sample = {capturedAt:number;day:string;month:string;account:Usage;project?:Usage};
type Status = 'current'|'delayed'|'incomplete'|'throttled'|'unavailable'|'invalid'|'older';
type Source = () => Promise<{status:number;payload?:unknown}>;

function metrics(value:unknown):value is Usage {
  return value!==null&&typeof value==='object'&&!Array.isArray(value)&&
    Object.entries(value).every(([name,count])=>Object.hasOwn(metricDefinitions,name)&&
      typeof count==='number'&&Number.isSafeInteger(count)&&count>=0);
}

// Only the trusted adapter invokes this function. Nothing from a member request
// decides the originating account, measured time, or metrics.
export async function reconcileProviderUsage(budget:Budget,source:Source,now:number):Promise<{status:Status;sample?:Sample}> {
  const result=await source().catch(()=>null);
  if(result?.status===429) return {status:'throttled'};
  if(!result||result.status!==200) return {status:'unavailable'};
  const raw=result.payload;
  if(raw===null||typeof raw!=='object'||Array.isArray(raw)) return {status:'invalid'};
  const {capturedAt,day,month,account,project}=raw as Record<string,unknown>;
  if(typeof capturedAt!=='number'||!Number.isSafeInteger(capturedAt)||capturedAt<=0||capturedAt>now||
    !metrics(account)||(project!==undefined&&!metrics(project))) return {status:'invalid'};
  const windows=utcWindows(capturedAt),current=utcWindows(now);
  if(day!==windows.day||month!==windows.month) return {status:'incomplete'};
  if(['requests','d1Reads','d1Writes','d1DatabaseBytes','d1AccountBytes','r2A','r2B','r2StoredBytes']
    .some(name=>!Object.hasOwn(account,name))) return {status:'incomplete'};
  if(project&&Object.entries(project).some(([name,count])=>count>(account[name as keyof Usage]??0))) return {status:'invalid'};
  if(day!==current.day||month!==current.month||now-capturedAt>=costConfiguration().snapshotTtl) return {status:'delayed'};
  const update=await budget.compareSnapshot(account,capturedAt,now,project);
  return update.meta.changes===1?{status:'current',sample:{capturedAt,day,month,account,...(project?{project}:{})}}:{status:'older'};
}

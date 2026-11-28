import process from 'node:process';
import {pathToFileURL} from 'node:url';
import {discoveryDay,discoveryStorage} from './model-discovery.mjs';

export const scales=[100,500,1000,5000];
export const horizons=[1,6,12,24,36,60];
const legacyMonthlyGB=.0792;
const gb=(bytes)=>bytes/1e9;
const usage={
  ordinary:['일반','ordinary',.12,12,2,1,0,0],
  voice:['VOICE 공개','official',.38,6,2,2,0,0],
  radio:['라디오 30분','official',.36,25,3,2,0,0],
  special:['특별 라디오 60분','occasion',.52,46,5,3,0,0],
  repeat:['반복 청취','ordinary',.19,24,6,3,0,0],
  seek:['구간 이동 집중','ordinary',.16,14,14,3,0,0],
  reconnect:['재연결 집중','ordinary',.16,14,10,6,0,0],
  occasion:['공식 기념일','occasion',.61,20,5,3,0,0],
  abuse:['반복 요청 악용 추정','ordinary',.12,12,2,1,25000,480],
};

export function audioDay(mau,key) {
  const [label,baseKey,listenerShare,length,streams,validation,denied,lateVisible]=usage[key];
  const base=discoveryDay(mau,baseKey);
  const listeners=Math.ceil(mau*listenerShare);
  const minutes=listeners*length;
  const newStreams=listeners*streams+lateVisible;
  const validations=listeners*(Math.ceil(length/3)+validation);
  const catalog=listeners*2;
  const visits=listeners;
  const authChecks=newStreams+validations+catalog+visits;
  const publishedTracks=key==='special'?3:key==='radio'?2:1;
  const requests=authChecks+denied;
  // Overestimate briefly downloaded but unplayed bytes by 15%.
  const transferGB=gb(Math.ceil(minutes*60*12_190*1.15)+lateVisible*32_768);
  return {...base,label,listeners,minutes,transferGB,authChecks,
    requests:base.requests+requests,
    d1Read:base.d1Read+62*(newStreams+validations)+130*catalog+170*visits+20*denied,
    d1Write:base.d1Write+12*(Math.ceil(newStreams/4)+Math.ceil(validations/4)+Math.ceil(catalog/4))+14*visits,
    r2A:base.r2A+2*publishedTracks,r2B:base.r2B+newStreams,additionalR2B:newStreams,issuedDirect:0};
}

export function audioStorage(mau,month,scenario='basic',quality=96) {
  const baseline=discoveryStorage(mau,month);
  const totalMinutes=scenario==='basic'?30+30*(52/12)+10:90+60*(52/12)+30;
  const monthly=gb(totalMinutes*60*(quality===96?12190:16181));
  const audioGB=monthly*month;
  const increment=monthly-legacyMonthlyGB;
  const titleD1GB=.00025*month;
  const extraBackup=1.5*increment+2*titleD1GB;
  return {audioGB,monthly,d1GB:baseline.d1GB+titleD1GB,
    r2EndGB:baseline.r2End+increment*month+extraBackup,
    r2Average:baseline.r2Avg+increment*(month-.5)+extraBackup};
}

export function bill(mau,month,scenario='basic',quality=96) {
  const storage=audioStorage(mau,month,scenario,quality);
  const days=[['ordinary',25],['voice',2],['radio',2],['special',1]];
  const sum=(metric)=>days.reduce((total,[key,days])=>total+days*audioDay(mau,key)[metric],0);
  const r2A=sum('r2A'),r2B=sum('r2B');
  const extra=(value,unit,free)=>Math.max(0,Math.ceil(value/unit)-free);
  const usd=.015*extra(storage.r2Average,1,10)+4.50*extra(r2A,1e6,1)+.36*extra(r2B,1e6,10);
  return {...storage,r2A,r2B,jpy:Math.ceil(usd*160)};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  globalThis.console.log('| MAU | 시나리오 | 청취자 | 청취 분 | 전송 GB | Workers | D1 읽기 | D1 쓰기 | R2 A/B | 앱 인증 검사 | 직접 서명 |');
  globalThis.console.log('|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for(const mau of scales) for(const key of Object.keys(usage)) {
    const d=audioDay(mau,key);
    globalThis.console.log('| '+[mau,d.label,d.listeners,d.minutes,d.transferGB.toFixed(3),d.requests,
      d.d1Read,d.d1Write,d.r2A+'/'+d.r2B,d.authChecks,d.issuedDirect].join(' | ')+' |');
  }
  globalThis.console.log('\n| MAU | 월 | 기본 96/128 월말 GB | 증가 96/128 월말 GB | 기본/증가 96 평균 GB-month | D1 GB | 96 기본/증가 엔 |');
  globalThis.console.log('|---:|---:|---:|---:|---:|---:|---:|');
  for(const mau of scales) for(const month of horizons) {
    const basic=bill(mau,month),large=bill(mau,month,'higher');
    const b128=bill(mau,month,'basic',128),l128=bill(mau,month,'higher',128);
    globalThis.console.log('| '+[mau,month,basic.r2EndGB.toFixed(3)+'/'+b128.r2EndGB.toFixed(3),
      large.r2EndGB.toFixed(3)+'/'+l128.r2EndGB.toFixed(3),basic.r2Average.toFixed(3)+'/'+large.r2Average.toFixed(3),
      basic.d1GB.toFixed(3),basic.jpy+'/'+large.jpy].join(' | ')+' |');
  }
}

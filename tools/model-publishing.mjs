import {audioDay,audioStorage,horizons,scales} from './model-audio.mjs';

// Source: measured local synthetic 60-minute 96/128k encodings. No native microphone inference.
const bytesPerSecond={96:43_876_696/3600,128:58_246_978/3600};
const modes={
  basic:{label:'기본',minutes:30+30*52/12+10,photos:24,files:47,posts:38,day:'ordinary'},
  higher:{label:'증가',minutes:90+60*52/12+30,photos:48,files:53,posts:42,day:'official'},
  peak:{label:'집중',minutes:90+60*4+90,photos:120,files:59,posts:54,day:'occasion'},
};
const gb=bytes=>bytes/1e9;
const pair=320000;
const existingGalleryGB=0.00768;
const existingVoice={basic:30+30*52/12+10,higher:90+60*52/12+30};
function storage(members,month,scenario,quality) {
  const profile=modes[scenario], old=scenario==='basic'?'basic':'higher';
  const baseline=audioStorage(members,month,old,quality);
  const voice=gb(profile.minutes*60*bytesPerSecond[quality]);
  const previous=gb(existingVoice[old]*60*(quality===96?12190:16181));
  const photo=gb(profile.photos*pair);
  const delta=(voice-previous)+(photo-existingGalleryGB);
  const backup=2*baseline.d1GB+1.5*(voice+photo);
  const d1=baseline.d1GB+gb(profile.posts*1840*month);
  const end=baseline.r2EndGB+delta*(month+1.5);
  const average=baseline.r2Average+delta*(month+1);
  return {voice,photo,d1,backup,end,average,officialCutoff:Math.max(1,Math.floor((3-.08)/(voice+photo))+1)};
}
function daily(members,scenario) {
  const mode=modes[scenario], base=audioDay(members,mode.day==='ordinary'?'ordinary':mode.day==='official'?'radio':'occasion');
  const files=scenario==='peak'?mode.files+2*mode.photos:Math.ceil((mode.files+2*mode.photos)/30);
  const publications=scenario==='peak'?mode.posts:Math.ceil(mode.posts/30);
  const requests=3*files+2*publications;
  return {requests:base.requests+requests,r2A:base.r2A+2*files,r2B:base.r2B+2*files,
    reads:base.d1Read+requests*120,writes:base.d1Write+requests*18+publications*3};
}
globalThis.console.log('| MAU | 계획 | 월 | 설정 kbps | 공식 음성 GB | 공식 이미지 GB | D1 GB | 월말 GB | 평균 GB-month | 모델 백업 GB | 공식 상한 월 | R2 저장 예시 엔 |');
globalThis.console.log('|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
for(const members of scales) for(const scenario of Object.keys(modes)) for(const month of horizons) for(const quality of [96,128]) {
  const row=storage(members,month,scenario,quality);
  globalThis.console.log('| '+[members,modes[scenario].label,month,quality,(row.voice*month).toFixed(3),
    (row.photo*month).toFixed(3),row.d1.toFixed(3),row.end.toFixed(3),row.average.toFixed(3),row.backup.toFixed(3),
    row.officialCutoff,Math.ceil(Math.max(0,Math.ceil(row.average)-10)*.015*160)].join(' | ')+' |');
}
globalThis.console.log('\n| MAU | 계획 | Worker 일 | D1 읽기·쓰기 일 | R2 A/B 일 |');
globalThis.console.log('|---:|---|---:|---:|---:|');
for(const members of scales) for(const scenario of Object.keys(modes)) {
  const row=daily(members,scenario);
  globalThis.console.log('| '+[members,modes[scenario].label,row.requests,row.reads+'/'+row.writes,row.r2A+'/'+row.r2B].join(' | ')+' |');
}

import {audioDay,bill,horizons,scales} from './model-audio.mjs';

const scenarios=[
  ['일반','ordinary',.5,1,0],['VOICE 공개','voice',.9,1,0],['라디오 30분','radio',.95,1,0],
  ['라디오 60분','special',1,2,0],['다운로드 집중','ordinary',1,2,0],['반복 청취','repeat',.3,1,0],
  ['전체 플레이리스트','ordinary',.95,5,0],['재접속','reconnect',.70,2,1],
  ['권리 갱신','ordinary',.2,1,0],['반복 요청 악용','abuse',.85,1,2],
];
globalThis.console.log('| MAU | 부하 | 다운로드 비율 | Workers | D1 읽기 | D1 쓰기 | R2 A/B | 신규 바이트 GB | 기기 평균 MiB |');
globalThis.console.log('|---:|---|---:|---:|---:|---:|---:|---:|---:|');
for(const mau of scales) for(const [name,baseline,initial,tracks,retry] of scenarios) for(const adoption of [0,.25,.50,.75]) {
  const base=audioDay(mau,baseline);
  const offline=Math.floor(base.listeners*adoption);
  const downloads=Math.ceil(offline*initial*tracks);
  const renewals=Math.ceil(offline/(name==='권리 갱신'?1:3));
  const replaced=7*offline;
  const newRequests=downloads*(2+retry)+renewals;
  const outgoing=downloads*8_650_000*(1+.27*retry)/1e9;
  const reads=base.d1Read-replaced*60+110*newRequests;
  const writes=base.d1Write-Math.floor(replaced/4)*11+10*Math.ceil(newRequests/2);
  const requests=base.requests-replaced+newRequests;
  const b=base.r2B-2*offline+(1+retry)*downloads;
  const mean=adoption*tracks*8_650_000/(1<<20);
  globalThis.console.log(`| ${mau} | ${name} | ${adoption*100}% | ${requests} | ${reads} | ${writes} | ${base.r2A}/${b} | ${outgoing.toFixed(3)} | ${mean.toFixed(2)} |`);
}
globalThis.console.log('\n| MAU | 월 | R2 월말 GB | R2 평균 GB-month | D1 및 재생목록 GB | R2 초과 예시 엔 |');
globalThis.console.log('|---:|---:|---:|---:|---:|---:|');
for(const mau of scales) for(const month of horizons) {
  const s=bill(mau,month);
  const playlistBytes=mau*Math.min(month*1.8,40)*1600;
  globalThis.console.log(`| ${mau} | ${month} | ${s.r2EndGB.toFixed(3)} | ${s.r2Average.toFixed(3)} | ${(s.d1GB+playlistBytes/1e9).toFixed(3)} | ${s.jpy} |`);
}

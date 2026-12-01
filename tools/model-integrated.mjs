import { metricDefinitions } from '../services/api/src/cost.ts';
import { pathToFileURL } from 'node:url';
import process from 'node:process';

export const audiences=[100,500,1000,5000];
export const months=[1,6,12,24,36,60,120];
const currency=160;
const gb=1_000_000_000;
const allowance=metricDefinitions;
// Demand per DAU. Existing clients make one Worker call for each relayed object/Range.
// Workflows are modeled once; e.g. Range reads are excluded from browse requests.
const ordinary={feed:9,comments:3,search:2,photo:9,range:1.2,download:.18,mutation:.40,
  upload:.12,benefit:.34,notifications:2,support:.008,staff:.018,signup:.017};
const scenarios={
  ordinary:[.30,{}],
  voice:[.50,{range:8}],
  radio:[.55,{range:18,download:1.1}],
  gallery:[.62,{photo:35}],
  registration:[.48,{signup:.30}],
  anniversary:[.60,{benefit:2.8,notifications:6}],
  birthday:[.56,{benefit:1.5}],
  cardsBadges:[.62,{benefit:3,notifications:6}],
  notifications:[.65,{notifications:7}],
  uploads:[.48,{upload:1.8,mutation:1.5}],
  search:[.48,{search:11}],
  thread:[.60,{comments:11,mutation:2}],
  downloads:[.55,{download:8,range:12}],
  staff:[.32,{staff:1.5}],
  reports:[.44,{support:.8,staff:1.3}],
  deletions:[.42,{support:1.4,staff:.35}],
  retry:[.58,{range:16,download:3,upload:.42,notifications:4}],
  abuse:[.50,{search:12,signup:1.2,staff:.27}],
  compound:[.75,{photo:36,range:19,notifications:8,benefit:3,staff:.65,upload:.70,signup:.16}],
};

// Illustrative planning values. Measurements of D1 and admissions are reported
// separately from these estimates and updated under comparable traffic mixes.
const costs={
  feed:[1,100,2.6,0,0],comments:[1,138,2.6,0,0],search:[1,500,8,0,0],
  photo:[1,55,2.4,0,1],range:[1,68,2.4,0,1],download:[1,90,2.4,0,1],
  mutation:[1,100,24,0,0],upload:[3,190,42,2,2],benefit:[1,100,7,0,0],
  notifications:[1,92,4,0,0],support:[1,184,32,0,0],staff:[1,1000,12,0,2],
  signup:[2,85,65,0,0],
};
const named=['requests','d1Reads','d1Writes','r2A','r2B'];
const standard=new Set(['feed','comments','photo','range','notifications']);
const essential=new Set(['support','staff']);
const optional=new Set(['mutation','signup','benefit']);

export function day(mau,name) {
  const [share,extra]=scenarios[name];
  const dau=Math.ceil(mau*share),routes={...ordinary,...extra};
  const starting=[650,9100,1800,7,20];
  const demand=[...starting],admitted=[...starting];
  for (const [route,count] of Object.entries(routes)) {
    const units=Math.ceil(count*dau);
    costs[route].forEach((value,i)=>demand[i]+=Math.ceil(value*units));
  }
  const unauthenticated=name==='abuse'?dau*20:0;
  demand[0]+=unauthenticated;
  admitted[0]+=unauthenticated;
  for (const route of [...essential,...standard,...optional,...Object.keys(routes).filter(route=>
    !essential.has(route)&&!standard.has(route)&&!optional.has(route))]) {
    const ratio=essential.has(route)?.98:standard.has(route)?.95:optional.has(route)?.90:.80;
    const budget=Math.min(...[0,1,2].map(i=>Math.max(0,Math.floor((allowance[named[i]][1]*ratio-admitted[i]-1)/costs[route][i]))));
    const used=Math.min(budget,Math.ceil(routes[route]*dau));
    costs[route].forEach((value,i)=>admitted[i]+=Math.ceil(value*used));
  }
  const fields=values=>Object.fromEntries(named.map((key,index)=>[key,values[index]]));
  return {dau,concurrency:Math.ceil(dau*.18*8/60),demand:fields(demand),admitted:fields(admitted)};
}

export function storage(mau,month) {
  const monthly={
    postPhotos:mau*.94*260_000,
    thumbnails:mau*.94*35_000,
    profiles:mau*.05*85_000,
    officialGallery:40*420_000,
    word:30*20*12_190,
    voice:4*10*60*12_190,
    radio:2*30*60*16_181,
    benefit:420_000,
  };
  const community=monthly.postPhotos+monthly.thumbnails+monthly.profiles;
  const official=monthly.officialGallery+monthly.word+monthly.voice+monthly.radio+monthly.benefit;
  const total=community+official;
  const d1=35_000_000+(2_000_000+mau*19_000)*month;
  const indices=Math.round(d1*.37);
  const quarantine=12_000_000+mau*75_000;
  const active=300_000_000+total*month;
  const backups=d1*2+active;
  const firstPressure=Math.max(1,Math.floor(Math.min(4*gb/community,3*gb/official,7.7*gb/total,(500_000_000-35_000_000)/(2_000_000+mau*19_000))));
  return {active,gbMonth:(active-total/2+quarantine)/gb,d1,indices,community:community*month,
    official:official*month,quarantine,backups,firstPressure,byKind:monthly};
}

function r2Cost(usage,A,B) {
  return Math.max(0,Math.ceil(usage)-10)*.015+
    Math.max(0,Math.ceil(A/1_000_000)-1)*4.50+
    Math.max(0,Math.ceil(B/1_000_000)-10)*.36;
}

export function render() {
  const lines=[
    '| MAU | 상황 | DAU/동시 | 무제한 수요 요청 / D1 읽기 / 쓰기 | 제한 모델 요청 / 읽기 / 쓰기 | R2 A/B 월간 수요 |',
    '|---:|---|---:|---:|---:|---:|',
  ];
  for (const mau of audiences) for (const name of Object.keys(scenarios)) {
    const assumed=day(mau,name),routine=day(mau,'ordinary').demand;
    const simplify=usage=>[usage.requests,usage.d1Reads,usage.d1Writes].join(' / ');
    lines.push('| '+[mau,name,assumed.dau+'/'+assumed.concurrency,simplify(assumed.demand),simplify(assumed.admitted),
      (assumed.demand.r2A+29*routine.r2A)+'/'+(assumed.demand.r2B+29*routine.r2B)].join(' | ')+' |');
  }
  lines.push('', '| MAU | 개월 | 월말 미디어 GB | 청구 GB-month | D1/인덱스 MB | 전체 백업 추가 GB | R2 엔/월 |',
    '|---:|---:|---:|---:|---:|---:|---:|');
  for (const mau of audiences) for (const month of months) {
    const g=storage(mau,month),routine=day(mau,'ordinary').demand;
    const jpy=Math.ceil(r2Cost(g.gbMonth,30*routine.r2A,30*routine.r2B)*currency);
    lines.push('| '+[mau,month,(g.active/gb).toFixed(2),g.gbMonth.toFixed(2),
      (g.d1/1e6).toFixed(0)+'/'+(g.indices/1e6).toFixed(0),(g.backups/gb).toFixed(2),jpy].join(' | ')+' |');
  }
  return lines.join('\n');
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url) globalThis.console.log(render());

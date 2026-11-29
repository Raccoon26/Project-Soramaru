export const dayMillis=86_400_000;
const japanOffset=32_400_000;

export function jstDate(at:number) {
  return new Date(at+japanOffset).toISOString().slice(0,10);
}

export function jstMidnight(at:number) {
  return Math.floor((at+japanOffset)/dayMillis)*dayMillis-japanOffset;
}

export function elapsedDays(joined:number,now:number) {
  return Math.max(0,(jstMidnight(now)-jstMidnight(joined))/dayMillis);
}

export function calendarParts(at:number) {
  const date=new Date(at+japanOffset);
  return [date.getUTCFullYear(),date.getUTCMonth()+1,date.getUTCDate()] as const;
}

export function dateInYear(year:number,month:number,day:number) {
  const last=new Date(Date.UTC(year,month,0)).getUTCDate();
  return Date.UTC(year,month-1,Math.min(last,day))-japanOffset;
}

export function recentOccurrence(month:number,day:number,now:number) {
  let year=calendarParts(now)[0];
  if(dateInYear(year,month,day)>now) year--;
  return {year,at:dateInYear(year,month,day)};
}

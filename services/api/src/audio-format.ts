// Bounded structural gate for progressive AAC-LC. Offline decode is still required before publication.
interface Box {kind:string;start:number;end:number}
const maxBytes=26_214_400;
const maxMetadata=2_000_000;

function boxes(view:DataView,start:number,end:number):Box[] {
  const result:Box[]=[];
  for(let offset=start;offset<end;) {
    if(end-offset<8||result.length>=40) throw new Error('Invalid container boundary');
    const shortSize=view.getUint32(offset);
    const header=shortSize===1?16:8;
    if(end-offset<header) throw new Error('Invalid box header');
    const size=shortSize===1?Number(view.getBigUint64(offset+8)):shortSize;
    if(size<header||size>end-offset) throw new Error('Invalid box size');
    result.push({kind:String.fromCharCode(...new Uint8Array(view.buffer,offset+4,4)),start:offset+header,end:offset+size});
    offset+=size;
  }
  return result;
}

function one(list:Box[],kind:string) {
  const matches=list.filter(box=>box.kind===kind);
  if(matches.length!==1||!matches[0]) throw new Error('Missing or duplicate audio metadata');
  return matches[0];
}

function descriptor(view:DataView,start:number,end:number,expected:number) {
  if(start>=end||view.getUint8(start++)!==expected) throw new Error('Unexpected descriptor');
  let size=0;
  for(let i=0;i<4&&start<end;i++) {
    const digit=view.getUint8(start++);
    size=size*128+(digit&127);
    if((digit&128)===0) {
      if(start+size>end) break;
      return {start,end:start+size};
    }
  }
  throw new Error('Invalid descriptor length');
}

export function inspectAudio(bytes:ArrayBuffer) {
  if(bytes.byteLength<128||bytes.byteLength>maxBytes) return null;
  try {
    const view=new DataView(bytes);
    const file=boxes(view,0,view.byteLength);
    if(file[0]?.kind!=='ftyp'||!['mdat','moov'].includes(file.at(-1)?.kind??'')||
       file.some(box=>!['ftyp','moov','free','wide','mdat'].includes(box.kind))) return null;
    const ftyp=one(file,'ftyp'),moov=one(file,'moov'),mdat=one(file,'mdat');
    const brand=view.getUint32(ftyp.start);
    if(![0x4d344120,0x69736f6d,0x6d703431,0x6d703432].includes(brand)||moov.end-moov.start>maxMetadata||
      mdat.start>=mdat.end||file.some(box=>box.kind==='wide'&&box.end!==box.start)) return null;
    const trak=one(boxes(view,moov.start,moov.end),'trak');
    const mdia=one(boxes(view,trak.start,trak.end),'mdia');
    const media=boxes(view,mdia.start,mdia.end);
    const handler=one(media,'hdlr'),header=one(media,'mdhd');
    if(handler.end-handler.start<12||view.getUint32(handler.start+8)!==0x736f756e||
       header.end-header.start<24||view.getUint8(header.start)!==0) return null;
    const sampleRate=view.getUint32(header.start+12);
    const durationMs=Math.round(view.getUint32(header.start+16)*1000/sampleRate);
    if(![44100,48000].includes(sampleRate)||durationMs<1||durationMs>1_500_000) return null;
    const minf=one(media,'minf');
    const table=one(boxes(view,minf.start,minf.end),'stbl');
    const entries=boxes(view,table.start,table.end);
    const stsd=one(entries,'stsd');
    if(stsd.end-stsd.start<16||view.getUint32(stsd.start+4)!==1) return null;
    const codec=one(boxes(view,stsd.start+8,stsd.end),'mp4a');
    if(codec.end-codec.start<36||view.getUint16(codec.start+8)!==0||
       view.getUint32(codec.start+24)>>>16!==sampleRate) return null;
    const esds=one(boxes(view,codec.start+28,codec.end),'esds');
    const es=descriptor(view,esds.start+4,esds.end,3);
    if(es.end-es.start<4||view.getUint8(es.start+2)!==0) return null;
    const config=descriptor(view,es.start+3,es.end,4);
    if(config.end-config.start<16||view.getUint8(config.start)!==0x40||
       (view.getUint8(config.start+1)>>2)!==5) return null;
    const specific=descriptor(view,config.start+13,config.end,5);
    if(specific.end-specific.start<2) return null;
    const audio=view.getUint16(specific.start), channels=(audio>>3)&15;
    const frequency=(audio>>7)&15;
    if(audio>>11!==2||frequency!==(sampleRate===48000?3:4)||(channels!==1&&channels!==2)) return null;
    const sample=one(entries,'stsz'),chunks=one(entries.filter(box=>box.kind==='stco'||box.kind==='co64'),
      entries.some(box=>box.kind==='co64')?'co64':'stco');
    if(entries.some(box=>box.kind==='co64')&&entries.some(box=>box.kind==='stco')) return null;
    const step=chunks.kind==='co64'?8:4;
    if(sample.end-sample.start<12||chunks.end-chunks.start<12) return null;
    const constant=view.getUint32(sample.start+4),count=view.getUint32(sample.start+8);
    const chunkCount=view.getUint32(chunks.start+4);
    if(count===0||count>75000||chunkCount===0||chunkCount>4096||
      sample.start+12+(constant?0:count*4)!==sample.end||chunks.start+8+chunkCount*step!==chunks.end) return null;
    let used=constant*count;
    if(!constant) for(let i=0;i<count;i++) {
      const value=view.getUint32(sample.start+12+i*4);
      if(value===0||value>8192) return null;
      used+=value;
    }
    if(used!==mdat.end-mdat.start) return null;
    let previous=mdat.start-1;
    for(let i=0;i<chunkCount;i++) {
      const at=chunks.start+8+i*step;
      const offset=step===8?Number(view.getBigUint64(at)):view.getUint32(at);
      if(offset<=previous||offset>=mdat.end||i===0&&offset!==mdat.start) return null;
      previous=offset;
    }
    const measuredKbps=Math.round(used*8/durationMs);
    if(measuredKbps<20||measuredKbps>160) return null;
    return {codec:'aac-lc' as const,durationMs,sampleRate,channels,measuredKbps};
  } catch {
    return null;
  }
}

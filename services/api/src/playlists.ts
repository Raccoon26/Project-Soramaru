import {countGraphemes} from 'unicode-segmenter/grapheme';
import {actorGuard,CommunityStore} from './community-store.ts';
import {AudioCatalog} from './audio-catalog.ts';
import {admit,bearer,type MembershipDependencies} from './membership-api.ts';
import {MembershipStore} from './membership-store.ts';
import {HttpError,readJson} from './http.ts';
import {openCursor,pageSize,sealCursor} from './paging.ts';
import {isId,query,type Env} from './platform.ts';
import {memberVisible} from './visibility.ts';

export function playlistTarget(path:string) {
  const match=/^\/v1\/playlists(?:\/([^/]+)(\/tracks)?)?$/.exec(path);
  if(!match) return null;
  return {id:match[1],tracks:!!match[2],methods:match[2]?'POST, PATCH':match[1]?'GET, PATCH, DELETE':'GET, POST'};
}

function label(value:unknown,max:number) {
  if(typeof value!=='string'||value.length>max*20||/[\p{Cc}\u202A-\u202E\u2066-\u2069<>]/u.test(value))
    throw new HttpError(400,'invalid_request');
  const normalized=value.trim().normalize('NFC');
  if(countGraphemes(normalized)>max) throw new HttpError(400,'invalid_request');
  return normalized;
}

const fields='id,title,description,visibility,created_at AS createdAt,updated_at AS updatedAt,version';
interface Row {id:string;title:string;description:string;visibility:string;createdAt:number;updatedAt:number;version:number;owner_id:string}
type Target=NonNullable<ReturnType<typeof playlistTarget>>;

export async function handlePlaylists(request:Request,url:URL,target:Target,env:Env,deps:MembershipDependencies,
  now:number,network:string) {
  const token=await deps.verify(bearer(request),now);
  if(!token) throw new HttpError(401,'authentication_required');
  const actor=await new MembershipStore(env.DB,now,deps.key).context(token,request.headers.get('x-app-session')??'');
  if(actor.phase!=='active') throw new HttpError(403,'access_denied');
  const store=new CommunityStore(env.DB,actor,now),db=env.DB,owner=actor.member.id,id=target.id;
  const read=request.method==='GET';
  const category=read?'read':target.tracks?'tracks':'write';
  await admit(env,now,[
    {kind:'user',key:'playlist:'+category+':'+owner,limit:read?80:12},
    {kind:'session',key:'playlist:'+category+':'+actor.session.id,limit:read?60:10},
    {kind:'network',key:'playlist:'+category+':'+network,limit:read?240:60},
  ],1,read?'read':'write',{rowsPerRequest:read?620:1400,extraWrites:read?0:target.tracks?230:16});
  if(id!==undefined&&!isId(id)) throw new HttpError(404,'not_found');
  if(url.search&&(id!==undefined||!read)) throw new HttpError(400,'invalid_request');

  if(!id&&read) {
    const p=url.searchParams;
    if([...p.keys()].some(k=>!['limit','cursor'].includes(k)||p.getAll(k).length!==1)) throw new HttpError(400,'invalid_request');
    const limit=pageSize(p.get('limit')),scope='playlists:'+owner,raw=p.get('cursor');
    const cursor=raw===null?null:await openCursor(deps.key,raw,scope,now);
    const cutoff=cursor?.cutoff??now;
    const rows=(await query(db,`SELECT ${fields} FROM playlists WHERE owner_id=? AND created_at<=?
      ${cursor?'AND (created_at,id)<(?,?)':''} ORDER BY created_at DESC,id DESC LIMIT ?`,
      owner,cutoff,...(cursor?[cursor.created,cursor.id]:[]),limit+1).all<Row>()).results;
    const items=rows.slice(0,limit),last=items.at(-1);
    const nextCursor=last&&rows.length>limit?await sealCursor(deps.key,{scope,cutoff,id:last.id,created:last.createdAt,expires:cursor?.expires??now+900000}):null;
    return {data:{items,nextCursor},status:200};
  }
  const catalog=new AudioCatalog(db,owner,now);
  if(id&&read) {
    const row=await query(db,`SELECT ${fields},owner_id FROM playlists WHERE id=? AND
      (owner_id=? OR visibility='members' AND ${memberVisible('playlists.owner_id')})`,id,owner,owner,owner).first<Row>();
    if(!row) throw new HttpError(404,'not_found');
    const slots=(await query(db,'SELECT track_id FROM playlist_tracks WHERE playlist_id=? ORDER BY position',id).all<{track_id:string}>()).results;
    const tracks=await catalog.tracks(slots.map(entry=>entry.track_id),'stream');
    const byId=new Map(tracks.map(track=>[track.id,track]));
    return {data:{id,title:row.title,description:row.description,visibility:row.visibility,createdAt:row.createdAt,
      updatedAt:row.updatedAt,version:row.version,owned:row.owner_id===owner,
      tracks:slots.flatMap(slot=>{
        const track=byId.get(slot.track_id);
        return track?[{id:track.id,title:track.title,contentId:track.contentId,durationMs:track.durationMs,bytes:track.bytes,
          version:track.version,downloadAllowed:track.downloadAllowed}]:[];
      })},status:200};
  }

  const body=request.method==='DELETE'?{}:await readJson(request,8400);
  if(!id||!target.tracks&&request.method==='PATCH') {
    const title=label(body.title,40),description=label(body.description??'',200);
    const visibility=body.visibility??'private';
    if(!title||visibility!=='private'&&visibility!=='members'||Object.keys(body).some(k=>!['id','title','description','visibility'].includes(k)))
      throw new HttpError(400,'invalid_request');
    if(!id) {
      const created=body.id;
      if(typeof created!=='string'||!isId(created)) throw new HttpError(400,'invalid_request');
      const inserted=await query(db,`INSERT INTO playlists SELECT ?,?,?,?,?,?,?,1,? WHERE ${actorGuard} AND
        (SELECT count(*) FROM playlists WHERE owner_id=?)<40 ON CONFLICT(id) DO NOTHING RETURNING id,version`,
      created,owner,title,description,visibility,now,now,crypto.randomUUID(),...store.guard,owner).first();
      const saved=inserted??await query(db,`SELECT id,version FROM playlists WHERE id=? AND owner_id=? AND title=? AND description=?
        AND visibility=? AND ${actorGuard}`,created,owner,title,description,visibility,...store.guard).first();
      if(!saved) throw new HttpError(409,'conflict');
      return {data:saved,status:201};
    }
    const version=expectedVersion(request);
    const changed=await query(db,`UPDATE playlists SET title=?,description=?,visibility=?,updated_at=?,version=version+1
      WHERE id=? AND owner_id=? AND version=? AND ${actorGuard} RETURNING id,version`,
    title,description,visibility,now,id,owner,version,...store.guard).first();
    if(!changed) throw new HttpError(409,'conflict');
    return {data:changed,status:200};
  }
  const version=expectedVersion(request);
  if(request.method==='DELETE') {
    const changed=await query(db,`DELETE FROM playlists WHERE id=? AND owner_id=? AND version=? AND ${actorGuard} RETURNING id`,
      id,owner,version,...store.guard).first();
    if(!changed) throw new HttpError(409,'conflict');
    return {data:null,status:204};
  }

  if(Object.keys(body).some(k=>k!=='trackIds')||!Array.isArray(body.trackIds)||body.trackIds.length>100||
    !body.trackIds.every((track:unknown)=>typeof track==='string'&&isId(track))||
    new Set(body.trackIds).size!==body.trackIds.length) throw new HttpError(400,'invalid_request');
  const ids=body.trackIds as string[];
  const previous=(await query(db,`SELECT t.track_id FROM playlists p JOIN playlist_tracks t ON t.playlist_id=p.id
    WHERE p.id=? AND p.owner_id=? ORDER BY t.position`,id,owner).all<{track_id:string}>()).results.map(x=>x.track_id);
  const ordered=request.method==='POST'?[...new Set([...previous,...ids])]:ids;
  if(ordered.length>100) throw new HttpError(400,'invalid_request');
  const checked=request.method==='POST'?ids:ordered;
  if((await catalog.tracks(checked,'stream')).length!==checked.length) throw new HttpError(404,'not_found');
  const marker=crypto.randomUUID();
  const statements=await db.batch([
    query(db,`UPDATE playlists SET updated_at=?,version=version+1,mutation=?
      WHERE id=? AND owner_id=? AND version=? AND ${actorGuard}`,now,marker,id,owner,version,...store.guard),
    query(db,'DELETE FROM playlist_tracks WHERE playlist_id=? AND EXISTS (SELECT 1 FROM playlists WHERE id=? AND mutation=?)',id,id,marker),
    query(db,`INSERT INTO playlist_tracks SELECT ?,value,CAST(key AS INTEGER) FROM json_each(?)
      WHERE EXISTS(SELECT 1 FROM playlists WHERE id=? AND mutation=?)`,id,JSON.stringify(ordered),id,marker),
  ]);
  if(statements[0]?.meta.changes!==1) throw new HttpError(409,'conflict');
  return {data:{id,version:version+1},status:200};
}

function expectedVersion(request:Request) {
  const value=request.headers.get('if-match')?.match(/^"([1-9][0-9]{0,8})"$/)?.[1];
  if(!value) throw new HttpError(400,'invalid_request');
  return Number(value);
}

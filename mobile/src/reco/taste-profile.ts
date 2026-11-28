import type { Track } from '@/api/audius';
import type { MonthStat } from '@/store/taste';

const DAY=86400_000;
const artist=(track:Track)=>track.artistId||'n:'+track.artist.toLowerCase();
const recording=(track:Track)=>(track.source||'audius')+':'+track.id;
type ArtistInterest={key:string;id:string;name:string;source?:Track['source'];score:number};
type Library={liked:Track[];favArtists:{id:string;name:string;source?:Track['source']}[];playlists?:{tracks:Track[]}[]};
type Taste={months:Record<string,MonthStat>;hiddenTracks:Record<string,unknown>;hiddenArtists:Record<string,unknown>;reco?:{useSkips:boolean}};

/** Shared evidence for Home, personal mixes, artist discovery and continuation.
 * Weights below are Lull's own policy, not a reproduction of a private model. */
export function buildTasteProfile(taste:Taste,library:Library,now=Date.now()){
  const artists=new Map<string,ArtistInterest>(),listening=new Map<string,number>(),saved=new Map<string,Set<string>>(),playlist=new Map<string,Set<string>>();
  const tracks=new Map<string,{track:Track;score:number}>(),recentSkips=new Map<string,number>();
  const eligible=(track:Track)=>!taste.hiddenTracks[track.id]&&!taste.hiddenArtists[artist(track)];
  const register=(track:Track)=>{const key=artist(track);if(!artists.has(key))artists.set(key,{key,id:track.artistId,name:track.artist.split(',')[0],source:track.source,score:0});return key;};
  const anchor=(track:Track,score:number)=>{if(!eligible(track)||score<=0)return;const key=recording(track),old=tracks.get(key);if(!old||old.score<score)tracks.set(key,{track,score});};
  for(const [monthKey,month] of Object.entries(taste.months)){
    const date=Date.parse(monthKey+'-15T12:00:00Z'),age=Number.isFinite(date)?Math.max(0,now-date):0;
    if(age>180*DAY)continue;
    const decay=2**(-age/(60*DAY));
    for(const stat of Object.values(month.tracks)){
      const track=stat.track;if(!eligible(track))continue;
      const key=register(track),heard=Math.max(0,stat.secs||0),plays=Math.max(0,stat.plays||0);
      // A hundred repeats of one recording cannot erase all other interests.
      const recentAge=Math.max(0,now-(stat.last||0));
      const recent=.4*Math.min(2,Math.log2(1+heard/120))*2**(-recentAge/(7*DAY));
      const evidence=Math.min(4,Math.log2(1+heard/120)+.7*Math.log2(1+plays))*decay+recent;
      listening.set(key,(listening.get(key)||0)+evidence);
      if(heard>=30||plays>0)anchor(track,evidence);
      const times=taste.reco?.useSkips===false?[]:(stat.skipTimes||[]).filter(time=>time<=now&&time>now-7*DAY);
      if(times.length)recentSkips.set(recording(track),(recentSkips.get(recording(track))||0)+times.length);
    }
  }
  for(const track of library.liked){if(!eligible(track))continue;const key=register(track),set=saved.get(key)||new Set<string>();set.add(recording(track));saved.set(key,set);anchor(track,4);}
  for(const list of library.playlists||[])for(const track of list.tracks){if(!eligible(track))continue;const key=register(track),set=playlist.get(key)||new Set<string>();set.add(recording(track));playlist.set(key,set);anchor(track,2);}
  for(const a of library.favArtists){if(taste.hiddenArtists[a.id])continue;artists.set(a.id,{key:a.id,id:a.id,name:a.name,source:a.source,score:8});}
  for(const [key,a] of artists){a.score+=Math.min(12,listening.get(key)||0);if(saved.has(key))a.score+=3+Math.min(3,Math.log2(saved.get(key)!.size));if(playlist.has(key))a.score+=1.5+Math.min(2.5,Math.log2(playlist.get(key)!.size));}
  // Skips are a short-lived track signal. Explicit "hide" remains permanent.
  const cooling=new Set([...recentSkips].filter(([,count])=>count>=2).map(([key])=>key));
  for(const [key,track] of tracks)if(cooling.has(key))track.score*=.2;
  const ranked=[...artists.values()].filter(a=>a.score>=.5&&a.id).sort((a,b)=>b.score-a.score||a.key.localeCompare(b.key));
  const affinities=new Map(ranked.map(a=>[a.key,a.score/(a.score+4)]));
  const known=new Set(ranked.filter(a=>a.score>=2.5).map(a=>a.key));
  const anchors=[...tracks.values()].sort((a,b)=>b.score-a.score);
  return {artists:ranked,affinities,known,anchors,cooling};
}

/** Weighted rotation keeps multiple interests in the retrieval pool. */
export function tasteAnchors(profile:ReturnType<typeof buildTasteProfile>,random:()=>number){
  const ranked=profile.anchors.map(row=>({...row,rank:-Math.log(Math.max(.000001,random()))/Math.max(.1,row.score)})).sort((a,b)=>a.rank-b.rank);
  const used=new Set<string>();
  return ranked.filter(row=>{const key=artist(row.track);if(used.has(key))return false;used.add(key);return true;}).map(row=>row.track);
}

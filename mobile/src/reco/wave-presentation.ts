import { create } from 'zustand';
import { type Track } from '@/api/audius';
import { currentTrack, usePlayer } from '@/player/player';

const key=(track:Track)=>track.source+':'+track.id;
/** One visual deck for every entry point. Visiting another screen is not a
 * request to reshuffle recommendations or to reset the preview selection. */
export const useWavePresentation=create<{idleTracks:Track[];queueTracks:Track[];previewKey:string|null}>(()=>{
 const state=usePlayer.getState(),track=currentTrack(state);
 return {idleTracks:[],queueTracks:track?state.queue.slice(state.wave?.startIndex??0):[],previewKey:track?key(track):null};
});
export function offerWaveTracks(tracks:Track[]){
 const rows=[...new Map(tracks.filter(Boolean).map(track=>[key(track),track])).values()];
 const old=useWavePresentation.getState();
 if(!rows.length||old.idleTracks.length>1||old.idleTracks.length>=rows.length)return;
 useWavePresentation.setState({idleTracks:rows,previewKey:old.previewKey??key(rows[0])});
}
export function previewWaveTrack(track:Track){
 const next=key(track);if(useWavePresentation.getState().previewKey!==next)useWavePresentation.setState({previewKey:next});
}
usePlayer.subscribe((state,previous)=>{
 const track=currentTrack(state),old=currentTrack(previous);
 const contextChanged=state.session!==previous.session,trackChanged=(track?key(track):null)!==(old?key(old):null);
 if(contextChanged||trackChanged||state.queue!==previous.queue||state.wave!==previous.wave){
  // Slice once per queue publication, shared by every mounted/virtualized hero.
  // Screen focus cannot replace this list or move its preview cursor.
  useWavePresentation.setState({queueTracks:track?state.queue.slice(state.wave?.startIndex??0):[],...(contextChanged||trackChanged?{previewKey:track?key(track):null}:{})});
 }
});

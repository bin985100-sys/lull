import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

const KEY='lull.volume.v1';
const clamp=(value:number)=>Math.max(0,Math.min(1,value));
export const useVolume=create<{level:number;audible:number}>(()=>({level:1,audible:1}));
let revision=0,timer:ReturnType<typeof setTimeout>|undefined;
// Device-local: account sync must never change the volume on another device.
export const volumeReady=AsyncStorage.getItem(KEY).then(raw=>{
  if(revision||!raw)return;
  const value=JSON.parse(raw);
  if(typeof value.level==='number'&&Number.isFinite(value.level))useVolume.setState({level:clamp(value.level),audible:typeof value.audible==='number'&&value.audible>0?clamp(value.audible):1});
}).catch(()=>{});
export function setVolume(value:number){
  if(!Number.isFinite(value))return;
  const level=clamp(value);revision++;
  useVolume.setState(s=>({level,audible:level>0?level:s.audible}));
  if(timer)clearTimeout(timer);
  timer=setTimeout(()=>{void AsyncStorage.setItem(KEY,JSON.stringify(useVolume.getState())).catch(()=>{});},180);
}
export function toggleMute(){const {level,audible}=useVolume.getState();setVolume(level>0?0:audible);}

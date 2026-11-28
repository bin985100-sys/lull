import assert from 'node:assert/strict';import {build} from 'esbuild';
globalThis.__rowFocus=true;globalThis.__rowCalls=[];
const stubs={
 react:`export const memo=f=>f,useCallback=f=>f,useEffect=()=>{},useRef=v=>({current:v});`,
 'react/jsx-runtime':`export const jsx=(type,props)=>({type,props}),jsxs=jsx;`,
 'react-native':`export const Platform={OS:'android'},Pressable='NativePress',View='View';`,
 'expo-router':`export const router={push(){}};export const useNavigation=()=>({isFocused:()=>globalThis.__rowFocus});`,
 'react-native-reanimated':`export default {View:'Animated'};export const useAnimatedStyle=f=>f(),useReducedMotion=()=>true,useSharedValue=v=>({get:()=>v,set(){}}),withSequence=()=>0,withTiming=()=>0;`,
 '@/player/player':`const state={queue:[{id:'current'}],index:0,playing:true};export const currentTrack=(s=state)=>s.queue[s.index];export const usePlayer=f=>f(state);usePlayer.getState=()=>state;export const player={play:(list,id)=>globalThis.__rowCalls.push('play:'+id),addToQueue:t=>globalThis.__rowCalls.push('queue:'+t.id)};`,
 '@/store/library':`export const useLibrary=f=>f({liked:[]});`,
 '@/store/taste':`export const useTaste={},artistKey=()=>'';`,
 '@/theme/state':`export const useTheme=()=>({colors:{}});`,
 '@/theme/tokens':`export const F={};`,
 '@/api/lull':`export const warm=()=>{},warmSoon=()=>{};`,
 '@/player/downloads':`export const downloaded=()=>false,removeDownload=()=>{};`,
 '@/ui/overlay':`export const closeSheet=()=>{},openSheet=()=>{},openPopover=()=>globalThis.__rowCalls.push('menu'),toast=()=>{};`,
 '@/ui/kit':`export const Cover='Cover',T='Text',haptic=()=>{};`,
 '@/ui/Icon':`export const Icon='Icon';`,
 '@/ui/PlayPause':`export const PlayPause='Play';`,
 '@/ui/HeartButton':`export const HeartButton='Heart';`,
 '@/ui/SwipeToQueue':`export const SwipeToQueue='Swipe';`,
 './MusicActions':`export const saveTracks=()=>{};`,
 './Wave':`export const openWave=()=>{};`,
};
const bundle=await build({entryPoints:['src/components/TrackRow.tsx'],bundle:true,platform:'node',format:'esm',write:false,logLevel:'silent',jsx:'automatic',plugins:[{name:'row-events',setup(b){b.onResolve({filter:/.*/},a=>a.path in stubs?{path:a.path,namespace:'stub'}:undefined);b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path]}));}}]});
const {TrackRow}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const track={id:'selected',title:'Song',artist:'Artist',source:'yt'},tree=TrackRow({track,list:[track],sub:true});
const children=tree.props.children.props.children,body=children[0].props,right=children[1].props;
body.onPress();assert.deepEqual(__rowCalls,['play:selected']);
globalThis.__rowFocus=false;body.onPress();right.onPress();body.onLongPress({nativeEvent:{pageX:100,pageY:100}});body.onAccessibilityAction({nativeEvent:{actionName:'activate'}});tree.props.onQueue();assert.deepEqual(__rowCalls,['play:selected'],'A stale row callback from the outgoing screen changed playback or queue');
globalThis.__rowFocus=true;body.onPress();tree.props.onQueue();assert.deepEqual(__rowCalls,['play:selected','play:selected','queue:selected'],'Refocusing must preserve normal song and queue actions');
console.log('Track rows: focused tap, stale body/control/menu/accessibility/swipe callbacks and refocus passed');

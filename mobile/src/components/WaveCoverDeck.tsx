import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { GestureDetector, useLongPressGesture, usePanGesture, useSimultaneousGestures, useTapGesture } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, Easing, useAnimatedReaction, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import type { Track } from '@/api/audius';
import { F } from '@/theme/tokens';
import { Cover, haptic, T } from '@/ui/kit';
import { deckPose, nearestSlot, visibleSlots, wrapIndex } from '@/ui/deck-math';

type PickKind='pick'|'tap';
type Props={tracks:Track[];activeIndex:number;compact?:boolean;enabled?:boolean;resetting?:boolean;contextKey?:string;onSelect:(track:Track,kind:PickKind,deck:Track[])=>boolean|void;onPreview:(track:Track)=>void;onCancel?:()=>void;onActions?:(track:Track)=>void};
const spring={duration:520,dampingRatio:1.08,overshootClamping:true};
const releaseDuration=860;
const trackKey=(track?:Track)=>track?track.source+':'+track.id:'';
export function WaveCoverDeck({tracks,activeIndex,compact=false,enabled=true,resetting=false,contextKey='',onSelect,onPreview,onCancel,onActions}:Props){
 const interactive=enabled&&!resetting;
 const epoch=useMemo(()=>({contextKey,interactive}),[contextKey,interactive]);
 const reduced=useReducedMotion(),[width,setWidth]=useState(400),[cursor,setCursor]=useState({value:activeIndex,data:tracks,active:trackKey(tracks[activeIndex])}),[expanded,setExpanded]=useState(false),[keyboardFocus,setKeyboardFocus]=useState(false),[frozen,setFrozen]=useState<Track[]|null>(null);
 const data=frozen??tracks,activeKey=trackKey(data[activeIndex]),slot=cursor.data===data&&(frozen||cursor.active===activeKey)?cursor.value:nearestSlot(activeIndex,cursor.value,data.length),size=Math.min(compact?230:320,Math.max(160,width*.73)),height=size+(compact?48:62);
 const position=useSharedValue(activeIndex),circle=useSharedValue(0),origin=useSharedValue(activeIndex),total=useSharedValue(data.length),moving=useSharedValue(false),overview=useSharedValue(false),done=useSharedValue(false),touching=useSharedValue(false),beganInside=useSharedValue(false);
 const generation=useSharedValue(0),gestureGeneration=useSharedValue(-1),lastEpoch=useRef(epoch);
 const reset=useSharedValue(resetting?1:0),lastContext=useRef(contextKey);
 const caption=useAnimatedStyle(()=>({opacity:1-reset.get()}));
 useEffect(()=>{reset.set(reduced?(resetting?1:0):withTiming(resetting?1:0,{duration:resetting?640:860,easing:Easing.bezier(.22,.8,.2,1)}));},[resetting,reduced,reset]);
 const input=useRef({data,activeKey,onSelect,onPreview,onCancel,onActions,enabled:interactive,contextKey,epoch}),held=useRef<{data:Track[];contextKey:string}|null>(null),mounted=useRef(true),release=useRef<ReturnType<typeof setTimeout>|null>(null),signature=useRef(''),syncedActive=useRef('');
 useLayoutEffect(()=>{input.current={data,activeKey,onSelect,onPreview,onCancel,onActions,enabled:interactive,contextKey,epoch};total.set(data.length);
  if(lastEpoch.current!==epoch){lastEpoch.current=epoch;generation.set(generation.get()+1);gestureGeneration.set(-1);if(release.current)clearTimeout(release.current);release.current=null;}
  if(!interactive||lastContext.current!==contextKey){lastContext.current=contextKey;held.current=null;done.set(true);touching.set(false);overview.set(false);circle.set(0);setFrozen(null);setExpanded(false);cancelAnimation(position);position.set(activeIndex);}
 },[data,activeKey,onSelect,onPreview,onCancel,onActions,interactive,contextKey,epoch,total,touching,overview,circle,done,position,activeIndex,generation,gestureGeneration]);
 useLayoutEffect(()=>{
  if(frozen||touching.get())return;
  const key=tracks.map(t=>t.source+':'+t.id).join('|'),active=tracks[activeIndex],activeKey=active?active.source+':'+active.id:'';
  const changed=signature.current!==key,indexChanged=syncedActive.current!==activeKey;
  // Releasing a gesture is not an acknowledgement from the audio player.
  // Do not pull the preview back while recommendations/stream are still loading.
  if(!changed&&!indexChanged)return;
  const first=!signature.current,replaced=changed&&!!syncedActive.current&&!tracks.some(t=>trackKey(t)===syncedActive.current);
  signature.current=key;syncedActive.current=activeKey;
  const target=nearestSlot(activeIndex,position.get(),tracks.length);position.set(!enabled||first||replaced||reduced?target:withSpring(target,spring));
 },[activeIndex,tracks,frozen,position,reduced,touching,enabled]);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;held.current=null;if(release.current)clearTimeout(release.current);};},[]);
 // These JS functions deliberately belong to one focus/context lifetime.
 // Reading only input.current here let an OLD queued begin/release adopt a NEW
 // album after blur -> context change -> refocus, skipping several recordings.
 const freeze=useCallback(()=>{if(!mounted.current||!input.current.enabled||input.current.epoch!==epoch)return;setKeyboardFocus(false);if(release.current)clearTimeout(release.current);held.current={data,contextKey};setFrozen(data);},[epoch,data,contextKey]);
 const reveal=useCallback(()=>{if(!mounted.current||!input.current.enabled||input.current.epoch!==epoch)return;setExpanded(true);haptic();},[epoch]);
 const finish=useCallback((value:number,choose:boolean,kind:PickKind|'menu'='pick',gesture=true)=>{const state=input.current,snapshot=gesture?held.current:{data:state.data,contextKey:state.contextKey};
  if(!mounted.current||!state.enabled||state.epoch!==epoch||!snapshot||snapshot.contextKey!==state.contextKey)return;
  const track=snapshot.data[wrapIndex(value,snapshot.data.length)];
  if(kind==='menu'&&track&&state.onActions){state.onActions(track);}else if(choose&&track){haptic();if(state.onSelect(track,kind==='menu'?'pick':kind,snapshot.data)!==false)state.onPreview(track);else state.onCancel?.();}else state.onCancel?.();
  if(release.current)clearTimeout(release.current);release.current=setTimeout(()=>{held.current=null;setExpanded(false);setFrozen(null);release.current=null;},reduced?0:releaseDuration);
 },[reduced,epoch]);
 const preview=useCallback((value:number,interacting:boolean)=>{if(!mounted.current||!input.current.enabled||input.current.epoch!==epoch)return;const snapshot=held.current,rows=interacting&&snapshot?snapshot.data:input.current.data;setCursor({value,data:rows,active:input.current.activeKey});const track=rows[wrapIndex(value,rows.length)];if(interacting&&snapshot&&snapshot.contextKey===input.current.contextKey&&track)input.current.onPreview(track);},[epoch]);
 useAnimatedReaction(()=>enabled?Math.round(position.get()):null,(next,previous)=>{if(next!==null&&next!==previous)scheduleOnRN(preview,next,touching.get()||overview.get());});
 const complete=(choose:boolean,kind:PickKind|'menu'='pick',target?:number)=>{'worklet';const destination=target??Math.round(position.get());if(done.get()||gestureGeneration.get()!==generation.get())return;done.set(true);touching.set(false);position.set(reduced?destination:withSpring(destination,spring));overview.set(false);circle.set(reduced?0:withTiming(0,{duration:740,easing:Easing.bezier(.22,.8,.2,1)}));scheduleOnRN(finish,destination,choose,kind);};
 const pan=usePanGesture({enabled:interactive,activeOffsetX:[-8,8],failOffsetY:[-14,14],maxPointers:1,enableTrackpadTwoFingerGesture:Platform.OS!=='web',
  onBegin:e=>{'worklet';gestureGeneration.set(generation.get());const inside=e.x>=0&&e.x<=width&&e.y>=0&&e.y<=height;beganInside.set(inside);if(!inside){done.set(true);return;}cancelAnimation(position);cancelAnimation(circle);origin.set(position.get());moving.set(false);done.set(false);touching.set(true);scheduleOnRN(freeze);},
  onActivate:()=>{'worklet';if(beganInside.get())moving.set(true);},
  onUpdate:e=>{'worklet';if(beganInside.get()&&gestureGeneration.get()===generation.get())position.set(origin.get()-e.translationX/(overview.get()?Math.max(42,size*.25):size*.90));},
  onDeactivate:e=>{'worklet';if(beganInside.get()&&!overview.get()){const velocity=e.velocityX??0,projection=Math.abs(velocity)>450?Math.max(-.35,Math.min(.35,-velocity/(size*.90)*.12)):0;complete(!e.canceled,'pick',Math.round(position.get()+projection));}},
  onFinalize:()=>{'worklet';if(!moving.get()&&!overview.get()&&!done.get()){touching.set(false);scheduleOnRN(finish,Math.round(position.get()),false,'pick');}}
 });
 const hold=useLongPressGesture({enabled:interactive,minDuration:440,maxDistance:10000,shouldCancelWhenOutside:false,
  onActivate:()=>{'worklet';if(!beganInside.get()||moving.get())return;overview.set(true);circle.set(reduced?1:withTiming(1,{duration:760,easing:Easing.bezier(.22,.8,.2,1)}));scheduleOnRN(reveal);},
  onDeactivate:e=>{'worklet';if(overview.get())complete(!e.canceled,!moving.get()&&!e.canceled?'menu':'pick');}
 });
 const tap=useTapGesture({enabled:interactive,maxDuration:300,maxDeltaX:8,maxDeltaY:8,onDeactivate:e=>{'worklet';if(!beganInside.get()||e.canceled||done.get()||e.x<0||e.x>width||e.y<0||e.y>height)return;const target=Math.round(position.get())+Math.round((e.x-width/2)/(size*.69));complete(true,'tap',target);}});
 const gesture=useSimultaneousGestures(pan,hold,tap),selected=data[wrapIndex(slot,data.length)];
 const choose=useCallback((delta:number)=>{const target=slot+delta;position.set(reduced?target:withSpring(target,spring));finish(target,true,'pick',false);},[slot,position,reduced,finish]);
 if(!enabled||!selected)return null;
 return <View style={{width:'100%',alignItems:'center'}}>
  <GestureDetector gesture={gesture} touchAction="pan-y" userSelect="none" enableContextMenu={false}>
   <View testID="wave-cover-deck" accessible accessibilityRole="adjustable" accessibilityLabel="Обложки волны" accessibilityHint="Свайп — следующий трек. Удерживайте и двигайте для кругового обзора. Удержание без движения — меню трека." accessibilityValue={{min:1,max:data.length,now:wrapIndex(slot,data.length)+1,text:selected.title+', '+selected.artist}} aria-valuemin={1} aria-valuemax={data.length} aria-valuenow={wrapIndex(slot,data.length)+1} aria-valuetext={selected.title+', '+selected.artist}
    accessibilityActions={[{name:'increment'},{name:'decrement'},{name:'activate'},{name:'longpress',label:'Меню трека'}]} onAccessibilityAction={e=>e.nativeEvent.actionName==='longpress'?onActions?.(selected):choose(e.nativeEvent.actionName==='increment'?1:e.nativeEvent.actionName==='decrement'?-1:0)}
    {...(Platform.OS==='web'?{tabIndex:0,onFocus:(event:unknown)=>{const target=(event as {currentTarget?:{matches?:(selector:string)=>boolean}}).currentTarget;setKeyboardFocus(!!target?.matches?.(':focus-visible'));},onBlur:()=>setKeyboardFocus(false),onKeyDown:(event:unknown)=>{const e=event as {key?:string;nativeEvent?:{key?:string};preventDefault():void},key=e.key??e.nativeEvent?.key;if(['ArrowLeft','ArrowRight','Enter',' '].includes(key??'')){e.preventDefault();setKeyboardFocus(true);choose(key==='ArrowLeft'?-1:key==='ArrowRight'?1:0);}}}:{})}
    onLayout={e=>setWidth(e.nativeEvent.layout.width)} style={{width:'100%',height,overflow:'hidden',...(Platform.OS==='web'?{outlineWidth:0}:{})}}>
    {visibleSlots(slot,data.length,expanded).map(virtual=>{const track=data[wrapIndex(virtual,data.length)],order=deckPose(virtual-slot,expanded?1:0,data.length,width,size).z;return <DeckCover key={data.length<=3?trackKey(track):virtual} track={track} slot={virtual} order={order} position={position} circle={circle} reset={reset} count={total} width={width} size={size} height={height} focused={keyboardFocus&&virtual===slot}/>;})}
   </View>
  </GestureDetector>
  {resetting?<View pointerEvents="none" testID="wave-assembling" style={{position:'absolute',top:height/2-12}}><ActivityIndicator color="#fff" accessibilityLabel="Собираем новую волну"/></View>:null}
  <Animated.View style={[{height:52,justifyContent:'center',paddingHorizontal:30,width:'100%',alignItems:'center'},caption]}><T numberOfLines={1} style={{fontFamily:F.bold,fontSize:compact?16:19,color:'#fff',letterSpacing:-.5}}>{selected.title}</T><T numberOfLines={1} style={{fontSize:12,color:'rgba(255,255,255,.7)',marginTop:4}}>{selected.artist}</T></Animated.View>
 </View>;
}
const DeckCover=memo(function DeckCover({track,slot,order,position,circle,reset,count,width,size,height,focused}:{track:Track;slot:number;order:number;position:SharedValue<number>;circle:SharedValue<number>;reset:SharedValue<number>;count:SharedValue<number>;width:number;size:number;height:number;focused:boolean}){
 // Drawing order changes once per selected card, never on every UI frame:
 // animated zIndex forces a Fabric layout commit on Android.
 const style=useAnimatedStyle(()=>{const p=deckPose(slot-position.get(),circle.get(),count.get(),width,size),r=reset.get();return {opacity:p.opacity*(1-r),transform:[{perspective:1000},{translateX:p.x*(1-r)},{translateY:p.y*(1-r)-r*70},{rotateY:`${p.angleY*(1-r)}deg`},{rotateZ:`${p.angleZ*(1-r)}deg`},{scale:p.scale*(1-r*.82)}]};});
 const shade=useAnimatedStyle(()=>({opacity:Math.min(.30,Math.abs(slot-position.get())*.11)}));
 return <Animated.View testID={'wave-cover-'+slot} accessibilityLabel={track.title+', '+track.artist} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[{position:'absolute',left:(width-size)/2,top:(height-size)/2,width:size,height:size,zIndex:order,borderRadius:28,overflow:'hidden',backgroundColor:'#000',borderWidth:focused?2:0,borderColor:'#fff'},style]}><Cover uri={track.artworkLarge||track.artwork} fallbackUri={track.artwork} trackId={track.source==='yt'?track.id:undefined} label={track.title} size="100%" radius={28}/><Animated.View style={[StyleSheet.absoluteFill,{backgroundColor:'#000'},shade]}/><LinearGradient colors={['rgba(255,255,255,.09)','transparent','rgba(0,0,0,.06)']} style={StyleSheet.absoluteFill}/></Animated.View>;
});


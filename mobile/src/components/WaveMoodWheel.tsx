import { useEffect, useRef, type ElementRef } from 'react';
import { Platform, Pressable, ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import Animated, { useAnimatedScrollHandler, useAnimatedStyle, useReducedMotion, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { LinearGradient } from 'expo-linear-gradient';
import { useIsFocused } from 'expo-router';
import { WAVE_MODES } from '@/reco/engine';
import type { WaveMode } from '@/store/taste';
import { useTheme } from '@/theme/state';
import { F } from '@/theme/tokens';
import { T } from '@/ui/kit';
import { selectionTick } from '@/ui/selection-tick';
import { WHEEL_STEP as STEP, WHEEL_HEIGHT as HEIGHT, wheelDetent, wheelIndex, wheelPose } from '@/ui/mood-wheel-motion';

function Mood({index,offset,onPress}:{index:number;offset:SharedValue<number>;onPress():void}) {
  const {colors:C} = useTheme(), reduced = useReducedMotion();
  const motion = useAnimatedStyle(() => {
    const pose=wheelPose(index-offset.get()/STEP);
    return { opacity:pose.opacity, transform:[{perspective:700},{translateY:reduced?0:pose.y},{rotateX:`${reduced?0:pose.angle}deg`},{scale:reduced?1:pose.scale}] };
  });
  return <Pressable accessibilityRole="button" accessibilityLabel={WAVE_MODES[index].title} onPress={onPress} style={{height:STEP,justifyContent:'center'}}>
    <Animated.View style={motion}><T numberOfLines={1} style={{textAlign:'center',fontSize:23,fontFamily:F.bold,color:C.tx,letterSpacing:-.6}}>{WAVE_MODES[index].title}</T></Animated.View>
  </Pressable>;
}

/** Only six text layers move; the selected mood is committed after settling. */
export function WaveMoodWheel({value,onChange}:{value:WaveMode;onChange(mode:WaveMode):void}) {
  const {colors:C}=useTheme(), reduced=useReducedMotion(), web=Platform.OS==='web',focused=useIsFocused();
  const selected=Math.max(0,WAVE_MODES.findIndex(m=>m.id===value)), offset=useSharedValue(selected*STEP),detent=useSharedValue(selected),interacting=useSharedValue(false);
  const scroll=useRef<ElementRef<typeof ScrollView>>(null), timer=useRef<ReturnType<typeof setTimeout>|null>(null), index=useRef(selected);
  const dragging=useRef(false),userScroll=useRef(false),lastTick=useRef({index:selected,at:0}),initialized=useRef(false),alive=useRef(true),enabled=useRef(focused);
  const cancel=()=>{if(timer.current)clearTimeout(timer.current);timer.current=null;};
  const tick=(next:number)=>{if(!alive.current||!enabled.current||lastTick.current.index===next)return;const now=Date.now(),elapsed=now-lastTick.current.at;lastTick.current.index=next;if(elapsed>=35){lastTick.current.at=now;selectionTick();}};
  const commit=(y:number)=>{
    cancel();userScroll.current=false;if(!alive.current||!enabled.current)return;const next=wheelIndex(y,WAVE_MODES.length);interacting.set(false);
    if(Math.abs(offset.get()-next*STEP)>.5)scroll.current?.scrollTo({y:next*STEP,animated:!reduced});
    detent.set(next);
    if(index.current!==next){index.current=next;tick(next);onChange(WAVE_MODES[next].id);}
  };
  const settleLater=()=>{cancel();if(userScroll.current&&!dragging.current)timer.current=setTimeout(()=>{if(userScroll.current)commit(offset.get());},220);};
  const begin=()=>{cancel();dragging.current=true;userScroll.current=true;interacting.set(true);};
  const release=()=>{dragging.current=false;settleLater();};
  const cancelTouch=()=>{cancel();dragging.current=false;userScroll.current=false;interacting.set(false);};
  const onScroll=useAnimatedScrollHandler({onScroll:event=>{const y=event.contentOffset.y;offset.set(y);const next=wheelDetent(y,detent.get(),WAVE_MODES.length);if(next!==detent.get()){detent.set(next);if(interacting.get())scheduleOnRN(tick,next);}if(web)scheduleOnRN(settleLater);}});
  useEffect(()=>{const initial=!initialized.current;initialized.current=true;if(!initial&&index.current===selected)return;userScroll.current=false;if(timer.current)clearTimeout(timer.current);timer.current=null;index.current=selected;detent.set(selected);lastTick.current.index=selected;interacting.set(false);scroll.current?.scrollTo({y:selected*STEP,animated:!initial&&!reduced});},[selected,reduced,detent,interacting]);
  useEffect(()=>{enabled.current=focused;if(!focused){if(timer.current)clearTimeout(timer.current);timer.current=null;dragging.current=false;userScroll.current=false;interacting.set(false);}},[focused,interacting]);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;if(timer.current)clearTimeout(timer.current);};},[]);
  // Layout restoration and programmatic scrolls also emit momentum events.
  // Only an actual user scroll may regenerate the audible recommendation tail.
  const finish=(event:NativeSyntheticEvent<NativeScrollEvent>)=>{if(userScroll.current)commit(event.nativeEvent.contentOffset.y);};
  return <View testID="wave-mood-wheel" accessible={!web} accessibilityRole="adjustable" accessibilityLabel="Настроение волны" accessibilityValue={{text:WAVE_MODES[selected].title,min:0,max:WAVE_MODES.length-1,now:selected}}
    {...(web?{onWheel:()=>{if(!enabled.current)return;userScroll.current=true;dragging.current=false;interacting.set(true);settleLater();}}:{})}
    accessibilityActions={[{name:'increment',label:'Следующее настроение'},{name:'decrement',label:'Предыдущее настроение'}]}
    onAccessibilityAction={e=>commit((index.current+(e.nativeEvent.actionName==='increment'?1:-1))*STEP)}
    style={{height:HEIGHT,overflow:'hidden'}}>
    <Animated.ScrollView ref={scroll} nestedScrollEnabled showsVerticalScrollIndicator={false} snapToInterval={STEP} snapToAlignment="start" decelerationRate={Platform.OS==='android'?.965:.992} overScrollMode="never" scrollEventThrottle={16}
      onScroll={onScroll} onTouchStart={begin} onTouchEnd={release} onTouchCancel={cancelTouch} onScrollBeginDrag={begin}
      onMomentumScrollBegin={()=>{cancel();dragging.current=false;if(userScroll.current)interacting.set(true);}} onMomentumScrollEnd={finish}
      onScrollEndDrag={release}
      contentOffset={{x:0,y:selected*STEP}} contentContainerStyle={{paddingVertical:STEP*2}} style={{height:HEIGHT}}>
      {WAVE_MODES.map((m,i)=><Mood key={m.id} index={i} offset={offset} onPress={()=>commit(i*STEP)}/>) }
    </Animated.ScrollView>
    <LinearGradient pointerEvents="none" colors={[C.bg,'transparent','transparent',C.bg]} locations={[0,.32,.68,1]} style={{position:'absolute',inset:0}}/>
  </View>;
}

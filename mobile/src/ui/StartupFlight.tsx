import { useEffect, useId } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, Mask, Path, Rect } from 'react-native-svg';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useAppearance } from '@/theme/state';
import { BRAND_INNER, BRAND_LINK_CUTOUT, BRAND_OUTER } from './brand-geometry';

const clamp=(x:number)=>{'worklet';return Math.max(0,Math.min(1,x));};
const smooth=(x:number)=>{'worklet';const p=clamp(x);return p*p*(3-2*p);};

/** Two vector layers, UI-thread transforms, removed completely after startup. */
export function StartupFlight({onComplete}:{onComplete():void}){
 const reduced=useReducedMotion(),motion=useAppearance(s=>s.motion),clock=useSharedValue(0),quiet=reduced||!motion;
 const {width,height}=useWindowDimensions(),size=Math.min(156,width*.36);
 useEffect(()=>{clock.set(withTiming(quiet?2:1.65,{duration:quiet?160:1650,easing:Easing.linear},finished=>{if(finished)scheduleOnRN(onComplete);}));},[clock,quiet,onComplete]);
 const black=useAnimatedStyle(()=>({opacity:quiet?1-clamp(clock.get()/2):1-smooth((clock.get()-.98)/.61)}));
 return <View testID="startup-flight" accessibilityLabel="Открываем Lull" style={[StyleSheet.absoluteFill,{zIndex:1000,overflow:'hidden'}]}>
  <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill,{backgroundColor:'#000'},black]}/>
  {!quiet?<><Portal index={1} clock={clock} size={size} width={width} height={height}/><Portal index={0} clock={clock} size={size} width={width} height={height}/></>:null}
 </View>;
}
function Portal({index,clock,size,width,height}:{index:0|1;clock:SharedValue<number>;size:number;width:number;height:number}){
 const id=useId().replace(/[^\w-]/g,''),rect=BRAND_OUTER[index],base=size/720,box=rect.width*base;
 const original=useAnimatedStyle(()=>({opacity:1-smooth((clock.get()-.08)/.30)}));
 const closed=useAnimatedStyle(()=>({opacity:smooth((clock.get()-.08)/.30)}));
 const style=useAnimatedStyle(()=>{
  const t=clock.get(),p=clamp((t-(index===0?.10:.40))/(index===0?1.02:1.13)),zoom=Math.min(64,1/Math.pow(Math.max(.015,1-p),2.35)),align=Math.pow(1-p,4);
  return {opacity:1-smooth((p-.54)/.34),transform:[{translateX:(rect.x+235-550)*base*align*zoom},{translateY:(rect.y+235-510)*base*align*zoom},{rotateZ:`${(index===0?-1:1)*Math.sin(p*Math.PI)*1.03}deg`},{scale:zoom}]};
 });
 const frame=(linked:boolean)=><Svg width={box} height={box} viewBox={`${rect.x} ${rect.y} 470 470`}>
  <Defs><Mask id={id+(linked?'linked':'closed')} x={rect.x} y={rect.y} width={470} height={470} maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" maskType="luminance">
   <Rect {...rect} fill="#fff"/>{(linked?BRAND_INNER:[BRAND_INNER[index]]).map((r,i)=><Rect key={i} {...r} fill="#000"/>)}{linked?<Path d={BRAND_LINK_CUTOUT} fill="#000"/>:null}
  </Mask></Defs><Rect {...rect} fill="#f7f8fa" mask={`url(#${id+(linked?'linked':'closed')})`}/>
 </Svg>;
 return <Animated.View pointerEvents="none" style={[{position:'absolute',left:(width-box)/2,top:height*.47-box/2,width:box,height:box},style]}>
  <Animated.View style={[StyleSheet.absoluteFill,original]}>{frame(true)}</Animated.View>
  <Animated.View style={[StyleSheet.absoluteFill,closed]}>{frame(false)}</Animated.View>
 </Animated.View>;
}

import { useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';
import Animated from 'react-native-reanimated';
import type { AmbientProps } from './AmbientMotion';
import { ambientGeometry } from './ambient-geometry';
/** Browser compositor keyframes; no JS timer or requestAnimationFrame loop. */
export function AmbientMotion({children,active,duration=14000,mirror=false,cover=false}:AmbientProps){
 const [bounds,setBounds]=useState<{width:number;height:number}|null>(null);
 const drift=useMemo(()=>{
  // Start without tilt until layout is measured. A fixed angle on a long,
  // shallow capsule exposes the contrasting gradient beneath the artwork.
  const g=bounds?ambientGeometry(bounds.width,bounds.height,cover):{x:0,y:0,angle:0,scale:cover?1.18:1.22};
  const transform=(end:boolean)=>[{translateX:end?g.x:-g.x},{translateY:end?-g.y:g.y},{rotate:`${end?g.angle:-g.angle}deg`},{scaleX:(mirror?-1:1)*g.scale},{scaleY:g.scale}];
  return {from:{transform:transform(false)},to:{transform:transform(true)}};
 },[bounds,cover,mirror]);
 return <Animated.View onLayout={e=>{const {width,height}=e.nativeEvent.layout;setBounds(old=>old?.width===width&&old.height===height?old:{width,height});}} pointerEvents="none" style={[StyleSheet.absoluteFill,{animationName:drift,animationDuration:duration,animationIterationCount:'infinite',animationDirection:'alternate',animationTimingFunction:'ease-in-out',animationPlayState:active?'running':'paused'}]}>{children}</Animated.View>;
}

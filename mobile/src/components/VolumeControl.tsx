import { useEffect, useRef, useState } from 'react';
import { PanResponder, Platform, Pressable, View, type ViewStyle } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { setVolume, toggleMute, useVolume } from '@/player/volume';
import { useTheme } from '@/theme/state';
import { T } from '@/ui/kit';

const speaker=(muted:boolean)=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M10.9 4.9C11.7 4.2 13 4.8 13 5.9v12.2c0 1.1-1.3 1.7-2.1 1l-4.1-3.4H4.5A1.5 1.5 0 0 1 3 14.2V9.8a1.5 1.5 0 0 1 1.5-1.5h2.3z" fill="currentColor" stroke="none"/>${muted?'<path d="m17 9 5 6m0-6-5 6"/>':'<path d="M16.5 8.5a5 5 0 0 1 0 7m3-10a9 9 0 0 1 0 13"/>'}</svg>`;

export function VolumeControl({onScrubChange}:{onScrubChange:(active:boolean)=>void}){
  const {colors:C}=useTheme(),level=useVolume(s=>s.level);
  const [width,setWidth]=useState(1),[active,setActive]=useState(false),[focused,setFocused]=useState(false);
  const latest=useRef({width,onScrubChange}),origin=useRef({x:0,width:1});
  useEffect(()=>{latest.current={width,onScrubChange};},[width,onScrubChange]);
  useEffect(()=>()=>onScrubChange(false),[onScrubChange]);
  // eslint-disable-next-line react-hooks/refs -- Responder callbacks read refs only during input.
  const [pan]=useState(()=>PanResponder.create({
    onStartShouldSetPanResponder:()=>true,
    onPanResponderGrant:e=>{origin.current={x:e.nativeEvent.locationX,width:latest.current.width};setActive(true);latest.current.onScrubChange(true);setVolume(origin.current.x/origin.current.width);},
    onPanResponderMove:(_,g)=>setVolume((origin.current.x+g.dx)/origin.current.width),
    onPanResponderRelease:(_,g)=>{setVolume((origin.current.x+g.dx)/origin.current.width);setActive(false);latest.current.onScrubChange(false);},
    onPanResponderTerminate:()=>{setActive(false);latest.current.onScrubChange(false);},
    onPanResponderTerminationRequest:()=>false,
  }));
  const percent=Math.round(level*100);
  return <View testID="player-volume" style={{flexDirection:'row',alignItems:'center',gap:8,width:'100%',maxWidth:360,alignSelf:'center',marginTop:8}}>
    <Pressable accessibilityRole="button" accessibilityLabel={level?'Выключить звук':'Включить звук'} onPress={toggleMute} style={{width:44,height:44,alignItems:'center',justifyContent:'center',borderRadius:22}}>
      <SvgXml xml={speaker(level===0)} width={21} height={21} color={C.tx}/>
    </Pressable>
    <View testID="volume-slider" {...pan.panHandlers} onLayout={e=>setWidth(e.nativeEvent.layout.width)}
      style={[{flex:1,height:44,justifyContent:'center'},Platform.OS==='web'?{touchAction:'none',cursor:'pointer',outlineWidth:0} as ViewStyle:undefined]}
      accessibilityRole="adjustable" accessibilityLabel="Громкость Lull" accessibilityValue={{min:0,max:100,now:percent,text:`${percent}%`}}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={`${percent}%`}
      accessibilityActions={[{name:'increment'},{name:'decrement'}]}
      onAccessibilityAction={e=>setVolume(useVolume.getState().level+(e.nativeEvent.actionName==='increment' ? .05 : -.05))}
      {...(Platform.OS==='web'?{tabIndex:0,onFocus:()=>setFocused(true),onBlur:()=>setFocused(false),onKeyDown:(event:unknown)=>{
        const e=event as {key?:string;nativeEvent?:{key?:string};preventDefault():void},key=e.key??e.nativeEvent?.key;
        if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(key??''))return;
        e.preventDefault();setVolume(key==='Home'?0:key==='End'?1:useVolume.getState().level+(['ArrowUp','ArrowRight'].includes(key??'') ? .05 : -.05));
      }}:{})}>
      <View pointerEvents="none" style={{height:active||focused?6:4,borderRadius:8,backgroundColor:C.tx+'30',overflow:'hidden'}}><View style={{height:'100%',width:`${percent}%`,borderRadius:8,backgroundColor:C.tx}}/></View>
      {active||focused?<View pointerEvents="none" style={{position:'absolute',left:`${percent}%`,marginLeft:-6,width:12,height:12,borderRadius:6,backgroundColor:C.tx}}/>:null}
    </View>
    <T accessible={false} style={{width:36,textAlign:'right',fontSize:11,fontVariant:['tabular-nums'],color:C.tx3}}>{percent}%</T>
  </View>;
}

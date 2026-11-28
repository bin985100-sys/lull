import assert from 'node:assert/strict';
import {build} from 'esbuild';
const stubs={
 react:`const h=()=>globalThis.__wheel;export const useRef=v=>h().ref(v);export const useEffect=(f,d)=>h().effect(f,d);`,
 'react/jsx-runtime':`export const jsx=(type,props)=>({type,props});export const jsxs=jsx;`,
 'react-native':`export const Platform={OS:'android'},Pressable='Button',ScrollView='Scroll',View='View';`,
 'react-native-reanimated':`export default {ScrollView:'Scroll',View:'Animated'};export const useReducedMotion=()=>false;export const useSharedValue=v=>({get:()=>v,set:x=>{v=x}});export const useAnimatedStyle=f=>f();export const useAnimatedScrollHandler=c=>c;`,
 'react-native-worklets':`export const scheduleOnRN=(f,...a)=>f(...a);`,
 'expo-linear-gradient':`export const LinearGradient='Gradient';`,
 'expo-router':`export const useIsFocused=()=>globalThis.__focused;`,
 '@/reco/engine':`export const WAVE_MODES=['sound','artist','discover','favorite','calm','energy'].map(id=>({id,title:id}));`,
 '@/theme/state':`export const useTheme=()=>({colors:{}});`,
 '@/theme/tokens':`export const F={};`, '@/ui/kit':`export const T='Text';`,
 '@/ui/selection-tick':`export const selectionTick=()=>{};`,
};
const result=await build({entryPoints:['src/components/WaveMoodWheel.tsx'],bundle:true,platform:'node',format:'esm',write:false,logLevel:'silent',jsx:'automatic',plugins:[{name:'wheel',setup(b){b.onResolve({filter:/.*/},a=>a.path in stubs?{path:a.path,namespace:'stub'}:undefined);b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path]}));}}]});
const {WaveMoodWheel}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
function fresh(){let cursor=0,effects=[],slots=[];globalThis.__focused=true;globalThis.__wheel={ref(v){const i=cursor++;return slots[i]??(slots[i]={current:v});},effect(f,d){const i=cursor++;if(!slots[i]||d.some((v,j)=>v!==slots[i].d[j])){slots[i]?.cleanup?.();slots[i]={d};effects.push(()=>slots[i].cleanup=f());}}};const changes=[];const render=()=>{cursor=0;effects=[];const tree=WaveMoodWheel({value:'energy',onChange:m=>changes.push(m)});effects.forEach(f=>f());return tree.props.children[0].props;};return {changes,render,dispose:()=>slots.forEach(s=>s.cleanup?.())};}
for(const kind of ['initial layout','tab return','canceled touch','real drag']){const s=fresh();try{let props=s.render();if(kind==='tab return'){globalThis.__focused=false;s.render();globalThis.__focused=true;props=s.render();}if(kind==='canceled touch'){props.onTouchStart();props.onTouchCancel();}if(kind==='real drag')props.onScrollBeginDrag();props.onMomentumScrollEnd({nativeEvent:{contentOffset:{y:0}}});assert.deepEqual(s.changes,kind==='real drag'?['sound']:[],kind+' must not silently change wave mood');console.log('OK',kind);}finally{s.dispose();}}

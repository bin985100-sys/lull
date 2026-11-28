import assert from 'node:assert/strict';
import {build} from 'esbuild';
import vm from 'node:vm';
const result=await build({entryPoints:['src/player/web-volume.ts'],bundle:true,format:'iife',globalName:'volume',write:false});
function run(iphone){
  const sources=[],gains=[],events={};
  class Context{state='running';currentTime=4;destination={};resume(){return Promise.resolve();}createGain(){const gain={gain:{value:1,cancelScheduledValues(){},setTargetAtTime(value){this.value=value;}},connect(){}};gains.push(gain);return gain;}createMediaElementSource(media){assert(!sources.some(s=>s.media===media),'A source must not be created twice');const source={media,connections:0,connect(){this.connections++;},disconnect(){this.connections=0;}};sources.push(source);return source;}}
  const env={navigator:{userAgent:iphone?'iPhone':'Chrome',platform:iphone?'iPhone':'Win32',maxTouchPoints:iphone?5:0},AudioContext:Context,document:{addEventListener:(k,fn)=>{events[k]=fn;}}};vm.createContext(env);vm.runInContext(result.outputFiles[0].text,env);
  const a={volume:1},b={volume:1},host={volume:1,_currentMedia:a,_nextMedia:b,_attachMediaHandlers(){},_cleanupMedia(){},_playCurrentMedia(){this.played=true;}};
  const output=env.volume.createVolumeOutput(host);output.set(.35);host._attachMediaHandlers(a);host._playCurrentMedia();
  if(iphone){assert.equal(gains[0].gain.value,.35);output.set(0);assert.equal(gains[0].gain.value,0);host._cleanupMedia(a);assert.equal(sources[0].connections,0);host._currentMedia=b;host._attachMediaHandlers(b);output.set(.7);assert.equal(gains[0].gain.value,.7);host._cleanupMedia(b);host._currentMedia=a;host._attachMediaHandlers(a);assert.equal(sources.length,2);assert.equal(sources[0].connections,1);assert.equal(a.volume,1);assert.equal(gains.length,1);assert(events.pointerup&&events.touchend&&events.keydown);}
  else{assert.equal(host.volume,.35);assert.equal(b.volume,.35);output.set(0);assert.equal(host.volume,0);assert.equal(b.volume,0);assert.equal(sources.length,0);}
}
run(false);run(true);
console.log('Volume: desktop/preload levels, iPhone gain, mute, track transitions, source reuse and cleanup passed');

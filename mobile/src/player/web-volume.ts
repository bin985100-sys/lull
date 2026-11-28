// Safari on iPhone ignores HTMLMediaElement.volume. Use one gain node, not
// repeated decoding/buffering of whole songs. Other browsers keep native output routing.
export const needsVolumeGraph=typeof navigator!=='undefined'&&(/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1));
let context:AudioContext|undefined;
export function unlockVolume(){
  if(!needsVolumeGraph)return;
  const Constructor=globalThis.AudioContext||(globalThis as typeof globalThis&{webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
  if(!Constructor)return;
  context??=new Constructor();
  if(context.state!=='running')void context.resume().catch(()=>{});
}
if(needsVolumeGraph&&typeof document!=='undefined'){
  // Unlock synchronously in the gesture, including when a Wave needs an async fetch first.
  document.addEventListener('pointerup',unlockVolume,{capture:true,passive:true});
  document.addEventListener('touchend',unlockVolume,{capture:true,passive:true});
  document.addEventListener('keydown',unlockVolume,{capture:true});
}
type Host={volume:number;_currentMedia?:HTMLAudioElement|null;_nextMedia?:HTMLAudioElement|null;_attachMediaHandlers?:(media:HTMLAudioElement)=>void;_cleanupMedia?:(media:HTMLAudioElement|null)=>void;_playCurrentMedia?:()=>void};
export function createVolumeOutput(value:unknown){
  const host=value as Host;let level=1,gain:GainNode|undefined;
  const connected=new WeakMap<HTMLAudioElement,MediaElementAudioSourceNode>();
  const active=new WeakSet<HTMLAudioElement>();
  function attach(media:HTMLAudioElement){
    if(!needsVolumeGraph){media.volume=level;return;}
    unlockVolume();
    if(!context)return;
    if(!gain){gain=context.createGain();gain.gain.value=level;gain.connect(context.destination);}
    let source=connected.get(media);
    if(!source){source=context.createMediaElementSource(media);connected.set(media,source);}
    if(!active.has(media)){source.connect(gain);active.add(media);}
    media.volume=1;
  }
  if(host._attachMediaHandlers){const original=host._attachMediaHandlers;host._attachMediaHandlers=function(media){original.call(this,media);attach(media);};}
  if(host._cleanupMedia){const original=host._cleanupMedia;host._cleanupMedia=function(media){if(media){connected.get(media)?.disconnect();active.delete(media);}original.call(this,media);};}
  if(host._playCurrentMedia){const original=host._playCurrentMedia;host._playCurrentMedia=function(){unlockVolume();if(this._currentMedia)attach(this._currentMedia);original.call(this);};}
  return {set(next:number){
    level=Math.max(0,Math.min(1,next));
    if(needsVolumeGraph){
      if(gain&&context){gain.gain.cancelScheduledValues(context.currentTime);gain.gain.setTargetAtTime(level,context.currentTime,.018);}
    }else{host.volume=level;if(host._nextMedia)host._nextMedia.volume=level;}
  }};
}

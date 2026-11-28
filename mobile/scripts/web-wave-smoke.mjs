// Cross-platform wave regression: real browser audio, deterministic catalog only.
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import http from 'node:http';
import {createRequire} from 'node:module';import {spawnSync} from 'node:child_process';
const require=createRequire(import.meta.url),{webkit,chromium}=require(process.env.LULL_PLAYWRIGHT_MODULE||'playwright-core'),engineName=process.env.LULL_BROWSER==='chromium'?'Chromium':'WebKit';
const root=path.resolve('dist'),base='http://127.0.0.1:18884',dir=fs.mkdtempSync(path.join(os.tmpdir(),'lull-web-audio-'));
const rate=22050,samples=rate*60,wav=Buffer.alloc(44+samples*2);
wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*2,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(samples*2,40);for(let i=0;i<samples;i++)wav.writeInt16LE(Math.round(Math.sin(i/rate*440*Math.PI*2)*800),44+i*2);
let audio=wav,mime='audio/wav';
if(process.platform==='darwin'){fs.writeFileSync(path.join(dir,'tone.wav'),wav);const converted=spawnSync('/usr/bin/afconvert',['-f','m4af','-d','aac',path.join(dir,'tone.wav'),path.join(dir,'tone.m4a')],{encoding:'utf8'});if(converted.status)throw Error(converted.stderr);audio=fs.readFileSync(path.join(dir,'tone.m4a'));mime='audio/mp4';}
const server=http.createServer((req,res)=>{const pathname=new URL(req.url,base).pathname;let file=path.resolve(root,'.'+pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||fs.statSync(file).isDirectory())file=path.join(root,'index.html');res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.ttf':'font/ttf','.png':'image/png','.jpg':'image/jpeg'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);});
await new Promise(r=>server.listen(18884,'127.0.0.1',r));
const raw=Array.from({length:10},(_,i)=>({id:'song'+i,title:'Песня '+i,artists:[{id:'artist'+i%3,name:'Артист '+i%3}],durationSec:60,thumb:base+'/icons/icon-192.png?album='+(i<5?'A':'B')}));
const tracks=raw.map(t=>({id:t.id,title:t.title,artist:t.artists[0].name,artistId:t.artists[0].id,duration:60,source:'yt',streamable:true,artwork:t.thumb}));
// Album and radio must be disjoint: reusing the album as radio hides ownership bugs.
const radio=Array.from({length:200},(_,i)=>({...raw[0],id:'radio'+i,title:'Радио '+i,artists:[{id:'new'+i,name:'Новый артист '+i}]}));
const sections=[{title:'Песни',layout:'tracks',items:raw.map(track=>({kind:'track',id:track.id,title:track.title,track}))}];
const browser=await (engineName==='Chromium'?chromium:webkit).launch({headless:true,...(process.env.LULL_BROWSER_EXECUTABLE?{executablePath:process.env.LULL_BROWSER_EXECUTABLE}:{})});fs.mkdirSync('web-smoke-artifacts',{recursive:true});
const pwa=process.argv.includes('--pwa');
try{for(const width of (pwa?[402]:process.env.LULL_TEST_WIDTHS?process.env.LULL_TEST_WIDTHS.split(',').map(Number):[412,840,1440])){
 const page=await browser.newPage({serviceWorkers:'block',viewport:{width,height:pwa?874:915},hasTouch:width<1000,...(pwa?{isMobile:true,deviceScaleFactor:3,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1'}:{})}),errors=[],seeds=[];
 page.on('pageerror',e=>errors.push(e.message));
 if(pwa)await page.addInitScript(()=>{const A=globalThis.AudioContext||globalThis.webkitAudioContext,original=A.prototype.createGain;A.prototype.createGain=function(){const gain=original.call(this),meter=this.createAnalyser();gain.connect(meter);window.__volumeMeter=meter;return gain;};});
 await page.addInitScript(()=>{window.__mediaActions={};const ms=navigator.mediaSession;if(ms){const proto=Object.getPrototypeOf(ms),original=proto.setActionHandler;Object.defineProperty(proto,'setActionHandler',{configurable:true,writable:true,value:function(action,handler){window.__mediaActions[action]=handler;return original.call(this,action,handler);}});}});
 if(pwa)await page.addInitScript(()=>{
  Object.defineProperty(navigator,'standalone',{configurable:true,get:()=>true});
  if(window.visualViewport)Object.defineProperty(window.visualViewport,'height',{configurable:true,get:()=>window.__lullKeyboardHeight??Math.max(1,innerHeight-(innerHeight>innerWidth?62:0))});
  document.addEventListener('DOMContentLoaded',()=>{const style=document.createElement('style');style.textContent='body>div[style*="safe-area-inset-bottom"]{padding-top:62px!important;padding-bottom:34px!important;padding-left:0!important;padding-right:0!important}@media(orientation:landscape){body>div[style*="safe-area-inset-bottom"]{padding-top:0!important;padding-bottom:21px!important;padding-left:62px!important;padding-right:62px!important}}';document.head.appendChild(style);});
 });

 await page.addInitScript(tracks=>{localStorage.setItem('lull.appearance.v1',JSON.stringify({state:{mode:'dark'},version:0}));localStorage.setItem('lull.library.v1',JSON.stringify({version:1,state:{onboarded:true,account:{name:'Тест'},liked:tracks,history:[],playlists:[{id:'qa',name:'Проверка волны',tracks,createdAt:1}],savedPlaylists:[],favArtists:[]}}));window.__audios=[];const A=window.Audio;window.Audio=class extends A{constructor(...args){super(...args);window.__audios.push(this);}};},tracks);
 await page.route('https://api.lull.website/**',async route=>{const request=route.request(),u=new URL(request.url()),headers={'Access-Control-Allow-Origin':base,'Access-Control-Allow-Headers':'Content-Type,Range,Authorization','Access-Control-Allow-Methods':'GET,POST,OPTIONS'};if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
  if(u.pathname.includes('/api/stream/')){const m=request.headers().range?.match(/bytes=(\d+)-(\d*)/),start=m?Number(m[1]):0,end=m&&m[2]?Math.min(audio.length-1,Number(m[2])):audio.length-1;if(start>=audio.length)return route.fulfill({status:416,headers:{...headers,'Content-Range':`bytes */${audio.length}`}});return route.fulfill({status:m?206:200,contentType:mime,headers:{...headers,'Accept-Ranges':'bytes','Content-Length':String(end-start+1),...(m?{'Content-Range':`bytes ${start}-${end}/${audio.length}`}:{})},body:audio.subarray(start,end+1)});}
  let data=[];if(u.pathname.includes('/upnext/')){const id=u.pathname.split('/').pop();seeds.push(id);await new Promise(resolve=>setTimeout(resolve,600));data=[...[...raw,...radio].filter(t=>t.id===id),...radio.filter(t=>t.id!==id)];}else if(u.pathname.endsWith('/charts')||u.pathname.endsWith('/home'))data=sections;else if(u.pathname.includes('/artist/'))data={id:'artist0',name:'Артист 0',topTracks:radio,sections:[]};return route.fulfill({status:200,contentType:'application/json',headers,body:JSON.stringify(data)});
 });
 try{
  await page.goto(base+'/my/qa');await page.getByTestId('startup-flight').waitFor({state:'hidden',timeout:10000});await page.getByRole('button',{name:'Песня 3, Артист 0',exact:true}).click();const mini=page.getByRole('button',{name:/Открыть плеер:/});await mini.waitFor();
  await page.waitForFunction(()=>window.__audios.some(a=>!a.paused&&a.currentTime>.2));
  await page.getByRole('tab',{name:'Волна',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[data-testid="wave-cover-deck"]')?.getAttribute('aria-valuetext')?.startsWith('Песня 3,'));
  // The album, including its existing next/previous order, is the only deck
  // until the listener explicitly starts a different wave.
  if(await page.getByTestId('wave-cover-deck').getAttribute('aria-valuemax')!=='10')throw Error('Album queue replaced with a recommendation preview');
  const previewDeck=page.getByTestId('wave-cover-deck');await previewDeck.focus();await page.keyboard.press('ArrowRight');
  await page.waitForFunction(()=>document.querySelector('[aria-label^="Открыть плеер:"]')?.getAttribute('aria-label')?.startsWith('Открыть плеер: Песня 4.'));
  await page.waitForTimeout(1000);const promoted=await previewDeck.getAttribute('aria-valuetext');
  if(!promoted.startsWith('Песня 4,')||await previewDeck.getAttribute('aria-valuemax')!=='10')throw Error('Album selection rebuilt the queue '+JSON.stringify({promoted,seeds}));
  await page.getByRole('tab',{name:'Главная',exact:true}).click();await page.waitForTimeout(700);if(await page.getByTestId('wave-cover-deck').getAttribute('aria-valuetext')!==promoted)throw Error('Promoted preview lost its selected recording on Home');
  await page.getByRole('tab',{name:'Волна',exact:true}).click();await page.getByTestId('wave-cover-deck').focus();await page.keyboard.press('ArrowLeft');await page.waitForFunction(()=>document.querySelector('[aria-label^="Открыть плеер:"]')?.getAttribute('aria-label')?.startsWith('Открыть плеер: Песня 3.'));
  console.log('ALBUM_COVER_SELECTION_USES_REAL_ALBUM_QUEUE_OK');
  await page.getByRole('button',{name:'Приостановить волну',exact:true}).waitFor();
  if(!(await mini.getAttribute('aria-label')).includes('Песня 3'))throw Error('Wrong seed song');
  const initialAudio=await mini.getAttribute('aria-label');
  for(const name of ['Поиск','Моё','Главная','Волна']){
   const tab=page.getByRole('tab',{name,exact:true});if(width<1000)await tab.tap();else await tab.click();await page.waitForTimeout(900);
   if(await mini.getAttribute('aria-label')!==initialAudio)throw Error('Tab navigation changed the sounding song: '+name);
  }
  console.log('ALL_TABS_PRESERVE_SOUNDING_TRACK_OK');
  await mini.click();await page.getByTestId('full-player-surface').waitFor();const volume=page.getByTestId('volume-slider');await volume.scrollIntoViewIfNeeded();await volume.focus();await page.keyboard.press('End');await page.waitForTimeout(300);
  const rms=()=>page.evaluate(()=>{const meter=window.__volumeMeter;if(!meter)return null;const samples=new Float32Array(meter.fftSize);meter.getFloatTimeDomainData(samples);return Math.sqrt(samples.reduce((sum,x)=>sum+x*x,0)/samples.length);});
  const loud=await rms();for(let i=0;i<10;i++)await page.keyboard.press('ArrowLeft');await page.waitForTimeout(250);const quiet=await rms();
  if(await volume.getAttribute('aria-valuenow')!=='50')throw Error('Volume keyboard adjustment failed');
  if(pwa){if(!(loud>.001&&quiet/loud>.42&&quiet/loud<.58))throw Error('iPhone gain did not change real samples '+JSON.stringify({loud,quiet}));}
  else if(!await page.evaluate(()=>window.__audios.some(a=>!a.paused&&Math.abs(a.volume-.5)<.01)))throw Error('Media volume did not change');
  await page.getByRole('button',{name:'Выключить звук',exact:true}).click();await page.waitForTimeout(250);const silent=await rms();if(pwa&&silent>.0001)throw Error('Mute did not silence gain output');
  await page.getByRole('button',{name:'Включить звук',exact:true}).click();if(await volume.getAttribute('aria-valuenow')!=='50')throw Error('Unmute lost the selected level');await volume.focus();await page.keyboard.press('End');
  await page.screenshot({path:`web-smoke-artifacts/volume-${width}.png`});await page.getByRole('button',{name:'Свернуть плеер',exact:true}).click();await page.getByTestId('full-player-surface').waitFor({state:'hidden'});console.log('IN_APP_VOLUME_AND_MUTE_OK',JSON.stringify({pwa,loud,quiet,silent}));
  if(await page.getByTestId('startup-flight').count())throw Error('Startup flight replayed during tab navigation');
  const ambientCoverage=await page.evaluate(async()=>{
   const animations=document.getAnimations().filter(animation=>{const target=animation.effect?.target;return target instanceof HTMLElement&&target.querySelector('img')&&getComputedStyle(target).animationName!=='none';});
   let checked=0,mini=false;
   for(const animation of animations){
    const target=animation.effect.target;let clip=target.parentElement;
    while(clip&&getComputedStyle(clip).overflowX!=='hidden')clip=clip.parentElement;
    if(!clip||!clip.clientWidth||!clip.clientHeight)continue;
    const w=clip.clientWidth,h=clip.clientHeight;if(h>=40&&h<=90)mini=true;
    const oldTime=animation.currentTime,oldState=animation.playState,duration=Number(animation.effect.getTiming().duration);
    animation.pause();
    try{for(const phase of [0,.125,.25,.5,.75,.875,1,1.25,1.5,1.75,2]){
     animation.currentTime=duration*phase;await new Promise(resolve=>requestAnimationFrame(resolve));
     let matrix=new DOMMatrix(),node=target;
     while(node!==clip){
      const style=getComputedStyle(node),origin=style.transformOrigin.split(' ').map(parseFloat),transform=new DOMMatrix(style.transform==='none'?undefined:style.transform);
      matrix=new DOMMatrix().translate(node.offsetLeft+origin[0],node.offsetTop+origin[1]).multiply(transform).translate(-origin[0],-origin[1]).multiply(matrix);node=node.parentElement;
     }
     const inverse=matrix.inverse();
     for(const x of [0,w])for(const y of [0,h]){
      const point=new DOMPoint(x,y).matrixTransform(inverse);
      if(point.x<-.1||point.x>target.clientWidth+.1||point.y<-.1||point.y>target.clientHeight+.1)throw Error('Rendered ambient edge exposed '+JSON.stringify({w,h,phase,x,y,local:[point.x,point.y],size:[target.clientWidth,target.clientHeight]}));
     }checked++;
    }}finally{animation.currentTime=oldTime;if(oldState==='running')animation.play();}
   }
   if(!mini)throw Error('Mini-player ambient layer was not checked');
   return {layers:animations.length,frames:checked,mini};
  });
  console.log('RENDERED_AMBIENT_COVERS_FULL_LOOP_OK',JSON.stringify(ambientCoverage));
  await page.evaluate(()=>{window.__sheetFrames=[];const until=performance.now()+2200;const sample=()=>{const panel=document.querySelector('[data-testid="sheet-panel"]');if(panel)window.__sheetFrames.push(Number(getComputedStyle(panel).opacity));if(performance.now()<until)requestAnimationFrame(sample);};requestAnimationFrame(sample);});
  const miniBounds=await mini.boundingBox();await page.mouse.move(miniBounds.x+Math.min(70,miniBounds.width/2),miniBounds.y+miniBounds.height/2);await page.mouse.down();
  const menu=page.getByTestId('sheet-panel');await menu.waitFor({state:'attached'});await page.mouse.up();await page.waitForTimeout(650);
  const frames=await page.evaluate(()=>window.__sheetFrames);if(!frames.some(p=>p>.02&&p<.98)||!frames.some(p=>p>.99))throw Error('Track menu appeared without intermediate animation frames '+JSON.stringify(frames));
  const menuPaint=await menu.evaluate(panel=>({background:getComputedStyle(panel).backgroundColor,lines:[panel,...panel.querySelectorAll('*')].filter(element=>element instanceof HTMLElement).filter(element=>{const style=getComputedStyle(element);return ['borderTopWidth','borderBottomWidth','borderLeftWidth','borderRightWidth'].some(key=>parseFloat(style[key])>0);}).map(element=>element.getAttribute('aria-label')||element.tagName)}));
  if(menuPaint.background!=='rgb(0, 0, 0)'||menuPaint.lines.length)throw Error('Popup must stay black without frames or row dividers '+JSON.stringify(menuPaint));
  console.log('BLACK_TRACK_MENU_WITHOUT_OUTLINES_OR_DIVIDERS_OK');
  await page.getByRole('button',{name:'Закрыть панель',exact:true}).click({position:{x:3,y:3}});await menu.waitFor({state:'hidden'});
  if(await mini.getAttribute('aria-label')!==initialAudio)throw Error('Opening/closing the track menu changed audio');
  console.log('TRACK_MENU_ANIMATED_OPEN_CLOSE_WITHOUT_AUDIO_CHANGE_OK');
  const hardware=await page.evaluate(()=>{if(!navigator.mediaSession||typeof MediaMetadata!=='function')return {supported:false,mediaSession:!!navigator.mediaSession,metadataConstructor:typeof MediaMetadata};if(typeof window.__mediaActions.nexttrack!=='function')throw Error('Media session actions were not registered: '+JSON.stringify({metadata:navigator.mediaSession.metadata?.title,actions:Object.keys(window.__mediaActions),lastError:localStorage.getItem('lull.lastError')}));const previous=navigator.mediaSession.metadata;window.__mediaActions.nexttrack();const next=navigator.mediaSession.metadata;window.__mediaActions.previoustrack();const back=navigator.mediaSession.metadata;return {supported:true,previous:previous?.title,next:next?.title,back:back?.title,previousArt:previous?.artwork[0]?.src,nextArt:next?.artwork[0]?.src,nextArtist:next?.artist};});
  if(hardware.supported&&(hardware.next===hardware.previous||hardware.back!==hardware.previous||!hardware.nextArtist||!hardware.previousArt||hardware.previousArt!==hardware.nextArt))throw Error('System metadata waits for a timer or artwork '+JSON.stringify(hardware));
  console.log(hardware.supported?'SYSTEM_MEDIA_KEYS_SAME_ALBUM_SYNCHRONOUS_METADATA_OK':'SYSTEM_MEDIA_SESSION_UNAVAILABLE_IN_THIS_HEADLESS_ENGINE',JSON.stringify(hardware));
  const snapshot=()=>page.locator('[data-testid^="wave-cover-"]').evaluateAll(es=>es.filter(e=>/^wave-cover--?\d+$/.test(e.getAttribute('data-testid'))).map(e=>e.getAttribute('aria-label')));
  await page.getByRole('tab',{name:'Главная',exact:true}).click();await page.getByTestId('wave-cover-deck').waitFor();await page.waitForTimeout(750);const homeOrder=await snapshot();
  if(homeOrder.some(label=>!label.startsWith('Песня ')))throw Error('Recommendations replaced album covers '+JSON.stringify(homeOrder));
  await page.getByRole('tab',{name:'Волна',exact:true}).click();await page.getByTestId('wave-cover-deck').waitFor();await page.waitForTimeout(750);if(JSON.stringify(homeOrder)!==JSON.stringify(await snapshot()))throw Error('Home and Wave deck orders differ');
  await page.getByRole('tab',{name:'Главная',exact:true}).click();await page.getByTestId('wave-cover-deck').waitFor();await page.waitForTimeout(750);if(JSON.stringify(homeOrder)!==JSON.stringify(await snapshot()))throw Error('Returning home reshuffled the wave');
  console.log('HOME_WAVE_ROUND_TRIP_ORDER_OK',JSON.stringify(homeOrder));
  await page.getByRole('tab',{name:'Волна',exact:true}).click();await page.waitForURL('**/wave');await page.waitForTimeout(800);const covers=page.getByTestId('wave-cover-deck');await covers.scrollIntoViewIfNeeded();const rect=await covers.boundingBox();
  await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);await page.mouse.down();await page.waitForTimeout(650);
  await page.mouse.move(rect.x+rect.width/2-130,rect.y+rect.height/2,{steps:12});await page.waitForTimeout(250);
  const depth=await covers.locator('[data-testid^="wave-cover-"]').evaluateAll(elements=>elements.filter(element=>/^wave-cover--?\d+$/.test(element.getAttribute('data-testid'))).map(element=>({slot:Number(element.getAttribute('data-testid').slice(11)),z:Number(getComputedStyle(element).zIndex),opacity:Number(getComputedStyle(element).opacity)})));
  if(!depth.every(row=>row.opacity>.98&&Number.isFinite(row.z))||!depth.some(row=>row.z>150)||!depth.filter(row=>row.z>150).every(row=>row.opacity>.999))throw Error('Foreground faces must stay opaque and follow live depth '+JSON.stringify(depth));
  const picked=await covers.getAttribute('aria-valuetext');await page.mouse.up();
  await page.waitForFunction(label=>document.querySelector('[aria-label^="Открыть плеер:"]')?.getAttribute('aria-label')?.startsWith('Открыть плеер: '+label.split(',')[0]+'.'),picked,{timeout:15000});
  if(picked.startsWith('Песня 3,'))throw Error('Hold/drag did not advance its preview');
  console.log('HOLD_DRAG_RELEASE_PLAYS_PREVIEWED_RECORDING_OK',picked);
  await page.getByRole('tab',{name:'Моё',exact:true}).click();await page.getByRole('button',{name:'Проверка волны',exact:true}).click();await page.getByRole('button',{name:'Песня 9, Артист 0',exact:true}).click();
  await page.getByRole('tab',{name:'Волна',exact:true}).click();await page.waitForTimeout(2400);
  if(!(await mini.getAttribute('aria-label')).includes('Песня 9')||!(await snapshot()).some(label=>label.startsWith('Песня 8,')))throw Error('Last album song lost its album context during automatic refill');
  console.log('LAST_ALBUM_TRACK_REFILL_PRESERVES_SOUND_AND_ALBUM_HISTORY_OK');
  await page.getByRole('tab',{name:'Моё',exact:true}).click();await page.getByRole('button',{name:'Проверка волны',exact:true}).click();await page.getByRole('button',{name:'Песня 6, Артист 0',exact:true}).click();
  await page.getByRole('tab',{name:'Волна',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[data-testid="wave-cover-deck"]')?.getAttribute('aria-valuetext')?.startsWith('Песня 6,'));await page.getByRole('button',{name:'Приостановить волну',exact:true}).waitFor();
  if((await snapshot()).some(label=>!label.startsWith('Песня ')))throw Error('Another album selection lost its queue');

  if(!pwa){
   await page.getByRole('button',{name:'Приостановить волну',exact:true}).click();
   await page.evaluate(()=>{window.__resetFrames=[];const until=performance.now()+5000;const sample=()=>{const bg=document.querySelector('[data-testid="wave-backdrop"]'),cover=document.querySelector('[data-testid="wave-cover-deck"]');if(bg&&cover)window.__resetFrames.push({background:Number(getComputedStyle(bg).opacity),y:cover.getBoundingClientRect().y});if(performance.now()<until)requestAnimationFrame(sample);};requestAnimationFrame(sample);});
   const oldSource=await page.evaluate(()=>window.__audios.find(a=>a.src)?.src),reset=page.getByRole('button',{name:'Сбросить волну',exact:true});
   await reset.click();await page.getByTestId('wave-assembling').waitFor();await page.waitForTimeout(200);
   if(await page.evaluate(source=>window.__audios.some(a=>a.src===source&&!a.paused),oldSource))throw Error('Reset resumed the old paused song');
   await page.getByTestId('wave-assembling').waitFor({state:'hidden',timeout:25000});await page.waitForTimeout(1100);
   if(await reset.isDisabled())throw Error('Reset stayed disabled after the first wave');
   const firstGeneration=await page.evaluate(()=>JSON.parse(localStorage.getItem('lull.wave.v1')).state.recentWaves[0].map(t=>t.source+':'+t.id));
   const firstReset=await mini.getAttribute('aria-label');await reset.click();await page.getByTestId('wave-assembling').waitFor();await page.getByTestId('wave-assembling').waitFor({state:'hidden',timeout:25000});await page.waitForTimeout(1100);
   if(await reset.isDisabled()||await mini.getAttribute('aria-label')===firstReset)throw Error('Repeated reset did not start a different wave');
   const secondGeneration=await page.evaluate(()=>JSON.parse(localStorage.getItem('lull.wave.v1')).state.recentWaves[0].map(t=>t.source+':'+t.id));
   if(secondGeneration.some(id=>firstGeneration.includes(id)))throw Error('Reset recycled an earlier wave');
   const resetFrames=await page.evaluate(()=>window.__resetFrames),viewportHeight=page.viewportSize().height;if(!resetFrames.some(f=>f.background>.02&&f.background<.98)||!resetFrames.some(f=>f.background<.05)||!resetFrames.some(f=>f.y>=0&&f.y<viewportHeight))throw Error('Missing dimming / scroll-to-top transition '+JSON.stringify(resetFrames));
   console.log('REPEATED_RESET_PAUSES_OLD_AUDIO_DIMS_AND_SCROLLS_TO_TOP_OK');
   const beforeMood=await mini.getAttribute('aria-label');await page.getByRole('button',{name:'Спокойнее',exact:true}).click();await page.waitForTimeout(1800);
   if(await page.evaluate(()=>JSON.parse(localStorage.getItem('lull.taste.v1')).state.reco.waveMode)!=='calm')throw Error('Mood wheel did not commit');
   if(await mini.getAttribute('aria-label')!==beforeMood)throw Error('Mood change interrupted current audio');
   const beforeScrollGeneration=await page.evaluate(()=>JSON.stringify(JSON.parse(localStorage.getItem('lull.wave.v1')).state.recentWaves[0]));
   const moodWheel=page.getByTestId('wave-mood-wheel');await moodWheel.scrollIntoViewIfNeeded();const wheelBounds=await moodWheel.boundingBox();await page.mouse.move(wheelBounds.x+wheelBounds.width/2,wheelBounds.y+wheelBounds.height/2);await page.mouse.wheel(0,80);
   await page.waitForFunction(()=>JSON.parse(localStorage.getItem('lull.taste.v1')).state.reco.waveMode==='energy',{},{timeout:5000});
   if(await mini.getAttribute('aria-label')!==beforeMood)throw Error('Wheel scrolling interrupted the sounding track');
   await page.waitForFunction(before=>JSON.stringify(JSON.parse(localStorage.getItem('lull.wave.v1')).state.recentWaves[0])!==before,beforeScrollGeneration,{timeout:15000});
   await page.waitForTimeout(900);
   console.log('MOOD_WHEEL_SCROLL_SETTLES_WITHOUT_AUDIO_CHANGE_OK');
   const energeticOrder=await snapshot(),energeticSong=await mini.getAttribute('aria-label');
   await page.getByRole('tab',{name:'Главная',exact:true}).click();await page.waitForTimeout(1000);
   if(JSON.stringify(await snapshot())!==JSON.stringify(energeticOrder))throw Error('Home replaced a wave with non-default mood');
   await page.getByRole('tab',{name:'Волна',exact:true}).click();await page.waitForTimeout(1200);
   if(JSON.stringify(await snapshot())!==JSON.stringify(energeticOrder)||await mini.getAttribute('aria-label')!==energeticSong)throw Error('Tab restoration changed the selected mood/queue');
   if(await page.evaluate(()=>JSON.parse(localStorage.getItem('lull.taste.v1')).state.reco.waveMode)!=='energy')throw Error('Tab restoration silently changed the wave mood');
   console.log('NON_DEFAULT_MOOD_HOME_WAVE_ORDER_AND_AUDIO_PRESERVED_OK');
   for(const text of ['Музыка не заканчивается','25 треков','Живой фон','Применить к текущему треку'])if(await page.getByText(text,{exact:true}).count())throw Error('Removed wave control remains: '+text);
   console.log('PERSONAL_WAVE_RESET_AND_MOOD_WITHOUT_AUDIO_INTERRUPT_OK');
  }

  if(pwa){
   const geometry=()=>page.evaluate(()=>{const r=document.getElementById('root').getBoundingClientRect(),n=document.querySelector('[data-testid="bottom-navigation"]').getBoundingClientRect();return {rootHeight:r.height,rootBottom:r.bottom,navBottom:n.bottom,gap:innerHeight-n.bottom,height:innerHeight,visual:visualViewport.height,mode:document.documentElement.dataset.lullStandalone};});
   const portrait=await geometry();if(Math.abs(portrait.rootHeight-874)>1||Math.abs(portrait.gap-38)>3||portrait.visual!==812)throw Error('Installed portrait canvas/insets '+JSON.stringify(portrait));
   await mini.click();const full=page.getByTestId('full-player-surface');await full.waitFor();await page.waitForTimeout(750);const bounds=await full.boundingBox();if(Math.abs(bounds.y)>1||Math.abs(bounds.height-874)>1)throw Error('Full player trusts short visualViewport '+JSON.stringify(bounds));await page.screenshot({path:'web-smoke-artifacts/pwa-full-player-portrait.png'});
   await page.getByRole('button',{name:'Свернуть плеер',exact:true}).click();await page.getByRole('tab',{name:'Поиск',exact:true}).click();const input=page.getByRole('textbox',{name:'Поиск',exact:true});await input.focus();
   await page.evaluate(()=>{window.__lullKeyboardHeight=544;visualViewport.dispatchEvent(new Event('resize'));});await page.waitForTimeout(350);const keyboard=await page.locator('#root').boundingBox();if(Math.abs(keyboard.height-544)>1)throw Error('Keyboard viewport not fitted '+JSON.stringify(keyboard));
   await input.blur();await page.evaluate(()=>{delete window.__lullKeyboardHeight;visualViewport.dispatchEvent(new Event('resize'));});await page.waitForTimeout(400);const restored=await geometry();if(Math.abs(restored.rootHeight-874)>1||Math.abs(restored.gap-38)>3)throw Error('Keyboard left a bottom strip '+JSON.stringify(restored));
   await page.screenshot({path:'web-smoke-artifacts/pwa-after-keyboard.png'});await page.setViewportSize({width:874,height:402});await page.waitForTimeout(650);const landscape=await geometry();if(Math.abs(landscape.rootHeight-402)>1||Math.abs(landscape.gap-25)>3)throw Error('Landscape canvas/insets '+JSON.stringify(landscape));await page.screenshot({path:'web-smoke-artifacts/pwa-landscape.png'});console.log('PWA_FULL_CANVAS_SHORT_VISUAL_VIEWPORT_KEYBOARD_RESTORE_AND_ROTATION_OK',JSON.stringify({portrait,fullPlayer:bounds,keyboard,restored,landscape}));
  }
  if(errors.length)throw Error(JSON.stringify({seeds,errors}));
  if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1))throw Error('Horizontal overflow');
  await page.screenshot({path:`web-smoke-artifacts/wave-${width}.png`});console.log(JSON.stringify({ok:true,engine:engineName,platform:process.platform,width,audio:mime,seeds,errors}));
 }catch(e){console.log('DIAGNOSTIC',JSON.stringify({width,body:await page.locator('body').innerText(),audio:await page.evaluate(()=>window.__audios.map(a=>({src:a.src,error:a.error?.code,time:a.currentTime,paused:a.paused}))),seeds,errors}));await page.screenshot({path:`web-smoke-artifacts/failure-${width}.png`});throw e;}finally{await page.close();}
}}finally{await browser.close();await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true});}

/* Плеер: очередь живёт в нашем сторе, звук — в нативном AudioPlaylist expo-audio.
   Плейлист сам переключает треки в фоне и с экрана блокировки; мы слушаем trackChanged. */
import { createAudioPlaylist, setAudioModeAsync, type AudioPlaylist } from 'expo-audio';
import { Platform } from 'react-native';
import { create } from 'zustand';
import { createStreamHealth } from './stream-health';
import { createVolumeOutput, needsVolumeGraph, unlockVolume } from './volume-output';
import { useVolume, volumeReady } from './volume';

import { streamUrl, type Track } from '@/api/audius';
import { streamUrlYt, warm } from '@/api/lull';
import { useLibrary } from '@/store/library';
import { useTaste } from '@/store/taste';
import { useConnectivity } from '@/store/connectivity';
import { log, logNow, report } from '@/ui/Crash';
import { downloaded, prepareDownload } from '@/player/downloads';
import { localAudio, pinAudio, prefetchAudio } from '@/player/audio-cache';

export type Repeat = 'off' | 'all' | 'one';
type Dir = 'next' | 'prev';
export type QueueTrack = Track & { queueEntryId?: string };
let queueEntrySerial = 0;
const queueEntry = (track: Track): QueueTrack => ({ ...track, queueEntryId: `queued-${++queueEntrySerial}` });

type PlayerState = {
  session: number; // changes only when a listener starts a different playback context
  queue: QueueTrack[]; // весь список, index — текущий
  wave: { seed: Track; startIndex: number; kind: 'track' | 'personal' } | null;
  continueQueue: boolean;
  index: number;
  playing: boolean;
  buffering: boolean;
  shuffle: boolean;
  repeat: Repeat;
  expanded: boolean;
  lastDir: Dir; // куда уехала обложка при смене трека
  error: string | null;
};
type Progress = { time: number; duration: number };

export const usePlayer = create<PlayerState>(() => ({
  session: 0, queue: [], wave: null, continueQueue: true, index: -1, playing: false, buffering: false, shuffle: false, repeat: 'off', expanded: false, lastDir: 'next', error: null,
}));
export const useProgress = create<Progress>(() => ({ time: 0, duration: 0 }));

export const currentTrack = (s: PlayerState = usePlayer.getState()) => (s.index >= 0 ? s.queue[s.index] : undefined);

let pl: AudioPlaylist | null = null;
let volumeOutput:ReturnType<typeof createVolumeOutput>|undefined;
let sleepGain=1;
const applyVolume=()=>volumeOutput?.set(useVolume.getState().level*sleepGain);
useVolume.subscribe(applyVolume);
/** Output routing can inspect the live web host; playback and buffering remain owned here. */
export const audioOutputHost=()=>pl;
let ready: Promise<void> | null = null;
/* В плеере телефона лежат только текущий и следующий треки; base — номер первого из них в очереди приложения.
   Так очередь приложения и плеера не расходятся: раньше после волны и пропусков мог играть не тот трек. */
let base = 0;
let nativeLen = 0;
let stagedTail: string | null = null;
const trackKey = (track: Track) => (track.source || 'audius') + ':' + track.id;
function stageNext(p: AudioPlaylist, track: Track) {
  p.add(source(track));
  nativeLen++;
  stagedTail = trackKey(track);
}
let mountedAt = 0;
export const useSleep = create<{ deadline: number; endTrack: boolean }>(() => ({ deadline: 0, endTrack: false }));
let sleepTask: ReturnType<typeof setInterval> | undefined;
function finishSleep() {
  if (sleepTask) clearInterval(sleepTask);
  sleepTask = undefined;
  wantPlay = false;
  pl?.pause();
  sleepGain=1;applyVolume();
  useSleep.setState({ deadline: 0, endTrack: false });
  if (pl) pl.loop = usePlayer.getState().repeat === 'one' ? 'single' : 'none';
  usePlayer.setState({ playing: false, buffering: false });
}
export function setSleep(minutes: number | 'track' | null) {
  if (sleepTask) clearInterval(sleepTask);
  sleepGain=1;applyVolume();
  sleepTask = undefined;
  const deadline = typeof minutes === 'number' ? Date.now() + minutes * 60000 : 0;
  useSleep.setState({ deadline, endTrack: minutes === 'track' });
  if (pl) pl.loop = minutes === 'track' ? 'none' : usePlayer.getState().repeat === 'one' ? 'single' : 'none';
  ensureNext();
  if (minutes === null) return;
  const tick = () => {
    const {time,duration} = useProgress.getState();
    const remaining = deadline ? deadline - Date.now() : duration > 0 ? (duration-time)*1000 : Infinity;
    if (remaining <= 0) finishSleep();
    else {sleepGain=Math.min(1,remaining/5000);applyVolume();}
  };
  sleepTask = setInterval(tick, 250);
}
let startup: { id: string; at: number } | null = null;

function engine() {
  if (pl) return pl;
  log('engine: создаю плеер');
  pl = createAudioPlaylist({ sources: [], updateInterval: 250, loop: 'none', ...(needsVolumeGraph?{crossOrigin:'anonymous' as const}:{}) });
  volumeOutput=createVolumeOutput(pl);applyVolume();
  log('engine: плеер создан');
  let said = false;
  pl.addListener('playlistStatusUpdate', (st) => {
    if(loading||!pl||!nativeLen||st.currentIndex!==pl.currentIndex||st.currentIndex>=nativeLen||st.trackCount!==pl.trackCount)return;
    if (startup && !loading && startup.id === currentTrack()?.id && (st.currentTime || 0) > 0) {
      log(`старт ${startup.id}: первый прогресс через ${Date.now() - startup.at} мс, local=${!!localAudio(startup.id)}`);
      startup = null;
    }
    if (!said && (st.currentTime || 0) > 0.5) { said = true; log(`звук пошёл: ${currentTrack()?.title} t=${(st.currentTime || 0).toFixed(1)}`); console.log(`[lull] playing ${currentTrack()?.id} t=${st.currentTime}`); setTimeout(() => { said = false; }, 30000); }
    useProgress.setState({ time: st.currentTime || 0, duration: st.duration || currentTrack()?.duration || 0 });
    try { meter(st.playing, st.currentTime || 0); } catch (e) { report(e, 'meter'); }
    const s = usePlayer.getState();
    if (s.playing !== st.playing || s.buffering !== st.isBuffering) log(`статус: playing=${st.playing} buffering=${st.isBuffering} i=${st.currentIndex}/${st.trackCount}`);
    const transportPending=wantPlay&&!st.didJustFinish&&(st.isBuffering||st.isLoaded===false);
    const playing=st.playing||transportPending,buffering=st.isBuffering||transportPending;
    if (!loading && (s.playing !== playing || s.buffering !== buffering)) usePlayer.setState({ playing, buffering });
    /* «трек закончился» верим, только если играл именно текущий трек, он реально дошёл до конца
       и с переключения прошло больше пары секунд: после clear() плеер присылает такой сигнал от прошлого трека */
    const real = st.didJustFinish && base + st.currentIndex === s.index && Date.now() - mountedAt > 2500
      && (st.duration || 0) > 5 && (st.currentTime || 0) >= (st.duration || 0) - 2
      // A delayed end event can have the same numeric index after a remount.
      // The live source must also be at its end, not just the event payload.
      && Math.abs(pl.currentTime-(st.currentTime||0))<2;
    if (st.didJustFinish && !real) log(`пропускаю ложный конец трека: i=${st.currentIndex} t=${st.currentTime}/${st.duration}`);
    if (real && !wantPlay) return;
    if (real && useSleep.getState().endTrack) { finishSleep(); return; }
    if (real && st.currentIndex >= st.trackCount - 1) {
      /* дошли до конца окна: дальше по очереди или по кругу */
      if (s.index < s.queue.length - 1) jump(s.index + 1, 'next');
      else if (s.repeat === 'all' && s.queue.length) jump(s.wave?.startIndex ?? 0, 'next');
      else usePlayer.setState({ playing: false });
    }
  });
  pl.addListener('trackChanged', ({ currentIndex }) => {
    log(`trackChanged: ${currentIndex} (base ${base})`);
    /* Верим только настоящему переходу на соседний трек (сам доиграл, кнопки на экране блокировки/в наушниках).
       Отголоски от clear()/skipTo() приходят с опозданием и раньше откатывали экран на прошлый трек,
       пока играл уже другой — отсюда «играет 505, а на экране Sparks». */
    if (loading || !nativeLen || currentIndex!==pl?.currentIndex) return; // delayed events cannot override the live native index
    const s = usePlayer.getState();
    const cur = s.index - base;
    if (currentIndex === cur) return;
    if (useSleep.getState().endTrack && currentIndex > cur) { finishSleep(); }
    // Several hardware presses can arrive before JS handles the first event.
    // The live native index above is authoritative, including a jump by >1.
    if (currentIndex < 0 || currentIndex >= nativeLen) return;
    touch();
    const idx = base + currentIndex;
    if (idx < 0 || idx >= s.queue.length) return;
    usePlayer.setState({ index: idx, lastDir: currentIndex < cur ? 'prev' : 'next' });
    try { ensureNext(); onTrackStart(); } catch (e) { report(e, 'trackChanged'); }
  });
  return pl;
}

/* «Играть поверх других приложений»: в режиме mixWithOthers Lull не забирает аудиофокус,
   поэтому TikTok, Reels и видео не ставят его на паузу — звук идёт вместе. Иначе ведём себя как обычный плеер. */
/* На Android режим mixWithOthers не берёт аудиофокус, а свежий Android глушит приложения без фокуса:
   плеер «играет», позиция идёт, а звука нет. Поэтому на Android берём фокус «с приглушением»:
   Lull звучит всегда, а другие приложения не останавливаются, а становятся тише. */
type Mode = 'mixWithOthers' | 'duckOthers' | 'doNotMixPersistent';
const audioMode = () => ({
  playsInSilentMode: true, shouldPlayInBackground: true,
  interruptionMode: (useLibrary.getState().settings.mixAudio ? (Platform.OS === 'android' ? 'duckOthers' : 'mixWithOthers') : 'doNotMixPersistent') as Mode,
});
async function init() {
  unlockVolume();
  if (!ready) {
    log(`init: режим звука ${audioMode().interruptionMode}`);
    ready = setAudioModeAsync(audioMode()).catch(() => {});
  }
  await Promise.all([ready,volumeReady]);
}

const source = (t: Track) => ({ uri: downloaded(t) || (t.source === 'yt' ? localAudio(t.id) || streamUrlYt(t.id) : streamUrl(t.id)), name: t.title, metadata:{title:t.title,artist:t.artist,artworkUrl:t.artwork||t.artworkLarge} });

/* ---------- учёт прослушивания: время, засчитанные прослушивания, пропуски ---------- */
let lastTs = 0, lastMediaTime=0, heard=0, buf = 0, bufTrack: Track | undefined, counted = false;
function flush() {
  if (bufTrack && buf >= 1) useTaste.getState().addListen(bufTrack, Math.round(buf));
  buf = 0;
}
function meter(playing: boolean, time: number) {
  const now = Date.now();
  const t = currentTrack();
  if (t !== bufTrack) { flush(); bufTrack = t; counted = false; heard=0; lastTs=0; lastMediaTime=time; }
  if (playing && lastTs && t) {
    const advance=time-lastMediaTime;
    // Media progress tolerates event-delivery jitter. A large instantaneous
    // seek is not listening, and a stalled clock contributes nothing.
    const elapsed=advance>0&&advance<=(now-lastTs)/1000+.75?Math.min(5,advance):0;
    buf+=elapsed;heard+=elapsed;
    if (!counted && heard>=Math.min(30,t.duration>0?t.duration*.5:30)) { counted = true; useTaste.getState().addPlay(t); }
    if (buf >= 10) flush();
  }
  lastTs = playing ? now : 0;
  lastMediaTime=time;
}
/* Переключил сам в первые 30 секунд — считаем пропуском */
function noteSkip() {
  const t = currentTrack();
  const state=usePlayer.getState();
  // Failed/buffering starts, seeking and rapid carousel browsing are not dislike.
  if (t===bufTrack && t && !state.error && !state.buffering && heard>=5 && heard<30 && !counted && (t.duration||0)>60) useTaste.getState().addSkip(t);
}

function onTrackStart() {
  const t = currentTrack();
  if (!t || !pl) return;
  watchdog();
  // Recommendation queue changes belong to wave-session, including auto-continue preferences.
  try { useLibrary.getState().pushHistory(t); } catch (e) { report(e, 'history'); }
  setTimeout(primeAhead, 200);
  useProgress.setState({ time: 0, duration: t.duration });
  const meta = { title: t.title, artist: t.artist, artworkUrl: t.artwork || t.artworkLarge };
  const p = pl;
  /* Плеер на экране блокировки и в шторке регистрируем один раз, дальше только меняем название и обложку.
     Повторная регистрация пересоздаёт медиасессию Android: строка в шторке пропадала и кнопки «глючили». */
  if (lockActive) {
    scheduleMeta(meta);
    return;
  }
  try {
    // Register synchronously. Awaiting diagnostic storage here let a newer
    // track's metadata update run before the media session even existed.
    p.setActiveForLockScreen(true,meta,{showNextTrack:true,showPreviousTrack:true,showSeekForward:false,showSeekBackward:false});
    lockActive=true;
    void logNow(`экран блокировки: включён для «${t.title}»`);
  } catch(e){lockActive=false;report(e,'player.lockscreen');}

}
let lockActive = false;
/* Название в шторке меняем, только когда плеер телефона закончил переключение (полсекунды без изменений списка).
   Если менять его одновременно с переходом, медиасессия Android видела «трек №2 при одном треке» и роняла приложение
   (IllegalStateException: Invalid PlayerInfo update). */
let lastMut = 0;
const touch = () => { lastMut = Date.now(); };
let metaT: ReturnType<typeof setTimeout> | null = null;
let pendingMeta: { title: string; artist: string; artworkUrl?: string } | null = null;
function scheduleMeta(meta: { title: string; artist: string; artworkUrl?: string }) {
  pendingMeta = meta;
  if (metaT) clearTimeout(metaT);
  if(Platform.OS==='web'){
    // Safari suspends background timers. The media-key/track-change callback
    // already has the new live index, so publish all fields synchronously.
    const current=currentTrack();
    if(pl&&lockActive&&current){pl.updateLockScreenMetadata({title:current.title,artist:current.artist,artworkUrl:current.artwork||current.artworkLarge});pendingMeta=null;}
    metaT=null;
    return;
  }
  const run = () => {
    const wait = 500 - (Date.now() - lastMut);
    if (wait > 0) { metaT = setTimeout(run, wait + 20); return; }
    metaT = null;
    try { if (pl && lockActive && pendingMeta) {
      const state=usePlayer.getState();
      if(loading||pl.currentIndex!==state.index-base){metaT=setTimeout(run,100);return;}
      const current=currentTrack(state);
      if(current)pl.updateLockScreenMetadata({title:current.title,artist:current.artist,artworkUrl:current.artwork||current.artworkLarge});
      pendingMeta=null;
    } } catch (e) { report(e, 'player.lockscreen.update'); }
  };
  metaT = setTimeout(run, 500);
}

function shuffled<T>(a: T[]) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/* Холодный трек сервер готовит до ~10 с, а плеер Android ждёт первый байт только 8 с и замирает на 0:00.
   Поэтому сначала сами дожидаемся, пока сервер подготовит поток (крутится индикатор), и только потом отдаём трек плееру. */
const primed = new Map<string, number>();
const isPrimed = (t: Track | undefined) => !!t && (!!downloaded(t) || t.source !== 'yt' || !!localAudio(t.id) || Date.now() - (primed.get(t.id) || 0) < 20 * 60e3);
const priming = new Map<string, Promise<boolean>>();
function prime(t: Track | undefined): Promise<boolean> {
  if (!t) return Promise.resolve(false);
  if (isPrimed(t)) return Promise.resolve(true);
  const had = priming.get(t.id);
  if (had) return had; // один запрос на трек, даже если его просят несколько раз
  const run = (async () => {
    if (await prepareDownload(t)) return true;
    {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 65000);
      try {
        const r = await fetch(streamUrlYt(t.id), { headers: { Range: 'bytes=0-1' }, signal: ac.signal });
        if (r.ok) { primed.set(t.id, Date.now()); return true; }
      } catch {} finally { clearTimeout(timer); }
    }
    return false;
  })().finally(() => priming.delete(t.id));
  priming.set(t.id, run);
  return run;
}
/* Пока играет трек, готовим следующие: два ближайших целиком, ещё три — на сервере */
function primeAhead() {
  const s = usePlayer.getState();
  const next = s.queue.slice(s.index + 1, s.index + 3);
  next.forEach((t) => { if (t.source === 'yt') prefetchAudio(t.id, streamUrlYt(t.id)); });
  (async () => {
    for (const [k, t] of next.entries()) {
      const ok = await prime(t);
      /* следующий готов — кладём его в плеер телефона, чтобы кнопка «следующий» в шторке сработала сразу */
      if (k === 0 && ok) { const st = usePlayer.getState(); if (st.queue[st.index + 1]?.id === t.id) ensureNext(); }
    }
  })().catch(() => {});
  warm(s.queue.slice(s.index + 3, s.index + 6)); // дальние — только ссылка, два ближайших prime() качает целиком
}

let loadSeq = 0, playRequest = 0;
/* loading — новый трек ещё готовится; wantPlay — что выбрал пользователь (играть/пауза) */
let loading = false;
let wantPlay = true;
/* Пока готовим новый трек, старый не должен ожить ни от кнопки, ни с экрана блокировки — убираем его из плеера */
function silence() {
  const p = engine();
  p.pause(); wipe(p); nativeLen = 0; touch();
}
/* Очистить плеер телефона. ExoPlayer после clear() помнит номер прошлого трека: был №1 — после очистки и одного
   добавленного трека медиасессия видит «трек №1 при одном треке» и роняет приложение (Invalid PlayerInfo update).
   Поэтому сначала встаём на трек №0, потом очищаем. */
function wipe(p: AudioPlaylist) {
  stagedTail = null;
  try { if (p.trackCount > 0 && p.currentIndex !== 0) p.skipTo(0); } catch {}
  p.clear();
}
/* Переход внутри очереди: экран переключаем сразу, звук — когда сервер готов */
async function jump(i: number, dir: 'next' | 'prev', resume = true) {
  try { await jumpInner(i, dir, resume); } catch (e) { report(e, 'player.jump'); }
}
/* Поставить в плеер трек i очереди и следующий за ним, и сразу играть */
function mount(i: number, resumeAt = 0) {
  // Web playlists emit skipTo/clear events synchronously. Suppress the old
  // window before rebuilding, including a jump to an already primed song.
  loading = true;
  const q = usePlayer.getState().queue;
  pinAudio(q.slice(i, i + 2).map((t) => t.id));
  log(`mount: ${i} «${q[i]?.title}» ${q[i]?.id}`);
  const p = engine();
  p.pause();
  wipe(p);
  base = i;
  p.add(source(q[i]));
  nativeLen = 1;
  if (!useSleep.getState().endTrack && q[i + 1] && isPrimed(q[i + 1])) { stageNext(p, q[i + 1]); }
  p.skipTo(0); touch();
  if(resumeAt>0)void Promise.resolve(p.seekTo(resumeAt)).catch(e=>report(e,'player.recover.seek'));
  if (wantPlay) p.play();
  mountedAt = Date.now();
  loading = false;
  usePlayer.setState({ playing: wantPlay, buffering: wantPlay });
  watchdog();
}
/* Watch the whole recording, including a transport error after minutes of
   playback. Rebuild the same track at its last position, keeping its queue. */
let dogTimer: ReturnType<typeof setTimeout> | null = null;
const streamHealth=createStreamHealth();
function watchdog() {
  if (dogTimer) clearTimeout(dogTimer);
  const seq = loadSeq, idx = usePlayer.getState().index;
  const tick=()=>{
    dogTimer=null;
    const state=usePlayer.getState(),track=currentTrack(state),p=pl;
    if(seq!==loadSeq||state.index!==idx||!track||!p||!wantPlay)return;
    const health=streamHealth.sample({key:`${seq}:${idx}:${trackKey(track)}`,wanted:wantPlay,loading,online:!useConnectivity.getState().offline,playing:p.playing,buffering:p.isBuffering,loaded:p.isLoaded,time:p.currentTime,duration:p.duration||track.duration||0},Date.now());
    if(health.action==='failed'){
      wantPlay=false;p.pause();
      usePlayer.setState({playing:false,buffering:false,error:'Соединение прервалось. Нажми воспроизведение, чтобы повторить'});
      return;
    }
    if(health.action==='retry'){
      log(`восстанавливаю поток ${track.id} с ${health.position.toFixed(1)} с, попытка ${health.attempts}`);
      loading=true;silence();primed.delete(track.id);
      usePlayer.setState({playing:true,buffering:true,error:null});
      void prime(track).then(ok=>{
        if(seq!==loadSeq||usePlayer.getState().index!==idx)return;
        if(ok){mount(idx,health.position);useProgress.setState({time:health.position,duration:track.duration||0});}
        else{loading=false;watchdog();}
      }).catch(e=>{if(seq===loadSeq){loading=false;watchdog();report(e,'player.recover');}});
      return;
    }
    dogTimer=setTimeout(tick,2000);
  };
  dogTimer=setTimeout(tick,2000);
}
/* Следующий трек очереди должен лежать в плеере сразу за текущим (после добавлений, волны, перемешивания) */
function ensureNext() {
  if (!pl || loading || !nativeLen) return; // пока трек готовится, окно соберёт mount()
  const s = usePlayer.getState();
  pinAudio(s.queue.slice(base, base + nativeLen + 1).map((t) => t.id));
  const cur0 = () => s.index - base;
  /* играющий в телефоне трек не трогаем, даже если приложение ещё не узнало о переходе на него */
  let nat = cur0();
  try { nat = Math.max(nat, pl.currentIndex); } catch {}
  if(nat<0||nat>=nativeLen||pl.trackCount!==nativeLen)return;
  const cur = nat;
  const want = s.queue[base + cur + 1];
  // Priming and queue updates can both call ensureNext. Removing an unchanged
  // MediaItem discards the media the native player has already buffered for it.
  if (!useSleep.getState().endTrack && want && nativeLen === cur + 2 && stagedTail === trackKey(want)) return;
  stagedTail = null;
  for (let k = nativeLen - 1; k > cur; k--) { pl.remove(k); touch(); }
  nativeLen = cur + 1;
  if (!want || useSleep.getState().endTrack) return;
  /* в плеер телефона кладём только подготовленный трек: кнопка «следующий» в шторке и на экране блокировки
     переключает плеер напрямую, мимо приложения — неподготовленный трек там зависал */
  if (isPrimed(want)) { stageNext(pl, want); touch(); return; }
  prime(want).then((ok) => { const st = usePlayer.getState(); if (ok && st.queue[base + nativeLen]?.id === want.id) ensureNext(); });
}

// A hardware transition may already be audible while its JS event is still in
// transit. Queue edits must first acknowledge it, never remove that live item.
function syncNativeTrack() {
  if (!pl || loading || !nativeLen) return;
  const nativeIndex = pl.currentIndex;
  const s = usePlayer.getState(), index = base + nativeIndex;
  if (nativeIndex < 0 || nativeIndex >= nativeLen || !s.queue[index] || index === s.index) return;
  touch();
  usePlayer.setState({ index, lastDir: index < s.index ? 'prev' : 'next' });
  onTrackStart();
}

async function jumpInner(i: number, dir: 'next' | 'prev', resume = true) {
  const seq = ++loadSeq;
  const t = usePlayer.getState().queue[i];
  if (!t) return;
  wantPlay = resume;
  usePlayer.setState({ index: i, lastDir: dir, playing: resume, error: null });
  useProgress.setState({ time: 0, duration: t.duration || 0 });
  /* следующий трек уже лежит в плеере и готов — просто переходим на него, без перезагрузки */
  const k = i - base;
  if (pl && !loading && k > 0 && k < nativeLen && isPrimed(t)) {
    log(`быстрый переход: ${k} «${t.title}»`);
    /* прошлые треки из плеера не удаляем: удаление во время перехода опустошало плеер и трек замирал */
    pl.skipTo(k); if(resume)pl.play();else pl.pause(); touch();
    mountedAt = Date.now();
    ensureNext(); watchdog(); onTrackStart();
    return;
  }
  if (!isPrimed(t)) {
    loading = true;
    silence(); usePlayer.setState({ buffering: true });
    const ok = await prime(t);
    if (seq !== loadSeq) return;
    if (!ok) { loading = false; wantPlay = false; usePlayer.setState({playing:false,buffering:false,error:'Не удалось загрузить трек'}); return; }
  }
  mount(i);
  onTrackStart();
}
async function load(queue: Track[], index: number, wave: boolean | 'track' | 'personal' | PlayerState['wave'] = false) {
  const seq = ++loadSeq;
  startup = { id: queue[index].id, at: Date.now() };
  loading = true; wantPlay = true;
  silence();
  usePlayer.setState(s => ({ session: s.session + 1, queue, wave: wave === true || typeof wave === 'string' ? { seed: queue[index], startIndex: index, kind: wave === 'personal' ? 'personal' : 'track' } : wave || null, continueQueue: true, index, lastDir: 'next', error: null, playing: true, buffering: true }));
  useProgress.setState({ time: 0, duration: queue[index]?.duration || 0 });
  const t0 = Date.now();
  log(`play: «${queue[index]?.title}» ${queue[index]?.id}, в очереди ${queue.length}, local=${!!localAudio(queue[index]?.id || '')}`);
  const ok = await prime(queue[index]);
  if (seq === loadSeq && !ok) { loading = false; wantPlay = false; usePlayer.setState({playing:false,buffering:false,error:'Не удалось загрузить трек'}); return; }
  log(`prime: ${Date.now() - t0} мс`);
  console.log(`[lull] prime ${queue[index]?.id} ${Date.now() - t0}ms`);
  if (seq !== loadSeq) return; // пока ждали, выбрали другой трек
  mount(index);
  onTrackStart();
}

export const player = {
  /** Commit the deck the listener actually browsed, without re-ranking it around the selected card. */
  async playWaveDeck(list: Track[], selected: Track, opts: { kind: 'track' | 'personal'; expected: { session: number; trackKey: string | null } }) {
    const seen = new Set<string>();
    const deck = list.filter(t => { const key = trackKey(t); if (!t.streamable || seen.has(key)) return false; seen.add(key); return true; });
    const start = deck.findIndex(t => trackKey(t) === trackKey(selected));
    if (start < 0) return false;
    const request = ++playRequest;
    await init();
    if (request !== playRequest) return false;
    syncNativeTrack();
    const s = usePlayer.getState(), cur = currentTrack(s);
    if (s.session !== opts.expected.session || (cur ? trackKey(cur) : null) !== opts.expected.trackKey) return false;
    if (start === 0 && cur && trackKey(cur) === trackKey(selected)) {
      player.startWave(deck, { newWave: true, kind: opts.kind, expected: opts.expected });
      return true;
    }
    // Explicit queue entries retain their priority and identity after the chosen card.
    const manual = s.queue.slice(s.index + 1).filter(t => t.queueEntryId);
    const manualKeys = new Set(manual.map(trackKey));
    const queue = [...deck.slice(0, start + 1), ...manual, ...deck.slice(start + 1).filter(t => !manualKeys.has(trackKey(t)))];
    usePlayer.setState({ shuffle: false });
    try { await load(queue, start, { seed: deck[0], startIndex: 0, kind: opts.kind }); return true; }
    catch (e) { report(e, 'player.playWaveDeck'); usePlayer.setState({ playing: false, buffering: false }); return false; }
  },
  /* Запуск трека из списка: остальное после него становится очередью */
  async play(list: Track[], startId?: string, opts: { shuffle?: boolean; wave?: boolean | 'track' | 'personal' } = {}) {
    const ok = list.filter((t) => t.streamable);
    if (!ok.length) return;
    const request = ++playRequest;
    await init();
    if (request !== playRequest) return;
    const s = usePlayer.getState();
    const cur = currentTrack(s);
    const sameQueue = ok.length === s.queue.length && ok.every((t, i) => trackKey(t) === trackKey(s.queue[i]));
    const sameOrigin = opts.wave ? s.wave?.kind === (opts.wave === 'personal' ? 'personal' : 'track') : !s.wave;
    if (startId && cur?.id === startId && sameQueue && sameOrigin && !s.error) return player.toggle();
    let start = Math.max(0, ok.findIndex((t) => t.id === startId));
    let q = ok;
    // Choosing a list/song starts that list in its displayed order. Shuffle is
    // explicit for this context, never inherited from an earlier album/radio.
    const shuf = opts.shuffle ?? false;
    if (shuf) {
      const first = startId ? ok[start] : ok[Math.floor(Math.random() * ok.length)];
      q = [first, ...shuffled(ok.filter((t) => t !== first))];
      start = 0;
    }
    usePlayer.setState({ shuffle: shuf });
    if (!shuf && pl && !loading && start === s.index + 1 && nativeLen === start - base + 1 &&
        stagedTail === trackKey(q[start]) && q.every((t, i) => s.queue[i] && trackKey(t) === trackKey(s.queue[i]))) {
      usePlayer.setState({ queue: q, wave: opts.wave ? { seed: q[start], startIndex: start, kind: opts.wave === 'personal' ? 'personal' : 'track' } : null });
      await jump(start, 'next');
      return;
    }
    try { await load(q, start, opts.wave); } catch (e) { report(e, 'player.play'); usePlayer.setState({ playing: false, buffering: false }); }
  },
  toggle() {
    unlockVolume();
    const p = engine();
    if (!currentTrack()) return;
    const state = usePlayer.getState();
    if (state.error) { void load(state.queue,state.index,state.wave).catch(e=>report(e,"player.retry")); return; }
    wantPlay = !usePlayer.getState().playing;
    usePlayer.setState({ playing: wantPlay });
    if (loading) return; // трек ещё готовится — включится сам, если не нажали паузу
    if (wantPlay) { p.play(); watchdog(); } else p.pause();
  },
  next() {
    const s = usePlayer.getState();
    if (!currentTrack(s)) return;
    noteSkip();
    if (s.index < s.queue.length - 1) jump(s.index + 1, 'next');
    else if (s.repeat === 'all' && s.queue.length) jump(s.wave?.startIndex ?? 0, 'next');
  },
  prev() {
    const s = usePlayer.getState();
    const p = engine();
    if (!currentTrack(s)) return;
    if (useProgress.getState().time > 3 || s.index <= (s.wave?.startIndex ?? 0)) { p.seekTo(0); useProgress.setState({ time: 0 }); return; }
    jump(s.index - 1, 'prev');
  },
  async resume(queue: Track[], index: number, position: number) {
    if (!queue[index]) return;
    await init();
    const seq = loadSeq + 1;
    await load(queue, index);
    if (seq === loadSeq) player.seek(Math.max(0, Math.min(position, queue[index].duration || position)));
  },
  seek(sec: number) { engine().seekTo(sec); useProgress.setState({ time: sec }); },
  skipTo(i: number) {
    const s = usePlayer.getState();
    if (i < 0 || i >= s.queue.length) return;
    if (i > s.index) noteSkip();
    jump(i, i < s.index ? 'prev' : 'next');
  },
  playNext(t: Track) {
    syncNativeTrack();
    const s = usePlayer.getState();
    if (!currentTrack(s)) { void player.play([t], t.id); return; }
    const entry = queueEntry(t);
    const q = s.queue.slice(); q.splice(s.index + 1, 0, entry);
    usePlayer.setState({ queue: q });
    ensureNext();
    return () => {
      const state = usePlayer.getState();
      const pos = state.queue.indexOf(entry);
      if (pos > state.index) player.removeAt(pos);
    };
  },
  addToQueue(t: Track) {
    syncNativeTrack();
    const s = usePlayer.getState();
    if (!currentTrack(s)) { void player.play([t], t.id); return; }
    const q = s.queue.slice();
    let position = s.index + 1;
    // Manual additions are FIFO and take priority over the album/radio tail.
    for (let i = position; i < q.length; i++) if (q[i].queueEntryId) position = i + 1;
    const entry = queueEntry(t);
    q.splice(position, 0, entry);
    usePlayer.setState({ queue: q });
    ensureNext();
    return () => {
      const state = usePlayer.getState(), index = state.queue.indexOf(entry);
      if (index > state.index) player.removeAt(index);
    };
  },
  removeAt(i: number) {
    syncNativeTrack();
    const s = usePlayer.getState();
    if (!Number.isInteger(i) || i <= s.index || i >= s.queue.length) return;
    const q = s.queue.slice(); q.splice(i, 1);
    usePlayer.setState({ queue: q });
    ensureNext();
  },
  /** Blocking a recommendation also removes its already prepared wave entries. */
  removeFromWave(track: Track) {
    syncNativeTrack();
    const s=usePlayer.getState(),cur=currentTrack(s);
    if(!s.wave||!cur)return;
    const q=[...s.queue.slice(0,s.index+1),...s.queue.slice(s.index+1).filter(t=>trackKey(t)!==trackKey(track))];
    usePlayer.setState({queue:q});ensureNext();
    if(trackKey(cur)===trackKey(track)){
      if(q[s.index+1])void jump(s.index+1,'next',s.playing);
      else {wantPlay=false;pl?.pause();usePlayer.setState({playing:false,buffering:false});}
    }
  },
  move(from: number, to: number) {
    syncNativeTrack();
    const s = usePlayer.getState();
    if (!Number.isInteger(from) || !Number.isInteger(to) || from <= s.index || to <= s.index || from >= s.queue.length || to >= s.queue.length || from === to) return;
    const q = s.queue.slice(); const [t] = q.splice(from, 1); q.splice(to, 0, t);
    usePlayer.setState({ queue: q });
    ensureNext();
  },
  /* Волна: если исходный трек уже играет, не перезапускаем его, а меняем всё, что дальше */
  startWave(list: Track[], opts: { newWave?: boolean; keepContext?: boolean; kind?: 'track' | 'personal'; expected?: { session: number; trackKey: string | null } } = {}) {
    syncNativeTrack();
    const s = usePlayer.getState();
    const cur = currentTrack(s);
    if (opts.expected && (s.session !== opts.expected.session || (cur ? trackKey(cur) : null) !== opts.expected.trackKey)) return false;
    if (cur && list[0] && trackKey(list[0]) === trackKey(cur)) {
      const manual = s.queue.slice(s.index + 1).filter(t => t.queueEntryId);
      const proposed = new Set(list.slice(1).map(t => (t as QueueTrack).queueEntryId));
      const missing = manual.filter(t => !proposed.has(t.queueEntryId));
      const missingKeys = new Set(missing.map(trackKey));
      const tail = list.slice(1).filter(t => (t as QueueTrack).queueEntryId || !missingKeys.has(trackKey(t)));
      // A merged wave may already contain the edited manual order. Preserve it;
      // prepend only entries absent from the newly generated recommendations.
      const wave = opts.keepContext ? s.wave : s.wave && !opts.newWave ? s.wave : { seed: cur, startIndex: s.index, kind: opts.kind ?? 'track' };
      usePlayer.setState({ queue: [...s.queue.slice(0, s.index + 1), ...missing, ...tail], wave, continueQueue: true, shuffle: false });
      // Hardware previous/repeat must not reopen the album that preceded this
      // wave. Rebase only when native history actually crosses the new boundary.
      if (wave && base < wave.startIndex && s.index === wave.startIndex) mount(s.index, useProgress.getState().time);
      ensureNext();
      if (!s.playing) player.toggle();
      return;
    }
    const manual = s.queue.slice(s.index + 1).filter(t => t.queueEntryId);
    const keys = new Set(manual.map(trackKey));
    const next = list.length ? [list[0], ...manual, ...list.slice(1).filter(t => !keys.has(trackKey(t)))] : list;
    return player.play(next, next[0]?.id, { shuffle: false, wave: opts.kind ?? 'track' });
  },
  clearUpcoming() {
    syncNativeTrack();
    const s = usePlayer.getState();
    usePlayer.setState({ queue: s.queue.slice(0, s.index + 1), continueQueue: false });
    ensureNext();
  },
  toggleShuffle() {
    const s = usePlayer.getState();
    const on = !s.shuffle;
    if (on && currentTrack(s)) {
      const head = s.queue.slice(0, s.index + 1), rest = shuffled(s.queue.slice(s.index + 1));
      usePlayer.setState({ shuffle: on, queue: [...head, ...rest] });
      ensureNext();
    } else usePlayer.setState({ shuffle: on });
  },
  cycleRepeat() {
    const r: Repeat = ({ off: 'all', all: 'one', one: 'off' } as const)[usePlayer.getState().repeat];
    engine().loop = r === 'one' ? 'single' : 'none'; // «по кругу» для всей очереди делаем сами в конце окна
    usePlayer.setState({ repeat: r });
  },
  /* переключить «поверх других приложений» на лету */
  async setMix(on: boolean) {
    useLibrary.getState().setSetting('mixAudio', on);
    ready = setAudioModeAsync(audioMode()).catch(() => {});
    await ready;
    log(`режим звука: ${audioMode().interruptionMode}`);
  },
  expand(v: boolean) { usePlayer.setState({ expanded: v && !!currentTrack() }); },
  stop() {
    flush();
    bufTrack = undefined;
    lastTs = 0;
    setSleep(null);
    playRequest++;
    loadSeq++; loading = false; wantPlay=false; if (dogTimer) clearTimeout(dogTimer); dogTimer=null;
    if (metaT) { clearTimeout(metaT); metaT = null; }
    if (pl) { pl.pause(); wipe(pl); nativeLen = 0; base = 0; try { pl.clearLockScreenControls(); } catch {} }
    lockActive = false;
    usePlayer.setState(s => ({ session: s.session + 1, queue: [], wave: null, index: -1, playing: false, buffering: false, error: null, expanded: false }));
  },
};

export const isWeb = Platform.OS === 'web';

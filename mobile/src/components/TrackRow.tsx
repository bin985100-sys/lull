import { useTheme } from '@/theme/state';
import { router, useNavigation } from 'expo-router';
import { memo, useCallback, useEffect, useRef } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { SwipeToQueue } from '@/ui/SwipeToQueue';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';

import type { Track } from '@/api/audius';
import { warm, warmSoon } from '@/api/lull';
import { currentTrack, player, usePlayer } from '@/player/player';
import { useLibrary } from '@/store/library';
import { artistKey, useTaste } from '@/store/taste';
import { downloaded, removeDownload } from '@/player/downloads';
import { saveTracks } from './MusicActions';
import { openWave } from './Wave';
import { F } from '@/theme/tokens';
import { Icon } from '@/ui/Icon';
import { Cover, haptic, T } from '@/ui/kit';
import { closeSheet, openSheet, openPopover, type MenuAnchor, toast } from '@/ui/overlay';
import { PlayPause } from '@/ui/PlayPause';
import { HeartButton } from '@/ui/HeartButton';

type Props = { track: Track; list: Track[]; num?: number; sub?: boolean; right?: 'play' | 'plus' | 'heart' | 'none'; playlistId?: string; noWarm?: boolean };

export const TrackRow = memo(function TrackRow({ track, list, num, sub, right = 'play', playlistId, noWarm }: Props) {
  const {colors:C}=useTheme();
  const navigation=useNavigation();
  const swipeUntil=useRef(0);
  const swipeState=useCallback((active:boolean)=>{swipeUntil.current=active?Infinity:Date.now()+250;},[]);
  const blocked=()=>!navigation.isFocused()||Date.now()<swipeUntil.current;
  const queue=useCallback(()=>{if(!navigation.isFocused())return;player.addToQueue(track);toast('Добавлено в очередь','queue');},[track,navigation]);
  const isCur = usePlayer((s) => currentTrack(s)?.id === track.id);
  const playing = usePlayer((s) => s.playing && currentTrack(s)?.id === track.id);
  const liked=useLibrary(s=>s.liked.some(t=>t.id===track.id));
  const lit = useSharedValue(0);
  const reduced=useReducedMotion();
  /* у первых трёх треков списка сервер заранее берёт ссылку на звук (в поиске — нет: каждая буква давала новые запросы) */
  useEffect(() => { const i = list.indexOf(track); if (!noWarm && i >= 0 && i < 3) warmSoon(track); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (isCur && !reduced) lit.set(withSequence(withTiming(1, { duration: 120 }), withTiming(0, { duration: 800 }))); else lit.set(0); }, [isCur, reduced, lit]);
  /* прозрачность пишем обычным числом: «6e-8» из конца анимации ронял приложение на новых Android */
  const bg = useAnimatedStyle(() => ({ backgroundColor: `rgba(255,255,255,${(Math.max(0, lit.get()) * 0.1).toFixed(3)})` }));
  const play = () => { if(blocked())return;haptic(); player.play(list, track.id); };
  const more = (anchor?:MenuAnchor) => { if(blocked())return;haptic(); openTrackActions(track, playlistId,anchor); };

  return (
    <SwipeToQueue onQueue={queue} onSwipeState={swipeState}><Animated.View style={[{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 74, borderRadius: 24, marginHorizontal: -8, paddingHorizontal: 8 }, bg]}>
      <Pressable onPress={play} onPressIn={noWarm?undefined:()=>warm([track],true)} onLongPress={e=>more({x:e.nativeEvent.pageX,y:e.nativeEvent.pageY})} delayLongPress={420} style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 }}
        accessibilityRole="button" accessibilityLabel={`${track.title}, ${track.artist}`} accessibilityHint="Двойное касание — слушать, удержание — меню трека, свайп вправо — добавить в очередь"
        accessibilityActions={[{ name: 'activate' }, { name: 'longpress', label: 'Меню трека' },{name:'addToQueue',label:'Добавить в очередь'}]}
        onAccessibilityAction={(e) => (e.nativeEvent.actionName==='addToQueue'?queue():e.nativeEvent.actionName === 'longpress' ? more() : play())}>
        {num ? <T v="sub" style={{ width: 24, fontSize: 16 }}>{num}</T> : <Cover uri={track.artwork} trackId={track.source==='yt'?track.id:undefined} size={52} radius={18} />}
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <T numberOfLines={1} style={{ color: isCur ? C.sky : C.tx, fontFamily: isCur ? F.bold : F.semi }}>{track.title}</T>
          {sub ? <T v="small" numberOfLines={1}>{track.artist}</T> : null}
        </View>
      </Pressable>
      {right === 'play' ? (
        <Pressable onPress={()=>{if(!blocked()){if(isCur)player.toggle();else play();}}} hitSlop={6} accessibilityRole="button" accessibilityLabel={playing ? 'Пауза' : `Слушать ${track.title}`} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}>
          <PlayPause playing={playing} size={26} />
        </Pressable>
      ) : right === 'plus' ? (
        <Pressable onPress={() => {if(!blocked())openSelectPlaylist(track);}} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Добавить ${track.title} в плейлист`} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="plus" size={26} />
        </Pressable>
      ) : right === 'heart' ? (
        <HeartButton liked={liked} size={24} onPress={()=>{if(!blocked())likeWithUndo(track);}} label={`${liked?'Убрать':'Добавить'} ${track.title} ${liked?'из любимых':'в любимые'}`}/>
      ) : null}
    </Animated.View></SwipeToQueue>
  );
});

export function likeWithUndo(t: Track) {
  const added = useLibrary.getState().toggleLike(t);
  haptic();
  if (added) toast('Добавлено в любимые', 'heartF');
  else toast('Убрано из любимых', 'heart', { label: 'Вернуть', fn: () => useLibrary.getState().toggleLike(t) });
}

function Item({ icon, label, onPress }: { icon: any; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}>
      <Icon name={icon} size={23} /><T style={{ fontSize: 14.5, flex: 1, paddingVertical: 10 }}>{label}</T>
    </Pressable>
  );
}

export function openTrackActions(t: Track, playlistId?: string,anchor?:MenuAnchor) {
  const render=()=><TrackActions t={t} playlistId={playlistId} />;
  if(anchor)openPopover(render,anchor);else openSheet(render);
}
function TrackActions({ t, playlistId }: { t: Track; playlistId?: string }) {

  const liked = useLibrary((s) => s.liked.some((x) => x.id === t.id));
  const go = (path: any) => { closeSheet(); usePlayer.setState({ expanded: false }); router.push(path); };
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 8 }}>
        <Cover uri={t.artwork} size={56} />
        <View style={{ flex: 1 }}><T v="h3" numberOfLines={1}>{t.title}</T><T v="small" numberOfLines={1}>{t.artist}</T></View>
      </View>
      <Item icon={liked ? 'heartF' : 'heart'} label={liked ? 'Убрать из любимых' : 'В любимые'} onPress={() => { closeSheet(); likeWithUndo(t); }} />
      <Item icon="waves" label="Волна по треку" onPress={() => openWave(t)} />
      <Item icon="plAdd" label="Добавить в плейлист" onPress={() => openSelectPlaylist(t)} />
      {Platform.OS !== 'web' && <Item icon="download" label={downloaded(t) ? 'Удалить загрузку' : 'Скачать для офлайна'} onPress={() => {
        closeSheet(); if (downloaded(t)) { void removeDownload(t).then(()=>toast('Загрузка удалена','check'),()=>toast('Не удалось удалить загрузку','download')); } else void saveTracks([t]);
      }}/>}
      <Item icon="playNext" label="Поставить следующим" onPress={() => { closeSheet(); const undo = player.playNext(t); toast(undo ? 'Заиграет следующим' : 'Воспроизведение началось', 'playNext', undo ? {label:'Отменить',fn:undo} : undefined); }} />
      <Item icon="queue" label="Добавить в очередь" onPress={() => { closeSheet(); player.addToQueue(t); toast('Добавлено в очередь', 'queue'); }} />
      {playlistId ? (
        <Item icon="minus" label="Убрать из плейлиста" onPress={() => {
          closeSheet();
          const pl = useLibrary.getState().playlists.find((p) => p.id === playlistId);
          if (!pl) return;
          const before = pl.tracks;
          useLibrary.getState().setPlaylistTracks(playlistId, before.filter((x) => x.id !== t.id));
          toast('Убрано из плейлиста', 'minus', { label: 'Вернуть', fn: () => useLibrary.getState().setPlaylistTracks(playlistId, before) });
        }} />
      ) : null}
      <Item icon="eraser" label="Больше не включать" onPress={() => { closeSheet(); useTaste.getState().hideTrack(t); player.removeFromWave(t); toast('Трек скрыт из волны и рекомендаций', 'check', { label: 'Вернуть', fn: () => useTaste.getState().unhideTrack(t.id) }); }} />
      <Item icon="userMinus" label="Не рекомендовать исполнителя" onPress={() => { closeSheet(); useTaste.getState().hideArtist(t); toast(`${t.artist.split(',')[0]} скрыт из рекомендаций`, 'check', { label: 'Вернуть', fn: () => useTaste.getState().unhideArtist(artistKey(t)) }); }} />
      {t.artistId ? <Item icon="user" label="Перейти к исполнителю" onPress={() => go({ pathname: '/artist/[id]', params: { id: t.artistId, s: t.source === 'yt' ? 'yt' : 'audius' } })} /> : null}
      {t.albumId ? <Item icon="disc" label="Перейти к альбому" onPress={() => go({ pathname: '/playlist/[id]', params: { id: t.albumId, s: 'yt', k: 'album' } })} /> : null}
    </View>
  );
}

export function openSelectPlaylist(t: Track) {
  openSheet(() => <SelectPlaylist t={t} />);
}
function SelectPlaylist({ t }: { t: Track }) {
  const {colors:C}=useTheme();
  const pls = useLibrary((s) => s.playlists);
  return (
    <View style={{ gap: 4 }}>
      <T v="h3" style={{ marginBottom: 6 }}>Добавить в плейлист</T>
      <Item icon="plus" label="Новый плейлист" onPress={() => { closeSheet(); usePlayer.setState({ expanded: false }); router.push({ pathname: '/new-playlist', params: { add: JSON.stringify(t) } }); }} />
      {pls.map((p) => {
        const has = p.tracks.some((x) => x.id === t.id);
        return (
          <Pressable key={p.id} accessibilityRole="checkbox" accessibilityState={{ checked: has }} onPress={() => {
            const added = useLibrary.getState().toggleInPlaylist(p.id, t); haptic();
            toast(added ? `Добавлено в «${p.name}»` : `Убрано из «${p.name}»`, added ? 'check' : 'minus');
          }} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60 }}>
            <Cover uri={p.tracks[0]?.artwork} size={48} />
            <T numberOfLines={1} style={{ flex: 1 }}>{p.name}</T>
            <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: has ? C.tx : C.s3 }}>
              <Icon name={has ? 'check' : 'plus'} size={20} color={has ? C.inverse : C.tx} />
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

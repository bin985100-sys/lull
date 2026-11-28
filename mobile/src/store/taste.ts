import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { Track } from '@/api/audius';
import {
  applyTasteChange, artistKey, DEFAULT_RECO, emptyTaste, monthKey, tasteData,
  type RecoSettings, type TasteBatch, type TasteChange, type TasteData, type TasteReply,
} from './taste-data';

export { artistKey, monthKey };
export type { ArtistStat, Balance, MonthStat, RecoSettings, TrackStat, WaveMode } from './taste-data';

type SyncState = {
  owner: string;
  generation: number;
  version: number;
  pending: TasteChange[];
  legacy?: TasteData;
  batch?: TasteBatch;
};
type Taste = TasteData & {
  accountSync?: SyncState;
  profileRevision: number;
  addListen(t: Track, secs: number): void;
  addPlay(t: Track): void;
  addSkip(t: Track): void;
  hideTrack(t: Track): void;
  hideArtist(t: Track): void;
  unhideTrack(id: string): void;
  unhideArtist(key: string): void;
  setReco<K extends keyof RecoSettings>(k: K, v: RecoSettings[K]): void;
  resetTaste(): void;
};

// New writer after a process restart. A persisted in-flight batch retains its
// original writer and sequence, even when a browser opens in another session.
const device = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
let sequence = 0;

export const useTaste = create<Taste>()(
  persist(
    (set, get) => {
      const change = (event: TasteChange) => set(state => ({
        ...applyTasteChange(tasteData(state), event),
        accountSync: state.accountSync && {
          ...state.accountSync,
          pending: event.kind === 'reset' ? [event] : [...state.accountSync.pending, event],
        },
      }));
      const activity = (kind: 'listen' | 'play' | 'skip', track: Track, secs = 0) => {
        const date = new Date();
        const day = monthKey(date) + '-' + String(date.getDate()).padStart(2, '0');
        change({ kind, track, secs, month: monthKey(date), day, at: date.getTime() });
      };
      return {
        ...emptyTaste(),
        profileRevision: 0,
        addListen: (track, secs) => { if (Number.isFinite(secs) && secs > 0) activity('listen', track, secs); },
        addPlay: track => activity('play', track),
        addSkip: track => { if (get().reco.useSkips) activity('skip', track); },
        hideTrack: t => change({ kind: 'track', id: t.id, value: { title: t.title, artist: t.artist } }),
        hideArtist: t => change({ kind: 'artist', id: artistKey(t), value: { name: t.artist.split(',')[0] } }),
        unhideTrack: id => change({ kind: 'track', id, value: null }),
        unhideArtist: id => change({ kind: 'artist', id, value: null }),
        setReco: (key, value) => change({ kind: 'reco', value: { [key]: value } }),
        resetTaste: () => change({ kind: 'reset' }),
      };
    },
    {
      name: 'lull.taste.v1', storage: createJSONStorage(() => AsyncStorage), version: 1,
      partialize: s => ({ ...tasteData(s), accountSync: s.accountSync }),
      merge: (stored, state) => {
        const saved = stored as Partial<Taste> | undefined;
        return { ...state, ...saved, reco: { ...DEFAULT_RECO, ...saved?.reco } };
      },
    }
  )
);

export function clearLocalTaste() {
  useTaste.setState(state => ({ ...emptyTaste(), accountSync: undefined, profileRevision: state.profileRevision + 1 }));
}

export function bindTasteAccount(owner: string, preserveLegacy: boolean) {
  const state = useTaste.getState();
  if (state.accountSync?.owner === owner) return;
  const local = tasteData(state);
  const hasLegacy = Object.keys(local.months).length || Object.keys(local.hiddenTracks).length || Object.keys(local.hiddenArtists).length ||
    Object.entries(DEFAULT_RECO).some(([key, value]) => local.reco[key as keyof RecoSettings] !== value);
  const legacy = preserveLegacy && !state.accountSync && hasLegacy ? local : undefined;
  useTaste.setState({
    ...(legacy ? {} : emptyTaste()),
    accountSync: { owner, generation: 0, version: -1, pending: [], legacy },
  });
}

export function tasteRequest(owner: string) {
  const sync = useTaste.getState().accountSync;
  if (!sync || sync.owner !== owner) return;
  if (sync.batch) return { version: sync.version, batch: sync.batch };
  if (!sync.pending.length && !sync.legacy) return { version: sync.version };
  const changes = sync.pending.slice(0, 128);
  const batch = { device, seq: ++sequence, generation: sync.generation, changes, legacy: sync.legacy };
  useTaste.setState({ accountSync: { ...sync, pending: sync.pending.slice(changes.length), batch, legacy: undefined } });
  return { version: sync.version, batch };
}

export function acceptTaste(owner: string, batch: TasteBatch | undefined, reply: TasteReply) {
  const state = useTaste.getState();
  const sync = state.accountSync;
  if (!sync || sync.owner !== owner || sync.batch !== batch) return;
  if (!reply.data) return;
  const pending = reply.generation !== sync.generation && !reply.accepted ? [] : sync.pending;
  useTaste.setState({
    ...pending.reduce(applyTasteChange, reply.data),
    profileRevision: state.profileRevision + Number(reply.version !== sync.version || !reply.accepted),
    accountSync: { owner, generation: reply.generation, version: reply.version, pending },
  });
}

/* ---------- выборки для карточек и подборок ---------- */
export function monthStats(mk = monthKey()) {
  const m = useTaste.getState().months[mk];
  if (!m) return null;
  const artists = Object.values(m.artists).sort((a, b) => b.secs - a.secs);
  const tracks = Object.values(m.tracks).sort((a, b) => b.plays - a.plays || b.secs - a.secs);
  return { secs: m.secs, artists, tracks, days: m.days };
}
export function prevMonthKey() {
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1);
  return monthKey(d);
}
const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const MONTHS_IN = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];
export const monthName = (d = new Date()) => MONTHS[d.getMonth()];
export const monthIn = (d = new Date()) => MONTHS_IN[d.getMonth()];
export function fmtListen(secs: number) {
  const m = Math.round(secs / 60);
  if (m < 60) return `${m} мин`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} ч ${r} мин` : `${h} ч`;
}

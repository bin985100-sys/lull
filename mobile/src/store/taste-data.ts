import type { Source, Track } from '@/api/audius';

export type ArtistStat = { key: string; id: string; name: string; source?: Source; secs: number; plays: number; first: number };
export type TrackStat = { track: Track; secs: number; plays: number; skips: number; last: number; skipTimes?: number[] };
export type MonthStat = { secs: number; artists: Record<string, ArtistStat>; tracks: Record<string, TrackStat>; days: Record<string, number> };
export type Balance = 0 | 1 | 2 | 3 | 4;
export type WaveMode = 'sound' | 'artist' | 'discover' | 'favorite' | 'calm' | 'energy';
export type RecoSettings = {
  balance: Balance; useSkips: boolean; noRepeatHours: 0 | 2 | 12 | 24 | 72;
  perArtist: 1 | 2 | 3 | 5; similarArtists: boolean; timeOfDay: boolean;
  waveMode: WaveMode; waveLength: 25 | 50 | 100;
};
export type TasteData = {
  months: Record<string, MonthStat>;
  artistSkips: Record<string, number>;
  hiddenTracks: Record<string, { title: string; artist: string }>;
  hiddenArtists: Record<string, { name: string }>;
  reco: RecoSettings;
};
export type TasteChange =
  | { kind: 'listen' | 'play' | 'skip'; track: Track; secs: number; month: string; day: string; at: number }
  | { kind: 'track'; id: string; value: TasteData['hiddenTracks'][string] | null }
  | { kind: 'artist'; id: string; value: TasteData['hiddenArtists'][string] | null }
  | { kind: 'reco'; value: Partial<RecoSettings> }
  | { kind: 'reset' };

export type TasteBatch = {
  device: string;
  seq: number;
  generation: number;
  changes: TasteChange[];
  legacy?: TasteData;
};
export type TasteReply = {
  version: number;
  generation: number;
  accepted: boolean;
  data?: TasteData;
};

export const monthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
export const artistKey = (t: Pick<Track, 'artistId' | 'artist'>) => t.artistId || 'n:' + t.artist.toLowerCase();
export const DEFAULT_RECO: RecoSettings = { balance: 2, useSkips: true, noRepeatHours: 2, perArtist: 2, similarArtists: true, timeOfDay: true, waveMode: 'sound', waveLength: 50 };
export const emptyTaste = (): TasteData => ({ months: {}, artistSkips: {}, hiddenTracks: {}, hiddenArtists: {}, reco: DEFAULT_RECO });
const emptyMonth = (): MonthStat => ({ secs: 0, artists: {}, tracks: {}, days: {} });

export function tasteData(state: TasteData): TasteData {
  const { months, artistSkips, hiddenTracks, hiddenArtists, reco } = state;
  return { months, artistSkips, hiddenTracks, hiddenArtists, reco };
}

export function applyTasteChange(state: TasteData, change: TasteChange): TasteData {
  switch (change.kind) {
    case 'reset': return emptyTaste();
    case 'reco': return { ...state, reco: { ...state.reco, ...change.value } };
    case 'track': {
      const hiddenTracks = { ...state.hiddenTracks };
      if (change.value) hiddenTracks[change.id] = change.value;
      else delete hiddenTracks[change.id];
      return { ...state, hiddenTracks };
    }
    case 'artist': {
      const hiddenArtists = { ...state.hiddenArtists };
      if (change.value) hiddenArtists[change.id] = change.value;
      else delete hiddenArtists[change.id];
      return { ...state, hiddenArtists };
    }
  }
  const { track, month, day, at } = change;
  const previous = state.months[month] || emptyMonth();
  const key = artistKey(track);
  const a = previous.artists[key] || { key, id: track.artistId, name: track.artist.split(',')[0], source: track.source, secs: 0, plays: 0, first: at };
  const tr = previous.tracks[track.id] || { track, secs: 0, plays: 0, skips: 0, last: 0 };
  const seconds = change.kind === 'listen' ? change.secs : 0;
  const plays = Number(change.kind === 'play');
  const nextTrack = { ...tr, secs: tr.secs + seconds, plays: tr.plays + plays };
  if (change.kind === 'skip') {
    nextTrack.skips++;
    nextTrack.skipTimes = [...(tr.skipTimes || []), at].sort((a, b) => a - b).slice(-8);
  } else nextTrack.last = Math.max(tr.last, at);
  const stats = {
    secs: previous.secs + seconds,
    artists: change.kind === 'skip' ? previous.artists : { ...previous.artists, [key]: { ...a, secs: a.secs + seconds, plays: a.plays + plays, first: Math.min(a.first, at) } },
    tracks: { ...previous.tracks, [track.id]: nextTrack },
    days: seconds ? { ...previous.days, [day]: (previous.days[day] || 0) + seconds } : previous.days,
  };
  return {
    ...state, months: { ...state.months, [month]: stats },
    artistSkips: change.kind === 'skip' ? { ...state.artistSkips, [key]: (state.artistSkips[key] || 0) + 1 } : state.artistSkips,
  };
}

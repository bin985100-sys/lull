import fs from 'node:fs';
import path from 'node:path';
import {
  applyTasteChange, DEFAULT_RECO, emptyTaste,
  type MonthStat, type TasteBatch, type TasteChange, type TasteData, type TasteReply,
} from '../mobile/src/store/taste-data';

type ProfileFile = {
  generation: number;
  version: number;
  writers: Record<string, number>;
  legacy: TasteData;
  data: TasteData;
  edited?: Record<string, true>;
};
const record = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const validKey = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 512 && !Object.hasOwn(Object.prototype, v);
const counter = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER;
const shortText = (v: unknown): v is string => typeof v === 'string' && v.length <= 512;
const validTrack = (t: unknown) => record(t) && validKey(t.id) && shortText(t.title) && shortText(t.artist) && shortText(t.artistId) && (!t.artistId || validKey(t.artistId));
const month = (v: unknown) => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const day = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const settings = {
  balance: [0, 1, 2, 3, 4], useSkips: [true, false], noRepeatHours: [0, 2, 12, 24, 72],
  perArtist: [1, 2, 3, 5], similarArtists: [true, false], timeOfDay: [true, false],
  waveMode: ['sound', 'artist', 'discover', 'favorite', 'calm', 'energy'], waveLength: [25, 50, 100],
};
const validSetting = (key: string, value: unknown) => Object.hasOwn(settings, key) && (settings[key as keyof typeof settings] as unknown[]).includes(value);
const entries = (v: unknown) => record(v) ? Object.entries(v).filter(([key]) => validKey(key)) : [];
const trackFeedback = (v: unknown) => record(v) && shortText(v.title) && shortText(v.artist);
const artistFeedback = (v: unknown) => record(v) && shortText(v.name);

function importLegacy(profile: ProfileFile, legacy: TasteData) {
  const edited = profile.edited || {};
  for (const [id, value] of Object.entries(legacy.hiddenTracks)) {
    if (!edited['track:' + id]) profile.data.hiddenTracks[id] ??= value;
  }
  for (const [id, value] of Object.entries(legacy.hiddenArtists)) {
    if (!edited['artist:' + id]) profile.data.hiddenArtists[id] ??= value;
  }
  const settings = Object.fromEntries(Object.entries(legacy.reco).filter(([key]) => {
    const name = key as keyof typeof DEFAULT_RECO;
    return !edited['reco:' + key] && profile.data.reco[name] === DEFAULT_RECO[name];
  }));
  profile.data.reco = { ...profile.data.reco, ...settings };
  profile.legacy = mergeCounts(legacy, profile.legacy, false);
}

function validChange(value: unknown): value is TasteChange {
  if (!record(value)) return false;
  const { kind, id, track, secs, at } = value;
  if (kind === 'reset') return true;
  if (kind === 'reco') return record(value.value) && Object.entries(value.value).every(([key, v]) => validSetting(key, v));
  if (kind === 'track' || kind === 'artist') return validKey(id) && (value.value === null || (kind === 'track' ? trackFeedback : artistFeedback)(value.value));
  return ['listen', 'play', 'skip'].includes(kind) && validTrack(track) && counter(secs) && secs <= 3600 && counter(at) &&
    month(value.month) && day(value.day) && value.day.startsWith(value.month + '-');
}

function readLegacy(input: unknown): TasteData {
  const v = record(input) ? input : {};
  const months = Object.fromEntries(entries(v.months).filter(([key, m]) => month(key) && record(m) && counter(m.secs)).map(([key, m]) => [key, {
    secs: m.secs,
    artists: Object.fromEntries(entries(m.artists).filter(([, a]) => record(a) && counter(a.secs) && counter(a.plays) && counter(a.first))),
    tracks: Object.fromEntries(entries(m.tracks).filter(([, t]) => record(t) && validTrack(t.track) && counter(t.secs) && counter(t.plays) && counter(t.skips) && counter(t.last)).map(([id, t]) => [id, { ...t, skipTimes: Array.isArray(t.skipTimes) ? t.skipTimes.filter(counter).slice(-8) : undefined }])),
    days: Object.fromEntries(entries(m.days).filter(([key, count]) => day(key) && counter(count))),
  }]));
  return {
    months, artistSkips: Object.fromEntries(entries(v.artistSkips).filter(([, count]) => counter(count))),
    hiddenTracks: Object.fromEntries(entries(v.hiddenTracks).filter(([, item]) => trackFeedback(item))),
    hiddenArtists: Object.fromEntries(entries(v.hiddenArtists).filter(([, item]) => artistFeedback(item))),
    reco: { ...DEFAULT_RECO, ...Object.fromEntries(entries(v.reco).filter(([key, value]) => validSetting(key, value))) },
  };
}

function mergeMap<T>(left: Record<string, T>, right: Record<string, T>, combine: (a: T, b: T) => T) {
  const merged = { ...left };
  for (const [key, value] of Object.entries(right)) merged[key] = Object.hasOwn(merged, key) ? combine(merged[key], value) : value;
  return merged;
}

function mergeCounts(left: TasteData, right: TasteData, sum: boolean): TasteData {
  const count = sum ? (a: number, b: number) => a + b : Math.max;
  return {
    ...right, artistSkips: mergeMap(left.artistSkips, right.artistSkips, count),
    months: mergeMap(left.months, right.months, (a, b): MonthStat => {
      const days = mergeMap(a.days, b.days, count);
      return {
        days, secs: Math.max(count(a.secs, b.secs), Object.values(days).reduce((total, seconds) => total + seconds, 0)),
        artists: mergeMap(a.artists, b.artists, (x, y) => ({ ...y, first: Math.min(x.first, y.first), secs: count(x.secs, y.secs), plays: count(x.plays, y.plays) })),
        tracks: mergeMap(a.tracks, b.tracks, (x, y) => ({
          ...(x.last > y.last ? x : y), last: Math.max(x.last, y.last), secs: count(x.secs, y.secs), plays: count(x.plays, y.plays), skips: count(x.skips, y.skips),
          skipTimes: [...new Set([...(x.skipTimes || []), ...(y.skipTimes || [])])].sort((a, b) => a - b).slice(-8),
        })),
      };
    }),
  };
}

/** The caller authenticates and chooses the account file before invoking this. */
export function syncTaste(file: string, request: { version?: unknown; batch?: TasteBatch }, oldSnapshot: unknown): TasteReply {
  const batch = request.batch;
  if (batch !== undefined && (!record(batch) || !/^[a-z0-9-]{12,80}$/.test(batch.device) ||
      !Number.isSafeInteger(batch.seq) || batch.seq < 1 || !Number.isSafeInteger(batch.generation) || batch.generation < 0 ||
      !Array.isArray(batch.changes) || batch.changes.length > 128 || !batch.changes.every(validChange))) {
    throw Object.assign(new Error('Некорректные данные профиля вкуса'), { status: 400 });
  }
  let profile: ProfileFile;
  if (fs.existsSync(file)) profile = JSON.parse(fs.readFileSync(file, 'utf8'));
  else {
    const baseline = readLegacy(oldSnapshot ?? batch?.legacy);
    profile = { generation: 0, version: 0, writers: {}, legacy: baseline, data: { ...baseline, months: {}, artistSkips: {}, hiddenTracks: { ...baseline.hiddenTracks }, hiddenArtists: { ...baseline.hiddenArtists } } };
  }
  let accepted = false;
  if (batch) {
    const seen = profile.writers[batch.device] || 0;
    if (batch.generation === profile.generation && batch.seq > seen) {
      if (batch.legacy && profile.generation === 0) importLegacy(profile, readLegacy(batch.legacy));
      for (const change of batch.changes) {
        if (change.kind === 'reset') {
          profile.generation++;
          profile.legacy = emptyTaste();
          profile.writers = {};
          profile.edited = undefined;
        }
        if (profile.generation === 0 && (change.kind === 'track' || change.kind === 'artist' || change.kind === 'reco')) {
          const edited = profile.edited ??= {};
          if (change.kind === 'reco') for (const key of Object.keys(change.value)) edited['reco:' + key] = true;
          else edited[change.kind + ':' + change.id] = true;
        }
        profile.data = applyTasteChange(profile.data, change);
      }
      profile.version++;
      profile.writers[batch.device] = batch.seq;
      const raw = JSON.stringify(profile);
      if (Buffer.byteLength(raw) > 16 * 1024 * 1024) throw Object.assign(new Error('Профиль вкуса слишком большой'), { status: 413 });
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', raw, { mode: 0o600 });
      fs.renameSync(file + '.tmp', file);
      accepted = true;
    } else accepted = batch.seq <= seen;
  }
  return {
    version: profile.version, generation: profile.generation, accepted,
    data: batch || request.version !== profile.version ? mergeCounts(profile.legacy, profile.data, true) : undefined,
  };
}

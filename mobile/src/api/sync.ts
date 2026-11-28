/* Синхронизация с аккаунтом: любимые треки, плейлисты, исполнители, история, статистика и настройки.
   Снимок хранится на сервере Lull.

   Правила (из них и тесты в scripts/sync.test.mjs):
   1. При входе сервер — главный. Есть данные на сервере → берём их, нет → это новый аккаунт: чистый лист и выбор артистов.
   2. Данные на телефоне помечены владельцем (userId). Вошёл другой человек — чужое стираем до загрузки.
   3. Пока библиотека аккаунта не загрузилась хотя бы раз, на сервер ничего не отправляем —
      иначе пустой телефон мог перезаписать чужую или свою же библиотеку.
   4. После загрузки: кто новее — тот и прав, изменения уходят на сервер через несколько секунд. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';

import { useLibrary } from '@/store/library';
import { acceptTaste, bindTasteAccount, clearLocalTaste, tasteRequest, useTaste } from '@/store/taste';
import { tasteData, type TasteReply } from '@/store/taste-data';
import { useConnectivity } from '@/store/connectivity';
import { log } from '@/ui/Crash';
import { LULL_API } from './lull';

const META = 'lull.sync.v1';
const LIB_KEYS = ['onboarded', 'favArtists', 'liked', 'savedPlaylists', 'playlists', 'history', 'recentSearches', 'settings'] as const;

/* changedAt — когда менялись данные на телефоне; owner — чьи это данные; confirmed — библиотека owner уже загружена с сервера */
let changedAt = 0;
let owner: string | undefined;
let confirmed = false;
let metaLoad: Promise<void> | undefined;
let applying = false;
let started = false;
let pushT: ReturnType<typeof setTimeout> | null = null;
let tasteT: ReturnType<typeof setTimeout> | null = null;
let tasteFlight: Promise<void> | null = null;

const token = () => useLibrary.getState().account.token;
const uid = () => useLibrary.getState().account.userId;
const saveMeta = () => AsyncStorage.setItem(META, JSON.stringify({ changedAt, owner, confirmed })).catch(() => {});
function loadMeta() {
  return metaLoad ??= AsyncStorage.getItem(META).then(value => {
    const m = JSON.parse(value || '{}');
    changedAt = m.changedAt || 0;
    owner = m.owner;
    confirmed = !!m.confirmed;
  }).catch(() => {});
}

function snapshot() {
  const l = useLibrary.getState();
  const lib = Object.fromEntries(LIB_KEYS.map((k) => [k, k === 'history' ? l.history.slice(0, 300) : l[k]]));
  return { lib };
}
function quietly(f: () => void) { applying = true; try { f(); } finally { applying = false; } }
function apply(data: any) {
  if (!data) return;
  quietly(() => {
    if (data.lib) useLibrary.setState(Object.fromEntries(LIB_KEYS.filter((k) => k in data.lib).map((k) => [k, data.lib[k]])) as any);
  });
}
/* чистый лист: как у только что установленного приложения (настройки звука оставляем — это про телефон) */
function resetLocal() {
  quietly(() => {
    useLibrary.setState({ onboarded: false, favArtists: [], liked: [], savedPlaylists: [], playlists: [], history: [], recentSearches: [] } as any);
    clearLocalTaste();
  });
  changedAt = 0;
}
const hasData = () => { const l = useLibrary.getState(); return l.onboarded || l.liked.length > 0 || l.playlists.length > 0 || l.favArtists.length > 0; };

async function call(body: object, session = token()) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const r = await fetch(`${LULL_API}/api/auth/sync`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: session, ...body }), signal: controller.signal });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `sync ${r.status}`);
    return j;
  } finally { clearTimeout(timer); }
}

function scheduleTaste() {
  if (tasteT || !confirmed || owner !== uid() || !token()) return;
  tasteT = setTimeout(() => { tasteT = null; void syncTaste(); }, 8000);
}

function syncTaste(): Promise<void> {
  if (tasteFlight) return tasteFlight;
  const me = uid(), session = token();
  if (!me || !session || owner !== me || !confirmed) return Promise.resolve();
  const request = tasteRequest(me);
  if (!request) return Promise.resolve();
  tasteFlight = call({ op: 'taste', ...request }, session).then((reply: TasteReply) => {
    if (uid() !== me || token() !== session || owner !== me) return;
    if (!Number.isSafeInteger(reply.version) || !Number.isSafeInteger(reply.generation)) throw new Error('Сервер ещё не поддерживает профиль вкуса');
    quietly(() => acceptTaste(me, request.batch, reply));
    if (useTaste.getState().accountSync?.pending.length) scheduleTaste();
  }).catch(e => log(`синхронизация вкуса: ${e.message}`)).finally(() => { tasteFlight = null; });
  return tasteFlight;
}

export async function push() {
  const session = token(), me = uid();
  await syncTaste();
  if (!session || token() !== session || uid() !== me || !changedAt || !confirmed || owner !== me) return;
  try { const r = await call({ op: 'put', at: changedAt, data: snapshot() }, session); log(`синхронизация: отправлено (${r.ok ? 'ok' : 'на сервере новее'})`); if (!r.ok && token() === session) await pull(); }
  catch (e) { log(`синхронизация: не отправилось — ${(e as Error).message}`); }
}

/* Первая загрузка библиотеки аккаунта на этом телефоне. 'ok' — загрузили (или это новый аккаунт), 'error' — нет связи */
let loginFlight: Promise<'ok' | 'error'> | null = null;
export function loadAccount(): Promise<'ok' | 'error'> {
  if (!loginFlight) loginFlight = doLoadAccount().finally(() => { loginFlight = null; });
  return loginFlight;
}
async function doLoadAccount(): Promise<'ok' | 'error'> {
  await Promise.all([hydrated(useLibrary), hydrated(useTaste)]);
  await loadMeta();
  const me = uid(), session = token();
  if (!session || !me) return 'error';
  /* данные на телефоне без владельца — со старой версии без синхронизации, считаем их своими */
  const mine = owner === me || owner === undefined;
  if (!mine) { log(`синхронизация: на телефоне чужие данные (${owner ?? 'нет'}), очищаю`); resetLocal(); }
  if (owner !== me) { owner = me; confirmed = false; saveMeta(); }
  const savedProfile = await AsyncStorage.getItem(META + '.taste.' + me).catch(() => null);
  if (uid() !== me || token() !== session) return 'error';
  if (savedProfile && !useTaste.getState().accountSync) {
    try {
      const stored = JSON.parse(savedProfile);
      if (stored.accountSync?.owner === me) quietly(() => useTaste.setState(stored));
    } catch { /* An unreadable local backup cannot replace the account profile. */ }
  }
  quietly(() => bindTasteAccount(me, mine));
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await call({ op: 'get' }, session);
      if (uid() !== me || token() !== session || owner !== me) return 'error';
      if (r.at > 0 && !(mine && confirmed && changedAt > r.at)) {
        apply(r.data); changedAt = r.at;
        log('синхронизация: библиотека аккаунта загружена');
      } else if (!r.at && !mine) {
        log('синхронизация: новый аккаунт');
      }
      confirmed = true; saveMeta();
      await syncTaste();
      if (uid() !== me || token() !== session || owner !== me) return 'error';
      if (savedProfile) void AsyncStorage.removeItem(META + '.taste.' + me).catch(() => {});
      /* на телефоне своё и новее (или на сервере пусто, а у нас уже есть) — отправляем */
      if (mine && hasData() && changedAt === 0) changedAt = Date.now();
      if (mine && changedAt > (r.at || 0)) await push();
      return 'ok';
    } catch (e) {
      log(`синхронизация: загрузка не удалась (${attempt + 1}/3) — ${(e as Error).message}`);
      await new Promise((res) => setTimeout(res, 1200 * (attempt + 1)));
    }
  }
  return 'error';
}

/* Обычная сверка (запуск, возврат в приложение) */
export async function pull() {
  const session = token(), me = uid();
  if (!session || !me) return;
  await loadMeta();
  if (!confirmed || owner !== uid()) { await loadAccount(); return; }
  if (useTaste.getState().accountSync?.owner !== me) { await loadAccount(); return; }
  const taste = syncTaste();
  try {
    const r = await call({ op: 'get' }, session);
    if (uid() !== me || token() !== session || owner !== me) return;
    if (r.at && r.at > changedAt) { apply(r.data); changedAt = r.at; saveMeta(); log('синхронизация: данные с сервера'); }
    else if (changedAt > (r.at || 0)) await push();
  } catch (e) { log(`синхронизация: не получилось — ${(e as Error).message}`); }
  await taste;
}

const hydrated = (st: any) => new Promise<void>((res) => { if (st.persist?.hasHydrated?.()) res(); else st.persist?.onFinishHydration?.(() => res()); });

function changed() {
  if (applying) return;
  changedAt = Date.now(); saveMeta();
  if (pushT) clearTimeout(pushT);
  pushT = setTimeout(() => { pushT = null; push(); }, 4000);
}

/* Запуск: ждём, пока данные телефона загрузятся, сверяемся с сервером и только потом следим за изменениями */
export async function startSync() {
  if (started) return;
  started = true;
  await Promise.all([hydrated(useLibrary), hydrated(useTaste)]);
  await loadMeta();
  useLibrary.subscribe((s: any, p: any) => { if (LIB_KEYS.some((k) => s[k] !== p[k])) changed(); });
  useTaste.subscribe((s, p) => { if (!applying && s.accountSync?.pending !== p.accountSync?.pending && s.accountSync?.pending.length) scheduleTaste(); });
  AppState.addEventListener('change', (st) => {
    if (st === 'active') void pull();
    else {
      if (pushT) { clearTimeout(pushT); pushT = null; void push(); }
      if (tasteT) { clearTimeout(tasteT); tasteT = null; void syncTaste(); }
    }
  });
  useConnectivity.subscribe((s, p) => { if (s.epoch !== p.epoch) void pull(); });
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void pull();
    else void syncTaste();
  });
  setInterval(() => {
    if (AppState.currentState !== 'background' && (typeof document === 'undefined' || document.visibilityState === 'visible')) void syncTaste();
  }, 30000);
  await pull();
}

/* Выход: сначала отправляем последние изменения, потом очищаем телефон — у следующего аккаунта будет своя библиотека */
export async function signOutSync() {
  if (pushT) { clearTimeout(pushT); pushT = null; }
  if (tasteT) { clearTimeout(tasteT); tasteT = null; }
  await Promise.race([push(), new Promise((r) => setTimeout(r, 5000))]);
  const taste = useTaste.getState(), accountSync = taste.accountSync;
  if (accountSync && (accountSync.batch || accountSync.pending.length || accountSync.legacy)) {
    await AsyncStorage.setItem(META + '.taste.' + accountSync.owner, JSON.stringify({ ...tasteData(taste), accountSync })).catch(() => {});
  }
  resetLocal();
  owner = undefined; confirmed = false; saveMeta();
}

/* для тестов */
export const _syncState = () => ({ changedAt, owner, confirmed });
export function _resetForTests() { changedAt = 0; owner = undefined; confirmed = false; metaLoad = undefined; started = false; loginFlight = null; if (pushT) clearTimeout(pushT); pushT = null; if (tasteT) clearTimeout(tasteT); tasteT = null; }

/* Аккаунт удалён: на сервер больше ничего не шлём, телефон очищаем */
export function forgetAccount() {
  if (pushT) { clearTimeout(pushT); pushT = null; }
  if (tasteT) { clearTimeout(tasteT); tasteT = null; }
  if (uid()) void AsyncStorage.removeItem(META + '.taste.' + uid()).catch(() => {});
  resetLocal();
  owner = undefined; confirmed = false; saveMeta();
}

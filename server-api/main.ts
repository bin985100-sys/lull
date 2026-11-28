/**
 * Lull API — каталог для веб-версии и телефона: главная, поиск, артисты, альбомы, плейлисты, «далее», тексты, обложки.
 * Тот же код, что и в десктопном приложении (electron/yt.ts, lyrics.ts), без Electron.
 * Слушает 127.0.0.1:8787; наружу его отдаёт Python-часть Lull Relay по /api/*.
 */
import './proxy';
import { alternativeHint, alternatives, rememberTracks, recordingHints } from './alternative';
import dns from 'node:dns';
import http from 'node:http';
import fs from 'node:fs';
import { album, artist, charts, home, homeChips, playlist, search, setAuth, suggest, suggestRich, upNext } from '../electron/yt';
import { storeGet, storeSet } from '../electron/store';
import { SearchPrefixes } from './search-prefix';
import {publicCharts,refreshCharts} from './charts';
import { lyrics } from '../electron/lyrics';
import type { Track } from '../shared/types';
import { matchFile, importStatus, startImport } from './importer';
import { diagClients, fastStream, markBad, warmStream, streamState } from './stream';
import { playback, authEnabled, deleteAccount, googleCallback, googleGo, logout, me, page, poll, runBot, start, tgPhoto, ytLibrary, ytLinkStart, ytPlaylist, ytUnlink, syncGet, syncPut, syncAccountTaste } from './auth';

const PORT = Number(process.env.LULL_API_PORT || 8787);
/* Ссылка на звук YouTube привязана к адресу, с которого её получили; звук сервер качает по IPv4 — значит и просим по IPv4 */
dns.setDefaultResultOrder('ipv4first');
/* Аккаунт YouTube сервера (файл cookies, тот же, что у звуковой части): с ним YouTube не спрашивает «вы бот»
   и быстрый способ получения звука снова работает. Файл кладёт владелец сервера, в репозитории его нет. */
const COOKIES = process.env.LULL_YT_COOKIES || '/var/lib/lull-relay/yt-cookies.txt';
export function cookieHeader(netscape: string): string {
  const out = new Map<string, string>();
  for (const line of netscape.split(/\r?\n/)) {
    const raw = line.startsWith('#HttpOnly_') ? line.slice(10) : line;
    if (!raw || raw.startsWith('#')) continue;
    const f = raw.split('\t');
    if (f.length < 7 || !/(^|\.)youtube\.com$/.test(f[0])) continue;
    out.set(f[5], f[6].trim());
  }
  return [...out].map(([k, v]) => `${k}=${v}`).join('; ');
}
try {
  if (process.env.LULL_YT_USE_COOKIES === '1' && fs.existsSync(COOKIES)) {
    const c = cookieHeader(fs.readFileSync(COOKIES, 'utf8'));
    if (c) { await setAuth(c); console.log(`[api] аккаунт YouTube подключён (${c.split('; ').length} cookies)`); }
  }
} catch (e) { console.warn(`[api] cookies YouTube не подключились: ${(e as Error).message}`); }
/* Телефонам нужен AAC (m4a) — он играет везде и начинается быстрее */
storeSet('settings', { ...(storeGet<Record<string, unknown>>('settings') ?? {}), quality: 'aac' });
const cache = new Map<string, { t: number; body: string }>();
let cacheBytes = 0;
function cacheResponse(key: string, body: string) {
  const previous=cache.get(key);
  if(previous) {cacheBytes-=previous.body.length*2;cache.delete(key);}
  if(body.length*2 > 16*1024*1024)return;
  cache.set(key,{t:Date.now(),body});cacheBytes+=body.length*2;
  while(cacheBytes>16*1024*1024 || cache.size>5000) {
    const oldest=cache.keys().next().value!;
    cacheBytes-=cache.get(oldest)!.body.length*2;cache.delete(oldest);
  }
}
const prefixes = new SearchPrefixes(storeGet<Track[]>('catalog-search-prefixes') ?? []);
rememberTracks(storeGet('catalog-recordings-v1') ?? []);
rememberTracks(prefixes.snapshot());
const TTL: Record<string, number> = { home: 10, chips: 60, charts: 30, search: 10, suggest: 30, 'suggest-rich': 30, album: 60, playlist: 15, artist: 30, upnext: 30, lyrics: 24 * 60 };

async function route(name: string, arg: string, q: URLSearchParams, body: string): Promise<unknown> {
  switch (name) {
    case 'home': return home(q.get('chip') || undefined);
    case 'chips': return homeChips();
    case 'charts': return publicCharts();
    case 'search': {
      const query=q.get('q') ?? '', filter=(q.get('f') as any) || 'all';
      const result=await search(query,filter);
      // Learn the provider's main recording, rather than every low-ranked hit.
      if(result.top?.track) {
        prefixes.learn([result.top.track]);
        storeSet('catalog-search-prefixes',prefixes.snapshot());
      }
      return {...result, completions:filter==='all' || filter==='songs' ? prefixes.complete(query,result) : []};
    }
    case 'suggest': return suggest(q.get('q') ?? '');
    case 'suggest-rich': return suggestRich(q.get('q') ?? '');
    case 'album': return album(arg);
    case 'playlist': return playlist(arg);
    case 'artist': return artist(arg);
    case 'upnext': return upNext(arg);
    case 'lyrics': return lyrics(JSON.parse(body) as Track);
    default: throw Object.assign(new Error('not found'), { status: 404 });
  }
}

async function image(u: string, res: http.ServerResponse) {
  if (!/^https:\/\/([a-z0-9-]+\.)*(ytimg\.com|ggpht\.com|googleusercontent\.com|sndcdn\.com)\//.test(u)) {
    res.writeHead(400).end();
    return;
  }
  let r = await fetch(u,{signal:AbortSignal.timeout(8000)});
  if(!r.ok && /=(?:w\d+|s\d+)/.test(u)){await r.body?.cancel();r=await fetch(u.replace(/=(?:w\d+|s\d+).*$/,'=s256'),{signal:AbortSignal.timeout(8000)});}
  if(!r.ok || !r.headers.get('content-type')?.startsWith('image/')){await r.body?.cancel();res.writeHead(r.ok ? 502 : r.status,{'Cache-Control':'no-store'}).end();return;}
  res.writeHead(200, { 'Content-Type': r.headers.get('content-type') ?? 'image/jpeg', 'Cache-Control': 'public, max-age=86400' });
  res.end(Buffer.from(await r.arrayBuffer()));
}

const json = (res: http.ServerResponse, v: unknown, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(v));
const html = (res: http.ServerResponse, v: string) => res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(v);

async function auth(rest: string[], q: URLSearchParams, body: string, res: http.ServerResponse) {
  const b = body ? (JSON.parse(body) as Record<string, any>) : {};
  switch (rest[0]) {
    case 'config': return json(res, authEnabled());
    case 'start': return json(res, await start(b.provider ?? q.get('provider') ?? ''));
    case 'poll': return json(res, poll(q.get('nonce') ?? ''));
    case 'me': return json(res, me(b.token ?? ''));
    case 'logout': return json(res, logout(b.token ?? ''));
    case 'delete': return json(res, deleteAccount(b.token ?? ''));
    case 'back': return html(res, page('Готово', 'Ты вошёл в Lull. Возвращаемся в приложение…', q.get('nonce') ?? undefined));
    case 'playback': return json(res, playback(b.token || '', b.op === 'put' ? b.data : undefined));
    case 'sync':
      if (b.op === 'taste') return json(res, syncAccountTaste(b.token ?? '', b));
      return json(res, b.op === 'put' ? syncPut(b.token ?? '', Number(b.at) || 0, b.data) : syncGet(b.token ?? ''));
    case 'yt': {
      const tok = b.token ?? '';
      if (rest[1] === 'start') return json(res, ytLinkStart(tok));
      if (rest[1] === 'library') return json(res, await ytLibrary(tok));
      if (rest[1] === 'playlist') return json(res, await ytPlaylist(tok, b.id ?? ''));
      if (rest[1] === 'unlink') return json(res, ytUnlink(tok));
      return json(res, { error: 'not found' }, 404);
    }
    case 'google': return html(res, rest[1] === 'callback' ? await googleCallback(q) : googleGo(q.get('nonce') ?? ''));
    case 'tgphoto': {
      const f = await tgPhoto(decodeURIComponent(rest.slice(1).join('/')));
      if (!f) return void res.writeHead(404).end();
      return void res.writeHead(200, { 'Content-Type': f.type, 'Cache-Control': 'public, max-age=86400' }).end(f.body);
    }
    default: return json(res, { error: 'not found' }, 404);
  }
}

runBot();
const crashes: { at: string; device: string; text: string }[] = [];

http
  .createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const [, api, name, ...rest] = url.pathname.split('/');
    /* Внутреннее: ссылка на звук тем же способом, что в десктопе (клиент YouTube для VR/TV, ~1 с вместо 6–12 у yt-dlp).
       Снаружи недоступно: Python-часть отдаёт наружу только /api/*. */
    if (api === 'internal' && name === 'stream') {
      const t0 = Date.now();
      try {
        if (url.searchParams.has('alternatives')) {
          const id=String(rest[0]);
          const ids=await alternatives(id);
          storeSet('catalog-recordings-v1', recordingHints());
          return json(res,url.searchParams.has('details') ? {ids,track:alternativeHint(id)} : {ids});
        }
        if (url.searchParams.has('state')) return json(res, streamState());
        const vid = String(rest[0] || '').slice(0, 20);
        if (url.searchParams.get('diag')) return json(res, await diagClients(vid));
        if (url.searchParams.get('bad')) { markBad(url.searchParams.get('bad')!); return json(res, { ok: true }); }
        const binary = req.headers.accept === 'application/vnd.lull.prepared-audio';
        const {prefix, ...meta} = await fastStream(vid, binary);
        if (!binary || !prefix) return json(res, meta);
        const metadata = Buffer.from(JSON.stringify(meta));
        const header = Buffer.alloc(4);
        header.writeUInt32BE(metadata.length);
        res.writeHead(200, {'Content-Type':'application/vnd.lull.prepared-audio','Content-Length':4 + metadata.length + prefix.length});
        res.write(header);
        res.write(metadata);
        res.end(prefix);
        return;
      } catch (e) {
        return json(res, { error: (e as Error).message, ms: Date.now() - t0 }, 502);
      }
    }
    if (api !== 'api') return void res.writeHead(404).end();
    try {
      if (name === 'img') return void (await image(url.searchParams.get('u') ?? '', res));
      if(name==='artist-photo') {
        const id=String(rest[0] || '');
        if(!/^UC[\w-]{22}$/.test(id)){res.writeHead(404,{'Cache-Control':'no-store'}).end();return;}
        const page=await artist(id);
        if(!page.thumb){res.writeHead(404,{'Cache-Control':'no-store'}).end();return;}
        return void await image(page.thumb,res);
      }
      if (name === 'health') {const state=streamState();return json(res,{ok:true,audioReady:state.ready&&state.tokenReady});}
      let body = '';
      for await (const c of req) body += c;
      if (name === 'auth') return void (await auth(rest, url.searchParams, body, res));
      if (name === 'crash') {
        /* отчёты о вылетах приложения: без личных данных, только текст ошибки и модель телефона */
        if (req.method === 'POST') { try { const b = JSON.parse(body); crashes.unshift({ at: new Date().toISOString(), device: String(b.device || '').slice(0, 120), text: String(b.text || '').slice(0, 9000) }); crashes.length = Math.min(crashes.length, 30); } catch {} return json(res, { ok: true }); }
        return json(res, crashes.slice(0, Number(url.searchParams.get('n')) || 5));
      }
      if (name === 'import' && rest[0] === 'file' && req.method === 'POST') return json(res,await matchFile(JSON.parse(body).tracks));
      if (name === 'import') return json(res, rest[0] ? importStatus(rest[0]) : startImport((body ? JSON.parse(body).url : url.searchParams.get('url')) ?? ''));
      const key = `${url.pathname}?${url.searchParams}#${body}`;
      const ttl = (TTL[name] ?? 0) * 60_000;
      const hit = cache.get(key);
      let out: string;
      if (hit && Date.now() - hit.t < ttl) out = hit.body;
      else {
        const result = await route(name, decodeURIComponent(rest.join('/')), url.searchParams, body);
        rememberTracks(result);
        storeSet('catalog-recordings-v1', recordingHints());
        out = JSON.stringify(result);
        if (ttl) {
          cacheResponse(key,out);
        }
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': ttl ? `public, max-age=${Math.min(ttl / 1000, 600)}` : 'no-store' });
      res.end(out);
    } catch (e) {
      const status = (e as { status?: number }).status ?? 500;
      console.warn(`[api] ${url.pathname}: ${(e as Error).message}`);
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: (e as Error).message }));
    }
  })
  .listen(PORT, '127.0.0.1', () => { console.log(`[api] Lull API на 127.0.0.1:${PORT}`); warmStream(); if(!process.env.LULL_API_REGION_ONLY)void refreshCharts().catch(e=>console.warn('[charts]',e.message)); });

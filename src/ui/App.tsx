import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, Check, ChevronDown, Crown, Disc3, Drum, Filter, Flame, FolderPlus, Guitar, Headphones, Heart, Home, ImagePlus, Library, ListMusic, ListOrdered, Lock, LogOut, Mic, Moon, Music2, Palette, Pause, Pencil, Piano, Play, Plus, Radio, Repeat, Repeat1, Search, Shuffle, SkipBack, SkipForward, Sparkles, Star, Sun, Trash2, Upload, RefreshCw, Volume2, VolumeX, Waves, X, Zap } from 'lucide-react';
import VibeLogoMark from './VibeLogoMark';

type Track = { id: string; key?: string; title: string; artist: string; audio_url: string; stream_url?: string | null; artwork_url: string | null; album?: string | null; created_at: string; folder: string; size?: number | null; broken?: boolean; genre?: string | null; artwork_source?: string | null; artwork_check_v?: number | null };
type CoverChoice = { kind: 'icon'; icon: string; hue: number } | { kind: 'image'; url: string };
type Playlist = { id: string; name: string; created_at: string; is_default: number; is_album?: number; track_ids: string[]; track_count?: number; cover?: CoverChoice | null };
const BUILD_TAG = 'v2027.01.01.1';
const GENRE_ICONS: Record<string, typeof Music2> = { Orchestra: AudioLines, Dangdut: Drum, Pop: Mic, Rock: Guitar, 'Pop Rock': Guitar, Metal: Zap, Jazz: Piano, Classical: Piano, EDM: Disc3, 'Hip-Hop': Headphones, Anime: Sparkles, Instrumental: Waves, Lainnya: ListMusic };
const GENRE_PRESETS = ['Orchestra','Dangdut','Pop','Rock','Pop Rock','Metal','Jazz','Classical','EDM','Hip-Hop','Anime','Instrumental','Lainnya'];
function GenreIcon({ genre, size = 13 }: { genre?: string | null; size?: number }) {
  const key = genre ? Object.keys(GENRE_ICONS).find((g) => g.toLowerCase() === genre.trim().toLowerCase()) : undefined;
  const Icon = (key && GENRE_ICONS[key]) || Music2;
  return <Icon size={size} aria-hidden="true" />;
}
const realArtist = (artist?: string | null) => {
  const a = (artist || '').trim();
  return /^(unknown artist|unknown|music|orchestra music)$/i.test(a) ? '' : a;
};
const shuffled = <T,>(list: T[]) => { const a=[...list]; for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]];} return a; };
const LIBRARY_CACHE_KEY = 'vibemusic_tracks_cache_v1';
const stamp = (s: number) => Number.isFinite(s) && s > 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00';
const audioErrorMessage = (code?: number) => code === 1 ? 'Pemutaran dibatalkan.' : code === 2 ? 'Koneksi audio terputus. Coba lagi.' : code === 3 ? 'Format audio tidak bisa didekode browser ini.' : code === 4 ? 'Sumber audio tidak didukung atau tidak ditemukan di R2.' : 'Audio gagal diputar. Coba refresh library di halaman Playlists lalu putar lagi.';

/* Wave Bars loader: five bars bouncing in a wave, no fake percentage. */
export function WaveBars({ label = 'Memuat' }: { label?: string }) {
  return <span className="wave-bars" role="status" aria-label={label}><i /><i /><i /><i /><i /></span>;
}
const initials = (s: string) => s.split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase();
const hue = (s: string) => [...s].reduce((a, c) => a + c.charCodeAt(0) * 7, 0) % 360;

const Cover = memo(function Cover({ track, size = 48 }: { track: Track; size?: number }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showArt = track.artwork_url && failedUrl !== track.artwork_url;
  return (
    <div className="cover" style={{ width: size, height: size, background: `linear-gradient(135deg,hsl(${hue(track.title)} 55% 32%),hsl(${(hue(track.title) + 60) % 360} 60% 18%))` }}>
      {showArt ? <img src={track.artwork_url!} alt="" loading="lazy" decoding="async" onError={() => setFailedUrl(track.artwork_url)} /> : <span>{initials(track.title)}</span>}
    </div>
  );
});
const COVER_ICONS: Record<string, typeof Music2> = {
  music: Music2, guitar: Guitar, piano: Piano, drum: Drum, mic: Mic,
  headphones: Headphones, disc: Disc3, radio: Radio, heart: Heart, star: Star,
  zap: Zap, moon: Moon, sun: Sun, flame: Flame, waves: Waves,
  sparkles: Sparkles, crown: Crown, list: ListMusic,
};
const COVER_HUES = [90, 150, 190, 220, 265, 310, 345, 25, 45];
function PlaylistCover({ playlist, size, radius = 12 }: { playlist?: Playlist; size?: number; radius?: number }) {
  const cover = playlist?.cover;
  const style: React.CSSProperties = {
    ...(size ? { width: size, height: size } : {}), borderRadius: radius,
    background: cover?.kind === 'icon'
      ? `linear-gradient(135deg,hsl(${cover.hue} 60% 34%),hsl(${(cover.hue + 60) % 360} 65% 16%))`
      : `linear-gradient(135deg,hsl(${hue(playlist?.name || 'Vibe')} 55% 30%),hsl(${(hue(playlist?.name || 'Vibe') + 70) % 360} 60% 14%))`,
  };
  const Icon = (cover?.kind === 'icon' && COVER_ICONS[cover.icon]) || ListMusic;
  return (
    <div className="pl-cover" style={style}>
      {cover?.kind === 'image' ? <img src={cover.url} alt="" loading="lazy" decoding="async" onError={(e) => e.currentTarget.remove()} /> : <Icon size={size ? Math.round(size * 0.42) : 34} />}
    </div>
  );
}
/* Cover picker: draft is LOCAL state only — taps are instant, network happens
   once on "Selesai" (or on image upload). Memoized so player timeupdate
   re-renders of the app never touch this grid. */
const CoverDialog = memo(function CoverDialog({ playlist, storageReady, onClose, onSave }: {
  playlist: Playlist; storageReady: boolean;
  onClose: () => void; onSave: (cover: CoverChoice) => void;
}) {
  const initial = playlist.cover?.kind === 'icon' ? playlist.cover : { kind: 'icon' as const, icon: 'music', hue: 90 };
  const [draft, setDraft] = useState(initial);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const preview: Playlist = { ...playlist, cover: draft };
  const done = () => {
    const cur = playlist.cover;
    if (!(cur?.kind === 'icon' && cur.icon === draft.icon && cur.hue === draft.hue)) onSave(draft);
    onClose();
  };
  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog cover-dialog" onClick={(e) => e.stopPropagation()}>
        <h2>Cover playlist</h2>
        <div className="cover-preview"><PlaylistCover playlist={preview} size={96} radius={14} /></div>
        <small className="sub">Pilih ikon</small>
        <div className="cover-icons">
          {Object.entries(COVER_ICONS).map(([name, Icon]) => (
            <button key={name} type="button" className={draft.icon === name ? 'on' : ''}
              onClick={() => setDraft((d) => ({ ...d, icon: name }))}><Icon size={20} /></button>
          ))}
        </div>
        <small className="sub">Warna</small>
        <div className="cover-hues">
          {COVER_HUES.map((h) => (
            <button key={h} type="button" aria-label={`Warna ${h}`}
              style={{ background: `linear-gradient(135deg,hsl(${h} 60% 40%),hsl(${(h + 60) % 360} 65% 20%))` }}
              className={draft.hue === h ? 'on' : ''}
              onClick={() => setDraft((d) => ({ ...d, hue: h }))} />
          ))}
        </div>
        {err && <p className="err">{err}</p>}
        <button className="btn-ghost cover-upload" disabled={uploading || !storageReady} onClick={() => fileRef.current?.click()}>
          <ImagePlus size={16} /> {uploading ? 'Mengunggah…' : 'Upload gambar sendiri'}
        </button>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={async (e) => {
          const f = e.target.files?.[0]; if (!f) return;
          if (f.size > 10 * 1024 * 1024) { setErr('Gambar maks 10 MB.'); return; }
          setUploading(true); setErr('');
          try {
            const uploaded = await uploadToR2(f, 'cover');
            onSave({ kind: 'image', url: uploaded.url });
            onClose();
          } catch (ex) { setErr((ex as Error).message); } finally { setUploading(false); }
        }} />
        <div className="dialog-actions"><button className="btn-primary" onClick={done}>Selesai</button></div>
      </div>
    </div>
  );
});
async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { ...init, headers: { 'content-type': 'application/json', ...init?.headers } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`);
  return d as T;
}

async function uploadToR2(file: File, kind: 'audio' | 'cover', onProgress?: (pct: number) => void) {
  const fallbackType = file.name.toLowerCase().endsWith('.m4a') ? 'audio/mp4' : file.name.toLowerCase().endsWith('.wav') ? 'audio/wav' : file.name.toLowerCase().endsWith('.png') ? 'image/png' : file.name.toLowerCase().endsWith('.webp') ? 'image/webp' : file.name.toLowerCase().match(/\.jpe?g$/) ? 'image/jpeg' : 'audio/mpeg';
  const signed = await api<{ uploadUrl: string; key: string; url: string; contentType?: string }>('/api/upload', {
    method: 'POST',
    body: JSON.stringify({
      filename: file.name,
      contentType: file.type || fallbackType,
      size: file.size,
      kind,
    }),
  });
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', signed.uploadUrl);
    xhr.setRequestHeader('content-type', signed.contentType || fallbackType);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => xhr.status >= 200 && xhr.status < 300
      ? resolve()
      : reject(new Error(`Upload ke Cloudflare R2 gagal (${xhr.status}).`));
    xhr.onerror = () => reject(new Error('Upload ke Cloudflare R2 gagal. Periksa koneksi/CORS bucket.'));
    xhr.send(file);
  });
  return signed;
}

export default function App() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [trackCount, setTrackCount] = useState<number | null>(null);
  const [pin, setPin] = useState(''); const [pinErr, setPinErr] = useState('');
  const [route, setRoute] = useState(location.pathname);
  const [tracks, setTracks] = useState<Track[]>([]); const [playlists, setPlaylists] = useState<Playlist[]>([]);
  // Initial-load guard: the empty state ("0 lagu / Belum ada lagu") may only
  // render after a real load finished. Until then: splash, then skeleton.
  const [isLoadingLibrary, setIsLoadingLibrary] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const hasLoadedRef = useRef(false);
  const [splashLeaving, setSplashLeaving] = useState(false);
  const [splashGone, setSplashGone] = useState(false);
  const splashStartRef = useRef(Date.now());
  const [storageReady, setBlobReady] = useState(true);
  const [activeId, setActiveId] = useState('default'); const [query, setQuery] = useState(''); const [searchFocus, setSearchFocus] = useState(false);
  const [current, setCurrent] = useState<Track | null>(null); const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0); const [position, setPosition] = useState(0); const [volume, setVolume] = useState(0.8);
  const [shuffle, setShuffle] = useState(false); const [shuffleOrder, setShuffleOrder] = useState<string[]>([]); const [excludedGenres, setExcludedGenres] = useState<string[]>(() => { try { const v = JSON.parse(localStorage.getItem('vibemusic_excluded_genres') || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } }); const [bufferingId, setBufferingId] = useState<string | null>(null); const [repeat, setRepeat] = useState<'off' | 'all' | 'one'>('off');
  const [notice, setNotice] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<null | { kind: 'create' | 'rename' | 'add' | 'cover' | 'genre' | 'exclude'; playlist?: Playlist; track?: Track }>(null);
  const [nowOpen, setNowOpen] = useState(false); const [dragY, setDragY] = useState(0);
  const touchY = useRef<number | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [files, setFiles] = useState<File[]>([]); const [uploadPct, setUploadPct] = useState<number | null>(null);
  const audio = useRef<HTMLAudioElement>(null); const fileRef = useRef<HTMLInputElement>(null); const artworkBackfillStarted = useRef(false);
  // Playback intent: id of the track the user last asked to hear, or null
  // after an explicit pause. Retries/watchdogs only act while intent matches,
  // so a superseded tap or a manual pause is never overridden.
  const wantPlayRef = useRef<string | null>(null);
  const playSeqRef = useRef(0);
  // Mid-stream stall recovery (2027-01-01): the retry ladder in
  // startPlayback only covers the initial play() promise. Once a track is
  // playing, a network hiccup / R2 reset / expired presigned URL fired
  // waiting/stalled/error and nothing ever recovered — buffering forever,
  // music suddenly stopped. The watchdog below detects no-progress while
  // play intent is active and reloads the stream at the same position
  // with a fresh presigned URL.
  const currentRef = useRef<Track | null>(null);
  const lastProgressRef = useRef({ pos: 0, at: Date.now() });
  const recoverRef = useRef({ attempts: 0, inFlight: false, lastAt: 0, resetPos: 0 });

  const nav = (p: string) => { history.pushState({}, '', p); setRoute(p); };
  useEffect(() => { const f = () => setRoute(location.pathname); addEventListener('popstate', f); return () => removeEventListener('popstate', f); }, []);
  useEffect(() => { api<{ authed: boolean; trackCount?: number | null }>('/api/auth').then((d) => { setAuthed(d.authed); if (typeof d.trackCount === 'number') setTrackCount(d.trackCount); }).catch(() => setAuthed(false)); }, []);
  // Stale-while-revalidate: paint the last library from localStorage the
  // moment we mount (read in an effect, never during render, so no
  // hydration mismatch), then the /api/library fetch below refreshes it in
  // the background. Cached rows only become visible after the PIN gate
  // passes, and Kunci clears the cache.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(LIBRARY_CACHE_KEY);
      if (!raw) return;
      const cached = JSON.parse(raw) as { tracks?: Track[]; playlists?: Playlist[]; storageReady?: boolean };
      if (Array.isArray(cached.tracks) && Array.isArray(cached.playlists)) {
        setTracks(cached.tracks);
        setPlaylists(cached.playlists);
        if (typeof cached.storageReady === 'boolean') setBlobReady(cached.storageReady);
        hasLoadedRef.current = true;
        setHasLoaded(true);
      }
    } catch { /* corrupt cache: fall through to skeleton + fetch */ }
  }, []);
  // Splash sync: hold until initial data is on screen (cache or first API
  // response) or the PIN gate is the destination, never longer than
  // 1800ms, then fade out over ~260ms.
  useEffect(() => {
    if (splashGone || splashLeaving) return;
    const ready = authed === false || (authed === true && hasLoaded);
    const elapsed = Date.now() - splashStartRef.current;
    if (!ready && elapsed < 1800) {
      const t = setTimeout(() => setSplashLeaving(true), 1800 - elapsed);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setSplashLeaving(true), Math.max(0, 500 - elapsed));
    return () => clearTimeout(t);
  }, [authed, hasLoaded, splashGone, splashLeaving]);
  useEffect(() => {
    if (!splashLeaving) return;
    const t = setTimeout(() => setSplashGone(true), 280);
    return () => clearTimeout(t);
  }, [splashLeaving]);
  // Stale-tab self-update: a phone tab (or bfcache restore) can keep running
  // an old bundle for days, which looks exactly like "the fix did nothing".
  // Compare the bundle this page loaded with the one index.html points to
  // now; if they differ, reload once into the new build — but ONLY before
  // any track has been selected. `audio.paused` alone is not a safe guard:
  // it stays true while a track is buffering, so the 4s check used to fire
  // mid-load and reload the page under the music (black screen, playback
  // stops). A loaded src / play intent means the user is listening (or
  // paused mid-track); never reload then — the next manual refresh or new
  // tab picks up the new build. Re-checked after the fetch too, in case
  // playback started while index.html was in flight. Guarded per target
  // bundle so a CDN hiccup cannot loop reloads.
  useEffect(() => {
    const listening = () => wantPlayRef.current !== null
      || Boolean(audio.current && (audio.current.src || audio.current.dataset.trackId));
    const check = async () => {
      try {
        const mine = document.querySelector<HTMLScriptElement>('script[src*="/assets/index-"]')?.src;
        if (!mine || listening()) return;
        const html = await fetch(`/?v=${Date.now()}`, { cache: 'no-store' }).then((r) => r.ok ? r.text() : '');
        const live = html.match(/\/assets\/index-[\w-]+\.js/)?.[0];
        if (!live || mine.endsWith(live) || listening()) return;
        const guard = `vibe-reloaded-${live}`;
        if (sessionStorage.getItem(guard)) return;
        sessionStorage.setItem(guard, '1');
        location.reload();
      } catch { /* offline or blocked: keep running this build */ }
    };
    const t = setTimeout(check, 4000);
    const onVis = () => { if (document.visibilityState === 'visible') void check(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', onVis); };
  }, []);

  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async (refresh = false) => {
    if (!hasLoadedRef.current) setIsLoadingLibrary(true);
    let lib: { storageReady: boolean; r2Ready: boolean; tracks: Track[]; playlists: Playlist[]; albums?: Playlist[]; defaultCover?: CoverChoice } | undefined;
    // Declared outside the try: the artwork-backfill check below runs after
    // the finally block. When this was `const uploaded` inside the try, that
    // check threw "Can't find variable: uploaded" on every load — including
    // the reload after deleting a track, which surfaced as a red banner and
    // made the delete look like it never happened.
    let uploaded: Track[] = [];
    try {
    const [libRes, staticTracks, staticPlaylists] = await Promise.all([
      api<{ storageReady: boolean; r2Ready: boolean; tracks: Track[]; playlists: Playlist[]; albums?: Playlist[]; defaultCover?: CoverChoice }>(`/api/library${refresh ? '?refresh=1' : ''}`),
      fetch('/static-tracks.json').then((r) => r.ok ? r.json() : []).catch(() => []),
      fetch('/static-playlists.json').then((r) => r.ok ? r.json() : []).catch(() => []),
    ]);
    lib = libRes;
    setBlobReady(lib.storageReady);
    uploaded = lib.tracks || [];
    const seen = new Set(uploaded.map((t) => t.id));
    const nextTracks = [...uploaded, ...(staticTracks as Track[]).filter((t) => !seen.has(t.id))];
    setTracks(nextTracks);
    const base: Playlist[] = (staticPlaylists as Playlist[]).length
      ? staticPlaylists : [{ id: 'default', name: 'My Music', created_at: '', is_default: 1, track_ids: [] }];
    if (lib.defaultCover && base[0]) base[0] = { ...base[0], cover: lib.defaultCover };
    const nextPlaylists = [...base.filter((p) => p.is_default), ...(lib.playlists || [])];
    setPlaylists(nextPlaylists);
    hasLoadedRef.current = true;
    setHasLoaded(true);
    try {
      localStorage.setItem(LIBRARY_CACHE_KEY, JSON.stringify({ tracks: nextTracks, playlists: nextPlaylists, storageReady: lib.storageReady, savedAt: Date.now() }));
    } catch { /* storage full/blocked: SWR cache is best-effort */ }
    // One-time silent artwork backfill after the R2 migration: metadata in
    // the old store is not readable from R2, so refill covers via iTunes.
    } finally { setIsLoadingLibrary(false); }
    if (lib && (lib.storageReady ?? lib.r2Ready) && !artworkBackfillStarted.current
      && uploaded.some((t) => !t.artwork_url && t.artwork_check_v !== 1)) {
      artworkBackfillStarted.current = true;
      void (async () => {
        let matchedAny = false;
        for (let batch = 0; batch < 10; batch += 1) {
          const result = await api<{ matched: unknown[]; remaining: number }>('/api/artwork', {
            method: 'POST', body: JSON.stringify({ limit: 15 }),
          }).catch(() => null);
          if (!result) break;
          if (result.matched?.length) matchedAny = true;
          // Errors leave tracks unchecked for a later session; if a whole
          // batch made no progress, stop instead of retrying it 10 times.
          if (!result.remaining || (!result.matched?.length && !(result as { missed?: unknown[] }).missed?.length)) break;
          if (!result.matched?.length) break;
        }
        if (matchedAny) await load(true);
      })();
    }
  }, []);
  useEffect(() => { if (authed) load().catch((e) => { setError(e.message); hasLoadedRef.current = true; setHasLoaded(true); setIsLoadingLibrary(false); }); }, [authed, load]);
  const refreshLibrary = async () => {
    setRefreshing(true); setError('');
    try { await load(true); }
    catch (e) { setError((e as Error).message); }
    finally { setRefreshing(false); }
  };

  const act = async (payload: object) => {
    const d = await api<{ tracks: Track[]; playlists: Playlist[]; playlist?: Playlist }>('/api/library', { method: 'POST', body: JSON.stringify(payload) });
    await load(); return d;
  };
  const flash = (m: string) => { setNotice(m); setTimeout(() => setNotice(''), 3200); };
  /* Optimistic cover save: UI updates instantly, one POST, no library reload. */
  const saveCover = useCallback((id: string, cover: CoverChoice) => {
    let prev: CoverChoice | null | undefined;
    setPlaylists((ps) => ps.map((p) => { if (p.id === id) { prev = p.cover; return { ...p, cover }; } return p; }));
    api('/api/library', { method: 'POST', body: JSON.stringify({ action: 'playlist:cover', id, cover }) })
      .then(() => flash('Cover playlist diganti.'))
      .catch((e) => {
        setPlaylists((ps) => ps.map((p) => p.id === id ? { ...p, cover: prev } : p));
        setError((e as Error).message);
      });
  }, []);

  /* Optimistic playlist ops: UI first, sync in background, rollback on error. */
  const post = (payload: object) => api<{ playlist?: Playlist }>('/api/library', { method: 'POST', body: JSON.stringify(payload) });
  const createPlaylist = (name: string) => {
    const tempId = 'pl_tmp_' + Date.now().toString(36);
    setPlaylists((ps) => [...ps, { id: tempId, name, created_at: new Date().toISOString(), is_default: 0, track_ids: [] }]);
    setActiveId(tempId); flash('Playlist dibuat.');
    post({ action: 'playlist:create', name }).then((d) => {
      if (d.playlist) {
        setPlaylists((ps) => ps.map((p) => p.id === tempId ? { ...d.playlist!, cover: p.cover ?? d.playlist!.cover, track_ids: p.track_ids.length ? p.track_ids : d.playlist!.track_ids } : p));
        setActiveId((a) => a === tempId ? d.playlist!.id : a);
      }
    }).catch((e) => {
      setPlaylists((ps) => ps.filter((p) => p.id !== tempId));
      setActiveId((a) => a === tempId ? 'default' : a);
      setError((e as Error).message);
    });
  };
  const renamePlaylist = (id: string, name: string) => {
    let prev = '';
    setPlaylists((ps) => ps.map((p) => { if (p.id === id) { prev = p.name; return { ...p, name }; } return p; }));
    flash('Nama playlist diganti.');
    post({ action: 'playlist:rename', id, name }).catch((e) => {
      setPlaylists((ps) => ps.map((p) => p.id === id ? { ...p, name: prev } : p));
      setError((e as Error).message);
    });
  };
  const deletePlaylist = (p: Playlist) => {
    let idx = -1;
    setPlaylists((ps) => { idx = ps.findIndex((x) => x.id === p.id); return ps.filter((x) => x.id !== p.id); });
    setActiveId((a) => a === p.id ? 'default' : a);
    flash('Playlist dihapus.');
    post({ action: 'playlist:delete', id: p.id }).catch((e) => {
      setPlaylists((ps) => { const next = [...ps]; next.splice(Math.max(0, idx), 0, p); return next; });
      setError((e as Error).message);
    });
  };
  const toggleTrack = (p: Playlist, trackId: string, has: boolean) => {
    setPlaylists((ps) => ps.map((x) => x.id === p.id
      ? { ...x, track_ids: has ? x.track_ids.filter((id) => id !== trackId) : [...x.track_ids, trackId] } : x));
    flash(has ? `Dihapus dari ${p.name}.` : `Ditambah ke ${p.name}.`);
    post({ action: has ? 'playlist:remove' : 'playlist:add', id: p.id, trackId }).catch((e) => {
      setPlaylists((ps) => ps.map((x) => x.id === p.id
        ? { ...x, track_ids: has ? [...x.track_ids, trackId] : x.track_ids.filter((id) => id !== trackId) } : x));
      setError((e as Error).message);
    });
  };

  const writeCache = (nextTracks: Track[], nextPlaylists: Playlist[]) => {
    try {
      localStorage.setItem(LIBRARY_CACHE_KEY, JSON.stringify({ tracks: nextTracks, playlists: nextPlaylists, storageReady, savedAt: Date.now() }));
    } catch { /* storage full/blocked: SWR cache is best-effort */ }
  };
  /* Optimistic track delete: row + count + cache update instantly, no
     library reload (a reload could resurrect the track from a stale server
     cache and flash the page). Rollback restores everything if the R2
     delete fails, with the server's reason in the banner. The track key
     goes along so the server deletes the exact R2 object even for
     auto-discovered tracks that have no metadata entry. */
  const deleteTrack = (t: Track) => {
    const prevTracks = tracks;
    const prevPlaylists = playlists;
    const nextTracks = tracks.filter((x) => x.id !== t.id);
    const nextPlaylists = playlists.map((p) => ({ ...p, track_ids: p.track_ids.filter((id) => id !== t.id) }));
    setTracks(nextTracks);
    setPlaylists(nextPlaylists);
    writeCache(nextTracks, nextPlaylists);
    setError('');
    const wasCurrent = current?.id === t.id;
    const prevShuffleOrder = shuffleOrder;
    if (wasCurrent) { wantPlayRef.current = null; playSeqRef.current += 1; audio.current?.pause(); setPlaying(false); setBufferingId(null); }
    setShuffleOrder((o) => o.filter((id) => id !== t.id));
    post({ action: 'track:delete', id: t.id, key: t.key })
      .then(() => { if (wasCurrent) { setCurrent(null); setPosition(0); setDuration(0); setNowOpen(false); if (audio.current) { audio.current.removeAttribute('src'); delete audio.current.dataset.trackId; } } flash('Lagu dihapus.'); })
      .catch((e) => {
        setTracks(prevTracks);
        setPlaylists(prevPlaylists);
        setShuffleOrder(prevShuffleOrder);
        writeCache(prevTracks, prevPlaylists);
        setError(`Gagal menghapus "${t.title}" dari Cloudflare R2: ${(e as Error).message}`);
      });
  };

  const saveGenre = (t: Track, genre: string) => {
    const prev = tracks;
    const next = tracks.map((x) => x.id === t.id ? { ...x, genre: genre || null } : x);
    setTracks(next); writeCache(next, playlists); if (current?.id === t.id) setCurrent({ ...current, genre: genre || null });
    post({ action: 'track:genre', id: t.id, key: t.key, genre })
      .then(() => flash(genre ? `Genre ${t.title}: ${genre}` : `Genre ${t.title} dihapus.`))
      .catch((e) => { setTracks(prev); writeCache(prev, playlists); setError((e as Error).message); });
  };
  useEffect(() => { try { localStorage.setItem('vibemusic_excluded_genres', JSON.stringify(excludedGenres)); } catch {} }, [excludedGenres]);
  const active = playlists.find((p) => p.id === activeId) || playlists[0];
  const visible = useMemo(() => {
    let list = active?.is_default ? tracks : tracks.filter((t) => active?.track_ids.includes(t.id));
    if (query.trim()) { const q = query.toLowerCase(); list = tracks.filter((t) => `${t.title} ${t.artist}`.toLowerCase().includes(q)); }
    return list;
  }, [tracks, active, query]);
  const suggestions = useMemo(() => query.trim() ? visible.slice(0, 6) : tracks.slice(0, 5), [query, visible, tracks]);

  const healthy = (t: Track) => !t.broken && !(t.size !== null && t.size !== undefined && t.size < 1024);
  const queue = useMemo(() => {
    if (shuffle && shuffleOrder.length) {
      const byId = new Map(tracks.map((t) => [t.id, t]));
      const ordered = shuffleOrder.map((id) => byId.get(id)).filter(Boolean) as Track[];
      const i = ordered.findIndex((t) => t.id === current?.id);
      return i < 0 ? ordered : [...ordered.slice(i + 1), ...ordered.slice(0, i)];
    }
    const list = visible.filter(healthy);
    if (!current || !list.length) return list;
    const i = list.findIndex((t) => t.id === current.id);
    return i < 0 ? list : [...list.slice(i + 1), ...list.slice(0, i)];
  }, [visible, current, shuffle, shuffleOrder, tracks]);
  const isExcluded = useCallback((genre?: string | null) => !!genre && excludedGenres.some((g) => g.trim().toLowerCase() === genre.trim().toLowerCase()), [excludedGenres]);
  const shufflePool = useMemo(() => visible.filter((t) => healthy(t) && !isExcluded(t.genre)), [visible, isExcluded]);
  // Excluding a genre mid-shuffle prunes the running queue too (the song
  // already playing is allowed to finish).
  useEffect(() => {
    setShuffleOrder((o) => o.filter((id) => id === current?.id || !isExcluded(tracks.find((t) => t.id === id)?.genre)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [excludedGenres]);
  useEffect(() => { if (audio.current) audio.current.volume = volume; }, [volume]);
  const allGenres = useMemo(() => [...new Set([...GENRE_PRESETS, ...tracks.map((t) => t.genre).filter(Boolean) as string[]])], [tracks]);
  // Single playback entry point. Order matters on iOS Safari and Android
  // Chrome alike:
  //  1. Point src at the track and call play() FIRST, synchronously inside
  //     the tap gesture — this is what unlocks the element on iOS and keeps
  //     transient activation on Android. React state updates come after, so
  //     no re-render (Now Playing overlay, queue, MediaSession effect) can
  //     interleave with the gesture.
  //  2. Never call el.load() right after setting src: assigning src already
  //     starts resource selection, and an explicit load() in the same tick
  //     restarts it — on Safari that aborts the play() that follows and the
  //     track sits at 0:00 / -0:00 behind a pause icon. load() is only for
  //     the watchdog reload of an unchanged src.
  //  3. No React src prop on <audio> (see footer): React re-assigning the
  //     same URL on re-render restarts selection the same way.
  const startPlayback = (t: Track) => {
    const el = audio.current; if (!el) return;
    const seq = ++playSeqRef.current;
    wantPlayRef.current = t.id; setBufferingId(t.id); setError('');
    recoverRef.current = { attempts: 0, inFlight: false, lastAt: 0, resetPos: 0 };
    lastProgressRef.current = { pos: 0, at: Date.now() };
    const isCurrent = () => playSeqRef.current === seq && wantPlayRef.current === t.id;
    // Primary source is the presigned S3 stream_url; the pub-*.r2.dev
    // audio_url is rate-limited by Cloudflare (intermittent 403 / reset
    // mid-stream = code 4 at readyState 0) and only a last-resort fallback
    // on a different host.
    const sources = [...new Set([t.stream_url, t.audio_url].filter(Boolean) as string[])];
    let sourceIdx = Math.max(0, sources.indexOf(el.src));
    let refreshedSource = false;
    if (el.dataset.trackId !== t.id || !el.src) {
      el.dataset.trackId = t.id;
      sourceIdx = 0;
      el.src = sources[0];
    } else if (el.error) {
      // Same track after a failed load: play() alone will not retry the
      // resource, reload it first (attempt() retries cover the abort).
      el.load();
    }
    const attempt = (retriesLeft: number) => {
      if (!isCurrent()) return;
      el.play().then(() => { if (isCurrent()) { setPlaying(true); setError(''); if (el.readyState >= 3) setBufferingId(null); } })
        .catch((err: DOMException) => {
          if (!isCurrent()) return;
          // AbortError: a load/seek interrupted play(). NotSupportedError
          // with no media error yet: source not ready. Both are worth a
          // retry once data arrives; the element is already gesture-unlocked
          // by the first play() call, so later retries are allowed.
          if ((err?.name === 'AbortError' || err?.name === 'NotSupportedError') && retriesLeft > 0 && !el.error) {
            let done = false;
            const retry = () => {
              if (done) return; done = true;
              el.removeEventListener('canplay', retry);
              el.removeEventListener('loadeddata', retry);
              attempt(retriesLeft - 1);
            };
            if (el.readyState >= 3) setTimeout(retry, 250);
            else {
              el.addEventListener('canplay', retry);
              el.addEventListener('loadeddata', retry);
              setTimeout(retry, 2500);
            }
            return;
          }
          // Transient R2/network failure while loading (403/reset from a
          // rate-limited host, expired presigned URL): keep the loader and
          // walk the recovery ladder before warning — refresh the library
          // once for a fresh presigned URL, then fall back to the other
          // host, then plain reloads with backoff.
          if (el.error && el.error.code !== 3 && retriesLeft > 0) {
            setBufferingId(t.id);
            const delay = Math.min(800 * 2 ** (5 - retriesLeft), 6000);
            setTimeout(async () => {
              if (!isCurrent()) return;
              if (!refreshedSource && t.stream_url) {
                refreshedSource = true;
                try {
                  const lib = await api<{ tracks: Track[] }>('/api/library?refresh=1');
                  const fresh = lib.tracks?.find((x) => x.id === t.id || (t.key && x.key === t.key));
                  if (fresh?.stream_url && isCurrent()) {
                    sources[0] = fresh.stream_url; sourceIdx = 0;
                    el.src = fresh.stream_url;
                    attempt(retriesLeft - 1);
                    return;
                  }
                } catch { /* fall through to host fallback */ }
                if (!isCurrent()) return;
              }
              if (sourceIdx < sources.length - 1) { sourceIdx += 1; el.src = sources[sourceIdx]; }
              else el.load();
              attempt(retriesLeft - 1);
            }, delay);
            return;
          }
          setPlaying(false); setBufferingId(null);
          if (el.error) setError(`${audioErrorMessage(el.error.code)} (${BUILD_TAG})`);
          else if (err?.name === 'NotAllowedError') setError(`Browser memblokir autoplay. Ketuk tombol Play sekali lagi. (${BUILD_TAG})`);
          else setError(`Audio gagal diputar (${err?.name || 'unknown'}). Ketuk Play untuk coba lagi. (${BUILD_TAG})`);
        });
    };
    attempt(5);
    // Watchdog: metadata should arrive within seconds even on LTE. If it
    // never does, reload once (element is unlocked by now) and give the
    // retry ladder above room to work; only warn with diagnostics after
    // ~25s total instead of a stuck pause icon over 0:00 / -0:00.
    setTimeout(() => {
      if (!isCurrent() || el.readyState >= 1) return;
      el.load();
      attempt(3);
      setTimeout(() => {
        if (!isCurrent() || el.readyState >= 1) return;
        setPlaying(false); setBufferingId(null);
        setError(`"${t.title}" tidak bisa dimuat dari R2 (readyState ${el.readyState}, networkState ${el.networkState}${el.error ? `, error ${el.error.code}` : ''}, ${BUILD_TAG}). Coba refresh library di halaman Playlists, atau upload ulang file-nya.`);
      }, 16000);
    }, 9000);
  };

  const recoverPlayback = async (reason: string) => {
    const el = audio.current; const t = currentRef.current;
    const rec = recoverRef.current;
    if (!el || !t || wantPlayRef.current !== t.id || rec.inFlight) return;
    if (rec.attempts >= 6) {
      setPlaying(false); setBufferingId(null);
      setError(`"${t.title}" berhenti di tengah dan gagal dipulihkan setelah beberapa percobaan (${reason}, ${BUILD_TAG}). Ketuk Play untuk coba lagi.`);
      return;
    }
    rec.inFlight = true; rec.attempts += 1; rec.lastAt = Date.now();
    const resumeAt = el.currentTime > 2 ? el.currentTime : lastProgressRef.current.pos;
    setBufferingId(t.id);
    let nextSrc: string | null = null;
    try {
      const lib = await api<{ tracks: Track[] }>('/api/library?refresh=1');
      const fresh = lib.tracks?.find((x) => x.id === t.id || (t.key && x.key === t.key));
      if (fresh?.stream_url && fresh.stream_url !== el.src) nextSrc = fresh.stream_url;
      else if (fresh?.audio_url && fresh.audio_url !== el.src) nextSrc = fresh.audio_url;
    } catch { /* fall through to same-src reload */ }
    if (wantPlayRef.current !== t.id || currentRef.current?.id !== t.id) { rec.inFlight = false; return; }
    if (nextSrc) el.src = nextSrc; else el.load();
    const seekAndPlay = () => {
      el.removeEventListener('loadedmetadata', seekAndPlay);
      if (wantPlayRef.current !== t.id) return;
      try { if (resumeAt > 2 && Number.isFinite(el.duration) && resumeAt < el.duration - 1) el.currentTime = resumeAt; } catch { /* seek best-effort */ }
      el.play().catch(() => { /* watchdog will retry while intent holds */ });
    };
    el.addEventListener('loadedmetadata', seekAndPlay);
    setTimeout(() => { rec.inFlight = false; }, 6000);
    lastProgressRef.current = { pos: resumeAt, at: Date.now() };
  };
  useEffect(() => { currentRef.current = current; }, [current]);
  useEffect(() => {
    const iv = setInterval(() => {
      const el = audio.current; const want = wantPlayRef.current;
      if (!el || !want || el.ended || el.dataset.trackId !== want) return;
      const now = Date.now();
      if (!el.paused && el.currentTime > lastProgressRef.current.pos + 0.5) {
        lastProgressRef.current = { pos: el.currentTime, at: now };
        if (el.currentTime > recoverRef.current.resetPos + 20) {
          recoverRef.current.attempts = 0;
          recoverRef.current.resetPos = el.currentTime;
        }
        return;
      }
      // No progress: only act mid-track (initial load is startPlayback's
      // ladder) and only after a real stall, never on a manual pause
      // (wantPlay is null then) or while a recovery is in flight.
      const stalledFor = now - lastProgressRef.current.at;
      if (lastProgressRef.current.pos > 2 && stalledFor > 12000 && !recoverRef.current.inFlight) {
        if (el.paused && el.readyState >= 3 && !el.error) {
          el.play().catch(() => void recoverPlayback('paused-stall'));
          lastProgressRef.current.at = now;
        } else {
          void recoverPlayback(el.error ? `error ${el.error.code}` : 'stall');
        }
      }
    }, 3000);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const playTrack = (t: Track, openRoom = false, force = false) => {
    if (t.broken || (t.size !== null && t.size !== undefined && t.size < 1024)) {
      // Truncated upload in R2 (e.g. a 4-byte ID3 header): no player fix
      // can play it. Say exactly that instead of a stuck 0:00 pause icon.
      wantPlayRef.current = null;
      setPlaying(false);
      setError(`File "${t.title}" di R2 rusak (${t.size ?? 0} byte, terpotong saat upload). Upload ulang file aslinya lewat halaman Upload.`);
      return;
    }
    if (current?.id === t.id && !force) { if (openRoom) setNowOpen(true); else toggle(); return; }
    // Start audio inside the gesture BEFORE any state update re-renders.
    startPlayback(t);
    setCurrent(t); setPosition(0); setDuration(0); setError('');
    if (openRoom) setNowOpen(true);
  };
  const toggle = () => {
    if (!audio.current || !current) return;
    const el = audio.current;
    if (!el.paused) { wantPlayRef.current = null; playSeqRef.current += 1; el.pause(); setPlaying(false); setBufferingId(null); }
    else startPlayback(current);
  };
  const playShuffle = (exclude = excludedGenres) => {
    const pool = visible.filter((t) => healthy(t) && !(t.genre && exclude.some((g) => g.trim().toLowerCase() === t.genre!.trim().toLowerCase())));
    if (!pool.length) { setError('Tidak ada lagu tersisa untuk shuffle — semua genre ter-exclude atau file rusak.'); return; }
    const order = shuffled(pool);
    setShuffle(true); setShuffleOrder(order.map((t) => t.id)); setError('');
    playTrack(order[0], false, true);
    flash(`Shuffle ${order.length} lagu${exclude.length ? ` · exclude ${exclude.join(', ')}` : ''}`);
  };
  const toggleShuffle = () => {
    if (shuffle) { setShuffle(false); setShuffleOrder([]); return; }
    const pool = shufflePool.filter((t) => t.id !== current?.id);
    if (!pool.length && !current) { setError('Tidak ada lagu tersisa untuk shuffle — semua genre ter-exclude atau file rusak.'); return; }
    setShuffle(true);
    setShuffleOrder([...(current ? [current.id] : []), ...shuffled(pool).map((t) => t.id)]);
  };
  const step = (dir: 1 | -1) => {
    if (shuffle && shuffleOrder.length) {
      const byId = new Map(tracks.map((t) => [t.id, t]));
      const ordered = shuffleOrder.map((id) => byId.get(id)).filter((t): t is Track => !!t && healthy(t));
      if (ordered.length) {
        const i = ordered.findIndex((t) => t.id === current?.id);
        if (dir === 1 && (i < 0 || i === ordered.length - 1)) {
          if (repeat === 'off' && i === ordered.length - 1) { setPlaying(false); return; }
          const order = shuffled(ordered.filter((t) => t.id !== current?.id));
          const nextOrder = [...order, ...(current ? [current] : [])];
          setShuffleOrder(nextOrder.map((t) => t.id));
          if (order[0]) playTrack(order[0], false, true);
          return;
        }
        const next = ordered[(i + dir + ordered.length) % ordered.length];
        if (next) playTrack(next, false, true);
        return;
      }
    }
    const list = visible.filter(healthy);
    if (!list.length) return;
    const i = list.findIndex((t) => t.id === current?.id);
    const next = list[(i + dir + list.length) % list.length];
    if (next) playTrack(next, false, true);
  };
  const onEnded = () => {
    if (repeat === 'one' && audio.current && current) { audio.current.currentTime = 0; startPlayback(current); return; }
    const list = visible.filter(healthy);
    const i = list.findIndex((t) => t.id === current?.id);
    if (repeat === 'off' && !shuffle && (i < 0 || i === list.length - 1)) { setPlaying(false); return; }
    step(1);
  };
  useEffect(() => {
    // MediaSession is decoration (lock-screen controls), never part of the
    // tap-to-play path, and every call is guarded: a throwing artwork URL
    // or unsupported handler must not break playback on any browser.
    if (!('mediaSession' in navigator)) return;
    try {
      const ms = navigator.mediaSession;
      if (current) {
        ms.metadata = new MediaMetadata({
          title: current.title, artist: realArtist(current.artist), album: current.album || 'Vibe Music',
          artwork: current.artwork_url ? [{ src: current.artwork_url }] : [],
        });
      }
      ms.setActionHandler('play', () => { if (current) startPlayback(current); });
      ms.setActionHandler('pause', () => { wantPlayRef.current = null; playSeqRef.current += 1; audio.current?.pause(); setPlaying(false); });
      ms.setActionHandler('nexttrack', () => step(1));
      ms.setActionHandler('previoustrack', () => step(-1));
      ms.playbackState = playing ? 'playing' : 'paused';
    } catch { /* lock-screen controls unavailable; playback unaffected */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, current, visible, shuffle, shuffleOrder, repeat, excludedGenres, tracks]);
  const submitPin = async () => {
    setPinErr('');
    try { await api('/api/auth', { method: 'POST', body: JSON.stringify({ pin }) }); setAuthed(true); setPin(''); }
    catch (e) { setPinErr((e as Error).message); }
  };
  const doUpload = async () => {
    if (!files.length) return;
    const names = files.map((f) => f.name.toLowerCase());
    if (new Set(names).size !== names.length) { setError('Ada nama file yang sama dalam pilihan — upload satu per satu agar tidak saling menimpa.'); return; }
    const invalid = files.find((f) => !/\.(mp3|m4a|wav)$/i.test(f.name) || f.size < 1024 || f.size > 100 * 1024 * 1024);
    if (invalid) { setError(`"${invalid.name}" tidak valid — hanya MP3/M4A/WAV, 1 KB–100 MB.`); return; }
    setBusy(true); setError('');
    const pending = [...files];
    try {
      while (pending.length) {
        const f = pending[0];
        const clean = f.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim().replace(/^\d{1,3}\s*(?:[-–—._)]\s*)+/, '').trim();
        const sep = clean.indexOf(' - ');
        const uploaded = await uploadToR2(f, 'audio', (pct) => setUploadPct(Math.round(((files.length - pending.length) + pct / 100) / files.length * 100)));
        await post({ action: 'track:add', key: uploaded.key, url: uploaded.url, title: sep > 0 ? clean.slice(sep + 3) : clean, artist: sep > 0 ? clean.slice(0, sep) : 'Unknown artist' });
        pending.shift();
        setFiles([...pending]);
      }
      setUploadPct(null); flash('Upload selesai — lagu langsung masuk library.');
      await load(true).catch(() => flash('Upload selesai — refresh library untuk melihat lagu baru.'));
      nav('/');
    } catch (e) { setError((e as Error).message); setFiles([...pending]); }
    finally { setBusy(false); setUploadPct(null); }
  };

  const splash = !splashGone && (
    <div className={`app-splash ${splashLeaving ? 'is-leaving' : ''}`} role="status" aria-label="Memuat Vibe Music">
      <VibeLogoMark size={56} /><strong>Vibe Music</strong><WaveBars />
    </div>
  );
  const initialLoading = isLoadingLibrary && !hasLoaded;
  if (authed === null) return <>{splash}<div className="gate"><div className="gate-card"><VibeLogoMark size={44} /><WaveBars /></div></div></>;
  if (!authed) return (
    <>{splash}<div className="gate"><div className="gate-card">
      <VibeLogoMark size={52} /><h1>Vibe Music</h1>
      <p>{trackCount !== null ? `${trackCount} lagu` : 'Masukkan PIN untuk membuka.'}</p>
      <div className="pin-row"><Lock size={18} />
        <input type="password" inputMode="numeric" autoFocus value={pin} placeholder="PIN"
          onChange={(e) => setPin(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submitPin()} /></div>
      {pinErr && <p className="err">{pinErr}</p>}
      <button className="btn-primary big" onClick={submitPin}>Buka</button><small className="build-tag">{BUILD_TAG}</small>
    </div></div></>
  );

  const trackRow = (t: Track, i: number) => (
    <div key={t.id} className={`row ${current?.id === t.id ? 'row-active' : ''}`} onClick={() => playTrack(t, true)}>
      <span className="row-idx">{bufferingId === t.id ? <WaveBars label="Memuat lagu" /> : current?.id === t.id && playing ? <AudioLines size={16} className="eq" /> : i + 1}</span>
      <Cover track={t} />
      <div className="row-meta"><strong>{t.title}</strong>{realArtist(t.artist) && <span>{realArtist(t.artist)}</span>}</div>
      <button className={`genre-chip ${t.genre ? '' : 'genre-empty'}`} title="Edit genre" onClick={(e) => { e.stopPropagation(); setNameInput(t.genre || ''); setDialog({ kind: 'genre', track: t }); }}>{t.genre ? <><GenreIcon genre={t.genre} /><span>{t.genre}</span></> : <><Plus size={13} aria-hidden="true" /><span>Genre</span></>}</button>
      <span className="row-folder">{t.broken ? <em className="row-broken">File rusak</em> : t.folder}</span>
      <button className="icon-btn" title="Tambah ke playlist" onClick={(e) => { e.stopPropagation(); setDialog({ kind: 'add', track: t }); }}><Plus size={18} /></button>
      {(t.key || t.id.startsWith('up_') || t.id.startsWith('r2_')) && <button className="icon-btn danger" title="Hapus lagu" onClick={(e) => { e.stopPropagation(); if (confirm(`Hapus "${t.title}"?`)) deleteTrack(t); }}><Trash2 size={17} /></button>}
    </div>
  );

  return (
    <>{splash}<div className="shell">
      <aside className="sidebar">
        <div className="brand"><VibeLogoMark size={30} /><strong>Vibe Music</strong></div>
        <nav>
          <button className={route === '/' ? 'on' : ''} onClick={() => nav('/')}><Home size={19} /> Home</button>
          <button className={route === '/playlists' ? 'on' : ''} onClick={() => nav('/playlists')}><Library size={19} /> Playlists</button>
          <button className={route === '/upload' ? 'on' : ''} onClick={() => nav('/upload')}><Upload size={19} /> Upload</button>
        </nav>
        <div className="side-playlists">
          <div className="side-head"><span>Playlist & Album</span><button className="icon-btn" title="Buat playlist" onClick={() => { setNameInput(''); setDialog({ kind: 'create' }); }}><FolderPlus size={18} /></button></div>
          {playlists.map((p) => (
            <button key={p.id} className={`side-pl ${active?.id === p.id && route === '/' ? 'on' : ''}`} onClick={() => { setActiveId(p.id); nav('/'); }}>
              {p.is_album ? <Disc3 size={17} /> : <ListMusic size={17} />}<span>{p.name}</span><small>{p.is_default ? tracks.length : p.track_count ?? p.track_ids.length}</small>
            </button>
          ))}
        </div>
        <button className="logout" onClick={async () => { await api('/api/auth', { method: 'DELETE' }); try { localStorage.removeItem(LIBRARY_CACHE_KEY); } catch { /* ignore */ } hasLoadedRef.current = false; setHasLoaded(false); setIsLoadingLibrary(true); setTracks([]); setPlaylists([]); setAuthed(false); }}><LogOut size={17} /> Kunci</button>
      </aside>

      <main className="main">
        {!storageReady && <div className="setup-banner">Cloudflare R2 belum terhubung — periksa env R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, dan NEXT_PUBLIC_R2_PUBLIC_URL di Vercel lalu redeploy.</div>}
        {error && <div className="setup-banner err-banner">{error}<button className="icon-btn" onClick={() => setError('')}><X size={16} /></button></div>}

        {route === '/upload' ? (
          <section className="page">
            <h1>Upload musik</h1>
            <p className="sub">File MP3/M4A/WAV tersimpan di Cloudflare R2 folder VibeMusic/ dan otomatis terdeteksi di library — langsung bisa diputar, tanpa redeploy.</p>
            <div className="drop" onClick={() => fileRef.current?.click()} onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); setFiles([...e.dataTransfer.files].filter((f) => /\.(mp3|m4a|wav)$/i.test(f.name) || f.type.startsWith('audio'))); }}>
              <Upload size={34} />
              <strong>{files.length ? `${files.length} file dipilih` : 'Ketuk atau jatuhkan file audio'}</strong>
              <span>MP3 · M4A · WAV — maks 100 MB/file</span>
              {files.map((f) => <span key={f.name} className="file-chip"><Music2 size={14} /> {f.name}</span>)}
            </div>
            <input ref={fileRef} type="file" accept=".mp3,.m4a,.wav,audio/mpeg,audio/mp4,audio/x-m4a,audio/wav" multiple hidden onChange={(e) => { setFiles([...(e.target.files || [])]); e.target.value = ''; }} />
            {uploadPct !== null && <div className="progress"><div style={{ width: `${uploadPct}%` }} /><span>{uploadPct}%</span></div>}
            <button className="btn-primary big" disabled={!files.length || busy || !storageReady} onClick={doUpload}>{busy ? 'Mengunggah…' : 'Upload ke library'}</button>
            {!storageReady && <p className="sub">Cloudflare R2 belum terhubung — selesaikan setup env di banner atas dulu.</p>}
          </section>
        ) : route === '/playlists' ? (
          <section className="page">
            <div className="page-head"><h1>Playlists & Albums</h1><button className="btn-ghost refresh-btn" aria-label="Refresh library" title="Refresh library" disabled={refreshing} onClick={refreshLibrary}>{refreshing ? <WaveBars label="Memperbarui library" /> : <RefreshCw size={16} />}</button>
              <button className="btn-primary" onClick={() => { setNameInput(''); setDialog({ kind: 'create' }); }}><FolderPlus size={17} /> Playlist baru</button></div>
            <div className="pl-grid">
              {initialLoading && [0, 1, 2, 3].map((i) => (
                <div key={i} className="pl-card" aria-hidden="true"><div className="skel skel-cover" /><div className="skel skel-line" /><div className="skel skel-line short" /></div>
              ))}
              {playlists.map((p) => (
                <div key={p.id} className="pl-card">
                  <button className="pl-cover-btn" title={p.name} onClick={() => { setActiveId(p.id); nav('/'); }}>
                    <PlaylistCover playlist={p} />
                  </button>
                  <strong className="pl-name">{p.name}</strong>
                  <span className="pl-count">{p.is_album ? 'Album · ' : ''}{p.is_default ? tracks.length : p.track_count ?? p.track_ids.length} lagu</span>
                  <div className="pl-actions">
                    <button className="btn-ghost" onClick={() => { setActiveId(p.id); nav('/'); }}><Play size={15} /> Buka</button>
                    {!p.is_album && <button className="icon-btn" title="Cover" onClick={() => setDialog({ kind: 'cover', playlist: p })}><Palette size={16} /></button>}
                    {!p.is_default && !p.is_album && <>
                      <button className="icon-btn" title="Ganti nama" onClick={() => { setNameInput(p.name); setDialog({ kind: 'rename', playlist: p }); }}><Pencil size={16} /></button>
                      <button className="icon-btn danger" title="Hapus playlist" onClick={() => { if (confirm(`Hapus playlist "${p.name}"?`)) deletePlaylist(p); }}><Trash2 size={16} /></button>
                    </>}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : (
          <section className="page">
            <div className="search-wrap">
              <Search size={18} />
              <input value={query} placeholder="Cari lagu atau artis…" onChange={(e) => setQuery(e.target.value)}
                onFocus={() => setSearchFocus(true)} onBlur={() => setTimeout(() => setSearchFocus(false), 180)} />
              {query && <button className="icon-btn" onClick={() => setQuery('')}><X size={16} /></button>}
              {searchFocus && suggestions.length > 0 && (
                <div className="search-preview">
                  <small>{query ? 'Hasil' : 'Terbaru di library'}</small>
                  {suggestions.map((t) => (
                    <button key={t.id} onMouseDown={() => playTrack(t)}><Cover track={t} size={36} /><span><strong>{t.title}</strong>{realArtist(t.artist) && <small>{realArtist(t.artist)}</small>}</span><Play size={15} /></button>
                  ))}
                </div>
              )}
            </div>
            <div className="hero">
              {initialLoading ? <div className="skel skel-hero" aria-hidden="true" /> : <PlaylistCover playlist={active} size={150} radius={14} />}
              <div className="hero-copy"><small className="hero-kicker">{active?.is_album ? 'ALBUM' : 'PLAYLIST'}</small><h1 className="hero-title">{query ? `Hasil "${query}"` : active?.name || 'My Music'}</h1>
                {initialLoading ? <div className="skel skel-line short song-count-skel" aria-hidden="true" /> : <p className="song-count" aria-label={`${visible.length} lagu`}>{visible.length}</p>}
                <div className="hero-actions">
                  <button className="btn-primary" disabled={!visible.length} onClick={() => { setShuffle(false); setShuffleOrder([]); const first = visible.find(healthy); if (first) playTrack(first, false, true); }}><Play size={17} /> Putar</button>
                  <button className="btn-ghost shuffle-play" disabled={!shufflePool.length} onClick={() => playShuffle()}><Shuffle size={17} /> Shuffle Play</button>
                  <button className="btn-ghost shuffle-filter" title="Filter genre shuffle" aria-label="Filter genre shuffle" onClick={() => setDialog({ kind: 'exclude' })}><Filter size={17} />{excludedGenres.length > 0 && <span className="filter-badge">{excludedGenres.length}</span>}</button>
                </div>
              </div>
            </div>
            <div className="rows">
              {initialLoading && [0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="row skel-row" aria-hidden="true"><span className="row-idx" /><div className="skel skel-thumb" /><div className="row-meta"><div className="skel skel-line" /><div className="skel skel-line short" /></div></div>
              ))}
              {visible.map(trackRow)}
              {hasLoaded && !isLoadingLibrary && !visible.length && <p className="sub empty">Belum ada lagu di sini. <button className="link" onClick={() => nav('/upload')}>Upload lagu pertamamu</button></p>}
            </div>
          </section>
        )}
      </main>

      <nav className="mobile-nav">
        <button className={route === '/' ? 'on' : ''} onClick={() => nav('/')}><Home size={20} /><span>Home</span></button>
        <button className={route === '/playlists' ? 'on' : ''} onClick={() => nav('/playlists')}><Library size={20} /><span>Playlists</span></button>
        <button className={route === '/upload' ? 'on' : ''} onClick={() => nav('/upload')}><Upload size={20} /><span>Upload</span></button>
      </nav>

      <footer className="player">
        <div className="player-track" onClick={() => current && setNowOpen(true)} role={current ? "button" : undefined}>
          {current ? <><Cover track={current} size={52} /><div><strong>{current.title}</strong>{(bufferingId === current.id || realArtist(current.artist)) && <span>{bufferingId === current.id ? 'Memuat dari R2…' : realArtist(current.artist)}</span>}</div></>
            : <div><strong>Vibe Music</strong><span>Pilih lagu untuk mulai</span></div>}
        </div>
        <div className="player-center">
          <div className="player-btns">
            <button className={`icon-btn ${shuffle ? 'on' : ''}`} onClick={toggleShuffle} title="Shuffle"><Shuffle size={17} /></button>
            <button className="icon-btn" onClick={() => step(-1)} title="Sebelumnya"><SkipBack size={20} /></button>
            <button className="play-btn" onClick={toggle} title={bufferingId ? 'Memuat…' : playing ? 'Pause' : 'Play'}>{bufferingId ? <WaveBars label="Memuat lagu" /> : playing ? <Pause size={20} /> : <Play size={20} />}</button>
            <button className="icon-btn" onClick={() => step(1)} title="Berikutnya"><SkipForward size={20} /></button>
            <button className={`icon-btn ${repeat !== 'off' ? 'on' : ''}`} title="Repeat"
              onClick={() => setRepeat(repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off')}>
              {repeat === 'one' ? <Repeat1 size={17} /> : <Repeat size={17} />}</button>
          </div>
          <div className="seek">
            <span>{stamp(position)}</span>
            <input type="range" min={0} max={duration || 0} step={0.1} value={position}
              onChange={(e) => { const v = Number(e.target.value); setPosition(v); if (audio.current) audio.current.currentTime = v; }} />
            <span>{stamp(duration)}</span>
          </div>
        </div>
        <div className="player-vol">
          <button className="icon-btn" onClick={() => setVolume(volume ? 0 : 0.8)}>{volume ? <Volume2 size={18} /> : <VolumeX size={18} />}</button>
          <input type="range" min={0} max={1} step={0.01} value={volume} onChange={(e) => setVolume(Number(e.target.value))} />
        </div>
        {/* No src prop, no crossOrigin, preload="metadata" — the combination
            that played on akk's phone before the cf6e748 regression.
            startPlayback sets el.src imperatively inside the tap gesture;
            a React src prop would re-assign the same URL on re-render and
            restart resource selection, aborting play() (stuck 0:00 behind
            a pause icon). crossOrigin stays off: R2 public URLs need no
            CORS for playback, and asking for it can only fail the load. */}
        <audio ref={audio} preload="metadata" playsInline
          onTimeUpdate={(e) => { const s = Math.floor(e.currentTarget.currentTime); setPosition((p) => Math.floor(p) === s ? p : e.currentTarget.currentTime); }}
          onLoadedMetadata={(e) => { setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0); e.currentTarget.volume = volume; }}
          onDurationChange={(e) => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
          onError={(e) => { const el = e.currentTarget; if (!current || !el.src || el.dataset.trackId !== current.id) return; if (wantPlayRef.current === current.id) { setBufferingId(current.id); if (el.currentTime > 2 || lastProgressRef.current.pos > 2) void recoverPlayback(`error ${el.error?.code ?? '?'}`); return; } setPlaying(false); setBufferingId(null); setError(`${audioErrorMessage(el.error?.code)} (${BUILD_TAG})`); }}
          onWaiting={() => { if (current && wantPlayRef.current === current.id) setBufferingId(current.id); }}
          onStalled={() => { if (current && wantPlayRef.current === current.id) setBufferingId(current.id); }}
          onCanPlay={() => { setError(''); }}
          onPlaying={() => { setPlaying(true); setBufferingId(null); setError(''); }}
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={onEnded} />
      </footer>

      {nowOpen && current && (
        <div className="now-room" style={{ transform: `translateY(${dragY}px)`, transition: dragY ? 'none' : 'transform .28s ease' }}>
          {current.artwork_url && <div className="now-bg"><img src={current.artwork_url} alt="" /></div>}
          <div className="now-inner">
            <div className="now-head"
              onTouchStart={(e) => { touchY.current = e.touches[0].clientY; }}
              onTouchMove={(e) => { if (touchY.current !== null) setDragY(Math.max(0, e.touches[0].clientY - touchY.current)); }}
              onTouchEnd={() => { if (dragY > 110) setNowOpen(false); setDragY(0); touchY.current = null; }}>
              <button className="icon-btn now-close" title="Tutup" onClick={() => setNowOpen(false)}><ChevronDown size={26} /></button>
              <div className="now-from"><small>SEDANG DIPUTAR DARI</small><strong>{active?.name || 'My Music'}</strong></div>
              <span className="now-head-spacer" />
            </div>
            <div className="now-art"><Cover track={current} size={320} /></div>
            <div className="now-meta">
              <strong>{current.title}</strong>
              {(bufferingId === current.id || realArtist(current.artist) || current.album || current.genre) && <span>{bufferingId === current.id ? 'Memuat dari R2…' : [realArtist(current.artist), current.album, current.genre].filter(Boolean).join(' · ')}</span>}
            </div>
            {error && <div className="now-error">{error}<button className="icon-btn" onClick={() => setError('')}><X size={16} /></button></div>}
            <div className="now-seek">
              <input type="range" min={0} max={duration || 0} step={0.1} value={position}
                onChange={(e) => { const v = Number(e.target.value); setPosition(v); if (audio.current) audio.current.currentTime = v; }} />
              <div className="now-times"><span>{stamp(position)}</span><span>-{stamp(Math.max(0, duration - position))}</span></div>
            </div>
            <div className="now-btns">
              <button className={`icon-btn ${shuffle ? 'on' : ''}`} onClick={toggleShuffle} title="Shuffle"><Shuffle size={20} /></button>
              <button className="icon-btn big-icon" onClick={() => step(-1)} title="Sebelumnya"><SkipBack size={30} /></button>
              <button className="now-play" onClick={toggle} title={bufferingId ? 'Memuat…' : playing ? 'Pause' : 'Play'}>{bufferingId ? <WaveBars label="Memuat lagu" /> : playing ? <Pause size={30} /> : <Play size={30} />}</button>
              <button className="icon-btn big-icon" onClick={() => step(1)} title="Berikutnya"><SkipForward size={30} /></button>
              <button className={`icon-btn ${repeat !== 'off' ? 'on' : ''}`} title="Repeat"
                onClick={() => setRepeat(repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off')}>
                {repeat === 'one' ? <Repeat1 size={20} /> : <Repeat size={20} />}</button>
            </div>
            <div className="now-queue">
              <h3><ListOrdered size={17} /> Berikutnya</h3>
              {queue.slice(0, 12).map((t) => (
                <button key={t.id} className="now-q-row" onClick={() => playTrack(t)}>
                  <Cover track={t} size={42} />
                  <span><strong>{t.title}</strong>{realArtist(t.artist) && <small>{realArtist(t.artist)}</small>}</span>
                </button>
              ))}
              {!queue.length && <p className="sub">Antrean kosong.</p>}
            </div>
          </div>
        </div>
      )}
      {notice && <div className="toast"><Check size={16} /> {notice}</div>}

      {dialog?.kind === 'cover' && dialog.playlist && (
        <CoverDialog playlist={dialog.playlist} storageReady={storageReady}
          onClose={() => setDialog(null)}
          onSave={(cover) => saveCover(dialog.playlist!.id, cover)} />
      )}
      {dialog && dialog.kind !== 'cover' && (
        <div className="overlay" onClick={() => setDialog(null)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            {dialog.kind === 'exclude' ? <>
              <h2>Exclude dari shuffle</h2>
              <p className="sub">Genre yang dipilih tidak ikut Shuffle Play. Putar tetap memainkan semua.</p>
              <div className="exclude-list">{allGenres.map((g) => { const Icon = GENRE_ICONS[g] || Music2; const on = excludedGenres.includes(g); const count = tracks.filter((t) => t.genre === g).length; return <button key={g} className={on ? 'on' : ''} onClick={() => setExcludedGenres((x) => on ? x.filter((y) => y !== g) : [...x, g])}><Icon size={18} /><span>{g}</span><small>{count} lagu</small>{on && <Check size={16} />}</button>; })}</div>
              <div className="dialog-actions">
                <button className="btn-ghost" onClick={() => setExcludedGenres([])}>Reset</button>
                <button className="btn-primary" onClick={() => setDialog(null)}>Selesai</button>
              </div>
            </> : dialog.kind === 'genre' && dialog.track ? <>
              <h2>Genre — {dialog.track.title}</h2>
              <div className="genre-presets">{GENRE_PRESETS.map((g) => { const Icon = GENRE_ICONS[g] || Music2; return <button key={g} className={nameInput === g ? 'on' : ''} onClick={() => setNameInput(g)}><Icon size={15} /> {g}</button>; })}</div>
              <input autoFocus value={nameInput} placeholder="Genre custom…" maxLength={40} onChange={(e) => setNameInput(e.target.value)} />
              <div className="dialog-actions">
                <button className="btn-ghost" onClick={() => { saveGenre(dialog.track!, ''); setDialog(null); }}>Hapus genre</button>
                <button className="btn-ghost" onClick={() => setDialog(null)}>Batal</button>
                <button className="btn-primary" disabled={!nameInput.trim()} onClick={() => { saveGenre(dialog.track!, nameInput.trim()); setDialog(null); }}>Simpan</button>
              </div>
            </> : dialog.kind === 'add' ? <>
              <h2>Tambah ke playlist</h2>
              {playlists.filter((p) => !p.is_default && !p.is_album).map((p) => {
                const has = p.track_ids.includes(dialog.track!.id);
                return <button key={p.id} className="dialog-pl" onClick={() => {
                  toggleTrack(p, dialog.track!.id, has);
                  setDialog(null);
                }}><ListMusic size={17} /><span>{p.name}</span>{has && <Check size={16} className="eq" />}</button>;
              })}
              {!playlists.some((p) => !p.is_default && !p.is_album) && <p className="sub">Belum ada playlist. Buat dulu di halaman Playlists.</p>}
            </> : <>
              <h2>{dialog.kind === 'create' ? 'Playlist baru' : 'Ganti nama playlist'}</h2>
              <input autoFocus value={nameInput} placeholder="Nama playlist" onChange={(e) => setNameInput(e.target.value)} />
              <div className="dialog-actions">
                <button className="btn-ghost" onClick={() => setDialog(null)}>Batal</button>
                <button className="btn-primary" disabled={!nameInput.trim()} onClick={() => {
                  if (dialog.kind === 'create') createPlaylist(nameInput.trim());
                  else renamePlaylist(dialog.playlist!.id, nameInput.trim());
                  setDialog(null);
                }}>Simpan</button>
              </div>
            </>}
          </div>
        </div>
      )}
    </div></>
  );
}

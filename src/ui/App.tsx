import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { upload } from '@vercel/blob/client';
import { AudioLines, Check, FolderPlus, Home, Library, ListMusic, Lock, LogOut, Music2, Pause, Pencil, Play, Plus, Repeat, Repeat1, Search, Shuffle, SkipBack, SkipForward, Trash2, Upload, Volume2, VolumeX, X } from 'lucide-react';
import VibeLogoMark from './VibeLogoMark';

type Track = { id: string; title: string; artist: string; audio_url: string; artwork_url: string | null; created_at: string; folder: string };
type Playlist = { id: string; name: string; created_at: string; is_default: number; track_ids: string[] };
const stamp = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const initials = (s: string) => s.split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase();
const hue = (s: string) => [...s].reduce((a, c) => a + c.charCodeAt(0) * 7, 0) % 360;

function Cover({ track, size = 48 }: { track: Track; size?: number }) {
  return (
    <div className="cover" style={{ width: size, height: size, background: `linear-gradient(135deg,hsl(${hue(track.title)} 55% 32%),hsl(${(hue(track.title) + 60) % 360} 60% 18%))` }}>
      {track.artwork_url ? <img src={track.artwork_url} alt="" loading="lazy" onError={(e) => e.currentTarget.remove()} /> : <span>{initials(track.title)}</span>}
    </div>
  );
}
async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { ...init, headers: { 'content-type': 'application/json', ...init?.headers } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`);
  return d as T;
}

export default function App() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [pin, setPin] = useState(''); const [pinErr, setPinErr] = useState('');
  const [route, setRoute] = useState(location.pathname);
  const [tracks, setTracks] = useState<Track[]>([]); const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [blobReady, setBlobReady] = useState(true);
  const [activeId, setActiveId] = useState('default'); const [query, setQuery] = useState(''); const [searchFocus, setSearchFocus] = useState(false);
  const [current, setCurrent] = useState<Track | null>(null); const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0); const [position, setPosition] = useState(0); const [volume, setVolume] = useState(0.8);
  const [shuffle, setShuffle] = useState(false); const [repeat, setRepeat] = useState<'off' | 'all' | 'one'>('off');
  const [notice, setNotice] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<null | { kind: 'create' | 'rename' | 'add'; playlist?: Playlist; track?: Track }>(null);
  const [nameInput, setNameInput] = useState('');
  const [files, setFiles] = useState<File[]>([]); const [uploadPct, setUploadPct] = useState<number | null>(null);
  const audio = useRef<HTMLAudioElement>(null); const fileRef = useRef<HTMLInputElement>(null);

  const nav = (p: string) => { history.pushState({}, '', p); setRoute(p); };
  useEffect(() => { const f = () => setRoute(location.pathname); addEventListener('popstate', f); return () => removeEventListener('popstate', f); }, []);
  useEffect(() => { api<{ authed: boolean }>('/api/auth').then((d) => setAuthed(d.authed)).catch(() => setAuthed(false)); }, []);

  const load = useCallback(async () => {
    const [lib, staticTracks, staticPlaylists] = await Promise.all([
      api<{ blobReady: boolean; tracks: Track[]; playlists: Playlist[] }>('/api/library'),
      fetch('/static-tracks.json').then((r) => r.ok ? r.json() : []).catch(() => []),
      fetch('/static-playlists.json').then((r) => r.ok ? r.json() : []).catch(() => []),
    ]);
    setBlobReady(lib.blobReady);
    const uploaded = lib.tracks || [];
    const seen = new Set(uploaded.map((t) => t.id));
    setTracks([...uploaded, ...(staticTracks as Track[]).filter((t) => !seen.has(t.id))]);
    const base: Playlist[] = (staticPlaylists as Playlist[]).length
      ? staticPlaylists : [{ id: 'default', name: 'My Music', created_at: '', is_default: 1, track_ids: [] }];
    setPlaylists([...base.filter((p) => p.is_default), ...(lib.playlists || [])]);
  }, []);
  useEffect(() => { if (authed) load().catch((e) => setError(e.message)); }, [authed, load]);

  const act = async (payload: object) => {
    const d = await api<{ tracks: Track[]; playlists: Playlist[]; playlist?: Playlist }>('/api/library', { method: 'POST', body: JSON.stringify(payload) });
    await load(); return d;
  };
  const flash = (m: string) => { setNotice(m); setTimeout(() => setNotice(''), 3200); };

  const active = playlists.find((p) => p.id === activeId) || playlists[0];
  const visible = useMemo(() => {
    let list = active?.is_default ? tracks : tracks.filter((t) => active?.track_ids.includes(t.id));
    if (query.trim()) { const q = query.toLowerCase(); list = tracks.filter((t) => `${t.title} ${t.artist}`.toLowerCase().includes(q)); }
    return list;
  }, [tracks, active, query]);
  const suggestions = useMemo(() => query.trim() ? visible.slice(0, 6) : tracks.slice(0, 5), [query, visible, tracks]);

  const playTrack = (t: Track) => {
    if (current?.id === t.id) { toggle(); return; }
    setCurrent(t); setPosition(0);
    requestAnimationFrame(() => { audio.current?.play().then(() => setPlaying(true)).catch(() => {}); });
  };
  const toggle = () => {
    if (!audio.current || !current) return;
    if (playing) { audio.current.pause(); setPlaying(false); }
    else audio.current.play().then(() => setPlaying(true)).catch(() => {});
  };
  const step = (dir: 1 | -1) => {
    if (!visible.length) return;
    if (shuffle && dir === 1) { playTrack(visible[Math.floor(Math.random() * visible.length)]); return; }
    const i = visible.findIndex((t) => t.id === current?.id);
    const next = visible[(i + dir + visible.length) % visible.length];
    if (next) playTrack(next);
  };
  const onEnded = () => {
    if (repeat === 'one' && audio.current) { audio.current.currentTime = 0; audio.current.play(); return; }
    const i = visible.findIndex((t) => t.id === current?.id);
    if (repeat === 'off' && i === visible.length - 1 && !shuffle) { setPlaying(false); return; }
    step(1);
  };
  const submitPin = async () => {
    setPinErr('');
    try { await api('/api/auth', { method: 'POST', body: JSON.stringify({ pin }) }); setAuthed(true); setPin(''); }
    catch (e) { setPinErr((e as Error).message); }
  };
  const doUpload = async () => {
    if (!files.length) return;
    setBusy(true); setError('');
    try {
      for (const f of files) {
        const clean = f.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim();
        const parts = clean.split(/\s+-\s+/, 2);
        const blob = await upload(`vibe-music/audio/${f.name}`, f, {
          access: 'public', handleUploadUrl: '/api/upload',
          onUploadProgress: ({ percentage }) => setUploadPct(Math.round(percentage)),
        });
        await act({ action: 'track:add', url: blob.url, title: parts.length > 1 ? parts[1] : clean, artist: parts.length > 1 ? parts[0] : 'Unknown artist' });
      }
      setFiles([]); setUploadPct(null); flash('Upload selesai — lagu langsung masuk library.'); nav('/');
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); setUploadPct(null); }
  };

  if (authed === null) return <div className="gate"><div className="gate-card"><VibeLogoMark size={44} /><p>Memuat…</p></div></div>;
  if (!authed) return (
    <div className="gate"><div className="gate-card">
      <VibeLogoMark size={52} /><h1>Vibe Music</h1>
      <p>Library pribadi. Masukkan PIN untuk membuka.</p>
      <div className="pin-row"><Lock size={18} />
        <input type="password" inputMode="numeric" autoFocus value={pin} placeholder="PIN"
          onChange={(e) => setPin(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submitPin()} /></div>
      {pinErr && <p className="err">{pinErr}</p>}
      <button className="btn-primary big" onClick={submitPin}>Buka</button>
    </div></div>
  );

  const trackRow = (t: Track, i: number) => (
    <div key={t.id} className={`row ${current?.id === t.id ? 'row-active' : ''}`} onClick={() => playTrack(t)}>
      <span className="row-idx">{current?.id === t.id && playing ? <AudioLines size={16} className="eq" /> : i + 1}</span>
      <Cover track={t} />
      <div className="row-meta"><strong>{t.title}</strong><span>{t.artist}</span></div>
      <span className="row-folder">{t.folder}</span>
      <button className="icon-btn" title="Tambah ke playlist" onClick={(e) => { e.stopPropagation(); setDialog({ kind: 'add', track: t }); }}><Plus size={18} /></button>
      {t.id.startsWith('up_') && <button className="icon-btn danger" title="Hapus lagu" onClick={async (e) => { e.stopPropagation(); if (confirm(`Hapus "${t.title}"?`)) { await act({ action: 'track:delete', id: t.id }); flash('Lagu dihapus.'); } }}><Trash2 size={17} /></button>}
    </div>
  );

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><VibeLogoMark size={30} /><strong>Vibe Music</strong></div>
        <nav>
          <button className={route === '/' ? 'on' : ''} onClick={() => nav('/')}><Home size={19} /> Home</button>
          <button className={route === '/playlists' ? 'on' : ''} onClick={() => nav('/playlists')}><Library size={19} /> Playlists</button>
          <button className={route === '/upload' ? 'on' : ''} onClick={() => nav('/upload')}><Upload size={19} /> Upload</button>
        </nav>
        <div className="side-playlists">
          <div className="side-head"><span>Playlist kamu</span>
            <button className="icon-btn" title="Buat playlist" onClick={() => { setNameInput(''); setDialog({ kind: 'create' }); }}><FolderPlus size={18} /></button></div>
          {playlists.map((p) => (
            <button key={p.id} className={`side-pl ${active?.id === p.id && route === '/' ? 'on' : ''}`} onClick={() => { setActiveId(p.id); nav('/'); }}>
              <ListMusic size={17} /><span>{p.name}</span><small>{p.is_default ? tracks.length : p.track_ids.length}</small>
            </button>
          ))}
        </div>
        <button className="logout" onClick={async () => { await api('/api/auth', { method: 'DELETE' }); setAuthed(false); }}><LogOut size={17} /> Kunci</button>
      </aside>

      <main className="main">
        {!blobReady && <div className="setup-banner">Storage Blob belum terhubung — upload &amp; playlist online aktif setelah kamu buat Blob store di Vercel (Storage → Create → Blob, hubungkan ke project ini) lalu redeploy. Library bawaan tetap bisa diputar.</div>}
        {error && <div className="setup-banner err-banner">{error}<button className="icon-btn" onClick={() => setError('')}><X size={16} /></button></div>}

        {route === '/upload' ? (
          <section className="page">
            <h1>Upload musik</h1>
            <p className="sub">File tersimpan di Vercel Blob dan otomatis terdeteksi di library — langsung bisa diputar, tanpa redeploy.</p>
            <div className="drop" onClick={() => fileRef.current?.click()} onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); setFiles([...e.dataTransfer.files].filter((f) => f.type.startsWith('audio'))); }}>
              <Upload size={34} />
              <strong>{files.length ? `${files.length} file dipilih` : 'Ketuk atau jatuhkan file audio'}</strong>
              <span>MP3 · WAV · OGG · M4A · FLAC — maks 100 MB/file</span>
              {files.map((f) => <span key={f.name} className="file-chip"><Music2 size={14} /> {f.name}</span>)}
            </div>
            <input ref={fileRef} type="file" accept="audio/*" multiple hidden onChange={(e) => setFiles([...(e.target.files || [])])} />
            {uploadPct !== null && <div className="progress"><div style={{ width: `${uploadPct}%` }} /><span>{uploadPct}%</span></div>}
            <button className="btn-primary big" disabled={!files.length || busy || !blobReady} onClick={doUpload}>{busy ? 'Mengunggah…' : 'Upload ke library'}</button>
            {!blobReady && <p className="sub">Blob belum terhubung — selesaikan setup di banner atas dulu.</p>}
          </section>
        ) : route === '/playlists' ? (
          <section className="page">
            <div className="page-head"><h1>Playlists</h1>
              <button className="btn-primary" onClick={() => { setNameInput(''); setDialog({ kind: 'create' }); }}><FolderPlus size={17} /> Playlist baru</button></div>
            <div className="pl-grid">
              {playlists.map((p) => (
                <div key={p.id} className="pl-card">
                  <div className="pl-art" style={{ background: `linear-gradient(135deg,hsl(${hue(p.name)} 55% 30%),hsl(${(hue(p.name) + 70) % 360} 60% 16%))` }}><ListMusic size={30} /></div>
                  <strong>{p.name}</strong>
                  <span>{p.is_default ? tracks.length : p.track_ids.length} lagu{p.is_default ? ' · semua library' : ''}</span>
                  <div className="pl-actions">
                    <button className="btn-ghost" onClick={() => { setActiveId(p.id); nav('/'); }}><Play size={15} /> Buka</button>
                    {!p.is_default && <>
                      <button className="icon-btn" title="Ganti nama" onClick={() => { setNameInput(p.name); setDialog({ kind: 'rename', playlist: p }); }}><Pencil size={16} /></button>
                      <button className="icon-btn danger" title="Hapus playlist" onClick={async () => { if (confirm(`Hapus playlist "${p.name}"?`)) { await act({ action: 'playlist:delete', id: p.id }); flash('Playlist dihapus.'); } }}><Trash2 size={16} /></button>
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
                    <button key={t.id} onMouseDown={() => playTrack(t)}><Cover track={t} size={36} /><span><strong>{t.title}</strong><small>{t.artist}</small></span><Play size={15} /></button>
                  ))}
                </div>
              )}
            </div>
            <div className="hero">
              <div className="hero-art" style={{ background: `linear-gradient(135deg,hsl(${hue(active?.name || 'Vibe')} 55% 30%),hsl(${(hue(active?.name || 'Vibe') + 70) % 360} 60% 14%))` }}><ListMusic size={44} /></div>
              <div><small>PLAYLIST</small><h1>{query ? `Hasil "${query}"` : active?.name || 'My Music'}</h1>
                <p>{visible.length} lagu · library pribadi kamu</p>
                <button className="btn-primary" disabled={!visible.length} onClick={() => visible[0] && playTrack(visible[0])}><Play size={17} /> Putar</button>
              </div>
            </div>
            <div className="rows">
              {visible.map(trackRow)}
              {!visible.length && <p className="sub empty">Belum ada lagu di sini. <button className="link" onClick={() => nav('/upload')}>Upload lagu pertamamu</button></p>}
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
        <div className="player-track">
          {current ? <><Cover track={current} size={52} /><div><strong>{current.title}</strong><span>{current.artist}</span></div></>
            : <div><strong>Vibe Music</strong><span>Pilih lagu untuk mulai</span></div>}
        </div>
        <div className="player-center">
          <div className="player-btns">
            <button className={`icon-btn ${shuffle ? 'on' : ''}`} onClick={() => setShuffle(!shuffle)} title="Shuffle"><Shuffle size={17} /></button>
            <button className="icon-btn" onClick={() => step(-1)} title="Sebelumnya"><SkipBack size={20} /></button>
            <button className="play-btn" onClick={toggle} title={playing ? 'Pause' : 'Play'}>{playing ? <Pause size={20} /> : <Play size={20} />}</button>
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
        <audio ref={audio} src={current?.audio_url} preload="metadata"
          onTimeUpdate={(e) => setPosition(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => { setDuration(e.currentTarget.duration || 0); e.currentTarget.volume = volume; }}
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={onEnded} />
      </footer>
      {notice && <div className="toast"><Check size={16} /> {notice}</div>}

      {dialog && (
        <div className="overlay" onClick={() => setDialog(null)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            {dialog.kind === 'add' ? <>
              <h2>Tambah ke playlist</h2>
              {playlists.filter((p) => !p.is_default).map((p) => {
                const has = p.track_ids.includes(dialog.track!.id);
                return <button key={p.id} className="dialog-pl" onClick={async () => {
                  await act({ action: has ? 'playlist:remove' : 'playlist:add', id: p.id, trackId: dialog.track!.id });
                  setDialog(null); flash(has ? `Dihapus dari ${p.name}.` : `Ditambah ke ${p.name}.`);
                }}><ListMusic size={17} /><span>{p.name}</span>{has && <Check size={16} className="eq" />}</button>;
              })}
              {!playlists.some((p) => !p.is_default) && <p className="sub">Belum ada playlist. Buat dulu di halaman Playlists.</p>}
            </> : <>
              <h2>{dialog.kind === 'create' ? 'Playlist baru' : 'Ganti nama playlist'}</h2>
              <input autoFocus value={nameInput} placeholder="Nama playlist" onChange={(e) => setNameInput(e.target.value)} />
              <div className="dialog-actions">
                <button className="btn-ghost" onClick={() => setDialog(null)}>Batal</button>
                <button className="btn-primary" disabled={!nameInput.trim() || busy} onClick={async () => {
                  setBusy(true);
                  try {
                    if (dialog.kind === 'create') { const d = await act({ action: 'playlist:create', name: nameInput.trim() }); if (d.playlist) setActiveId(d.playlist.id); flash('Playlist dibuat.'); }
                    else { await act({ action: 'playlist:rename', id: dialog.playlist!.id, name: nameInput.trim() }); flash('Nama playlist diganti.'); }
                    setDialog(null);
                  } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
                }}>Simpan</button>
              </div>
            </>}
          </div>
        </div>
      )}
    </div>
  );
}

import { del } from '@vercel/blob';
import { authed, blobReady, body, json, readMeta, writeMeta } from './_lib.mjs';
import { findArtwork } from './_artwork.mjs';

// GET  -> { blobReady, tracks (uploads), playlists }
// POST { action, ... } -> playlist create/rename/delete/add/remove,
//        track register (after Blob client upload) / delete.
export default async function handler(req, res) {
  if (!authed(req)) return json(res, 401, { error: 'PIN required' });
  if (req.method === 'GET') {
    const meta = await readMeta();
    return json(res, 200, { blobReady: blobReady(), ...meta });
  }
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!blobReady()) return json(res, 503, { error: 'Blob storage belum terhubung. Buat Blob store di Vercel dashboard lalu redeploy.' });
  const b = await body(req);
  const meta = await readMeta();
  const now = new Date().toISOString();
  switch (b.action) {
    case 'track:add': {
      const track = {
        id: 'up_' + Date.now().toString(36),
        title: String(b.title || 'Untitled').slice(0, 200),
        artist: String(b.artist || 'Unknown artist').slice(0, 200),
        audio_url: String(b.url), artwork_url: b.artworkUrl || null,
        created_at: now, folder: 'Uploads',
      };
      if (!track.artwork_url) {
        try { const r = await findArtwork(track); if (r) { track.artwork_url = r.artwork_url; if (r.album) track.album = r.album; } } catch {}
      }
      meta.tracks.unshift(track);
      await writeMeta(meta);
      return json(res, 200, { track, ...meta });
    }
    case 'track:delete': {
      const t = meta.tracks.find((x) => x.id === b.id);
      meta.tracks = meta.tracks.filter((x) => x.id !== b.id);
      meta.playlists.forEach((p) => { p.track_ids = p.track_ids.filter((id) => id !== b.id); });
      await writeMeta(meta);
      if (t?.audio_url) { try { await del(t.audio_url); } catch {} }
      return json(res, 200, meta);
    }
    case 'playlist:create': {
      const playlist = { id: 'pl_' + Date.now().toString(36), name: String(b.name || 'Playlist').slice(0, 80), created_at: now, is_default: 0, track_ids: [] };
      meta.playlists.push(playlist);
      await writeMeta(meta);
      return json(res, 200, { playlist, ...meta });
    }
    case 'playlist:rename': {
      const p = meta.playlists.find((x) => x.id === b.id);
      if (p && b.name) p.name = String(b.name).slice(0, 80);
      await writeMeta(meta);
      return json(res, 200, meta);
    }
    case 'playlist:delete': {
      meta.playlists = meta.playlists.filter((x) => x.id !== b.id);
      await writeMeta(meta);
      return json(res, 200, meta);
    }
    case 'playlist:add': {
      const p = meta.playlists.find((x) => x.id === b.id);
      if (p && !p.track_ids.includes(b.trackId)) p.track_ids.push(b.trackId);
      await writeMeta(meta);
      return json(res, 200, meta);
    }
    case 'playlist:remove': {
      const p = meta.playlists.find((x) => x.id === b.id);
      if (p) p.track_ids = p.track_ids.filter((id) => id !== b.trackId);
      await writeMeta(meta);
      return json(res, 200, meta);
    }
    case 'playlist:cover': {
      const cover = b.cover && (b.cover.kind === 'image'
        ? { kind: 'image', url: String(b.cover.url || '').slice(0, 500) }
        : { kind: 'icon', icon: String(b.cover?.icon || 'music').slice(0, 30), hue: Math.min(359, Math.max(0, Number(b.cover?.hue) || 90)) });
      if (b.id === 'default') meta.defaultCover = cover;
      else { const p = meta.playlists.find((x) => x.id === b.id); if (p) p.cover = cover; }
      await writeMeta(meta);
      return json(res, 200, meta);
    }
    default:
      return json(res, 400, { error: 'Unknown action' });
  }
}

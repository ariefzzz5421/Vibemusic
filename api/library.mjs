import { authed, body, json } from './_lib.mjs';
import { deleteObject, keyFromTrack, publicObjectUrl, putObject, r2Ready, readLibrary, writeMeta } from './_r2.mjs';
import { extractEmbeddedArtwork, findArtwork } from './_artwork.mjs';

// GET  -> { storageReady, r2Ready, tracks (R2 VibeMusic/), playlists }
// POST { action, ... } -> playlist create/rename/delete/add/remove,
//        track register (after direct R2 upload) / delete.
export default async function handler(req, res) {
  if (!authed(req)) return json(res, 401, { error: 'PIN required' });
  if (req.method === 'GET') {
    try {
      const refresh = new URL(req.url || '/', 'http://localhost').searchParams.get('refresh') === '1';
      const meta = await readLibrary({ refresh });
      res.setHeader('cache-control', 'private, max-age=15');
      return json(res, 200, { storageReady: r2Ready(), r2Ready: r2Ready(), ...meta });
    } catch (error) {
      return json(res, 503, { storageReady: false, r2Ready: false, tracks: [], playlists: [], error: error.message || 'Cloudflare R2 belum bisa dibaca.' });
    }
  }
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!r2Ready()) return json(res, 503, { error: 'Cloudflare R2 belum terhubung. Periksa env R2 di Vercel lalu redeploy.' });
  const b = await body(req);
  const meta = await readLibrary();
  const now = new Date().toISOString();
  switch (b.action) {
    case 'track:add': {
      const key = String(b.key || '').replace(/^\/+/, '');
      if (!key.startsWith('VibeMusic/') || !/\.(mp3|m4a|wav)$/i.test(key)) {
        return json(res, 400, { error: 'File upload harus MP3/M4A/WAV di prefix VibeMusic/.' });
      }
      const existing = meta.tracks.find((x) => x.key === key);
      const track = {
        ...(existing || {}),
        id: existing?.id || 'up_' + Date.now().toString(36),
        key,
        title: String(b.title || existing?.title || 'Untitled').slice(0, 200),
        artist: String(b.artist || existing?.artist || 'Unknown artist').slice(0, 200),
        audio_url: publicObjectUrl(key), artwork_url: b.artworkUrl || existing?.artwork_url || null,
        created_at: existing?.created_at || now, folder: existing?.folder || 'My Music',
      };
      // Embedded cover from the uploaded file itself wins over iTunes,
      // including when replacing a broken file under the same name.
      try {
        const embedded = await extractEmbeddedArtwork(track);
        if (embedded) {
          const coverKey = `VibeMusic/covers/${track.id}.${embedded.ext}`;
          const up = await putObject({ key: coverKey, body: embedded.data, contentType: embedded.mime });
          track.artwork_url = up.url; track.artwork_source = 'embedded'; track.artwork_check_v = null;
        }
      } catch {}
      if (!track.artwork_url) {
        try { const r = await findArtwork(track); if (r) { track.artwork_url = r.artwork_url; track.artwork_source = 'itunes'; if (r.album) track.album = r.album; } } catch {}
      }
      meta.tracks = [track, ...meta.tracks.filter((x) => x.id !== track.id && x.key !== key)];
      await writeMeta(meta);
      return json(res, 200, { track, ...meta });
    }
    case 'track:genre': {
      const key = String(b.key || '').replace(/^\/+/, '');
      const t = meta.tracks.find((x) => x.id === b.id || (key && x.key === key));
      if (!t) return json(res, 404, { error: 'Lagu tidak ditemukan.' });
      const rawGenre = String(b.genre || '').trim().slice(0, 40);
      const genre = ['Orchestra','Dangdut','Pop','Rock','Pop Rock','Metal','Jazz','Classical','EDM','Hip-Hop','Anime','Instrumental','Lainnya']
        .find((g) => g.toLowerCase() === rawGenre.toLowerCase()) || rawGenre;
      t.genre = genre || null;
      await writeMeta(meta);
      return json(res, 200, { track: t, ...meta });
    }
    case 'track:delete': {
      const t = meta.tracks.find((x) => x.id === b.id);
      // Auto-discovered R2 tracks (stable r2_ ids) have no metadata entry,
      // so t is often undefined — the client sends the exact object key.
      // Without it the object was never deleted and the track resurrected
      // on the next library load (count back to 29).
      const clientKey = String(b.key || '').replace(/^\/+/, '');
      const key = (clientKey.startsWith('VibeMusic/') && /\.(mp3|m4a|wav)$/i.test(clientKey))
        ? clientKey : keyFromTrack(t);
      // Delete the R2 object FIRST and surface failures: swallowing the
      // error here is what made deletes silently not stick.
      if (!key && !t) return json(res, 404, { error: 'Lagu tidak ditemukan.' });
      if (key) {
        try { await deleteObject(key); }
        catch (error) {
          return json(res, 502, { error: `Cloudflare R2 menolak menghapus ${key}: ${error.message || 'unknown error'}` });
        }
      }
      // Best-effort: remove the extracted embedded cover with the track.
      const coverMatch = /\/(VibeMusic\/covers\/[^/?#]+)$/.exec(t?.artwork_url || '');
      if (coverMatch && t?.artwork_source === 'embedded') { try { await deleteObject(decodeURIComponent(coverMatch[1])); } catch {} }
      meta.tracks = meta.tracks.filter((x) => x.id !== b.id && (!key || x.key !== key));
      meta.playlists.forEach((p) => { p.track_ids = p.track_ids.filter((id) => id !== b.id); });
      await writeMeta(meta);
      return json(res, 200, { deleted: key || b.id, ...meta });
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

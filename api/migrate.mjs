import { put } from '@vercel/blob';
import { authed, blobReady, body, json, readMeta, writeMeta } from './_lib.mjs';
import { MANIFEST } from './_manifest.mjs';

export const maxDuration = 60;

// POST { limit } (PIN session required) — copies the next batch of
// built-in repo MP3s into Blob and registers them in library metadata.
// Idempotent: tracks already in metadata (same id) are skipped, so
// re-running never duplicates. Call until remaining === 0.
export default async function handler(req, res) {
  if (!authed(req)) return json(res, 401, { error: 'PIN required' });
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!blobReady()) return json(res, 503, { error: 'Blob storage belum terhubung / belum redeploy.' });
  const b = await body(req).catch(() => ({}));
  const limit = Math.min(Math.max(Number(b.limit) || 4, 1), 8);
  const meta = await readMeta();
  const have = new Set(meta.tracks.map((t) => t.id));
  const pending = MANIFEST.filter((t) => !have.has(t.id));
  const batch = pending.slice(0, limit);
  const migrated = [];
  const failed = [];
  for (const t of batch) {
    try {
      const r = await fetch(t.src);
      if (!r.ok) throw new Error(`source ${r.status}`);
      const blob = await put(`vibe-music/audio/${t.file}`, r.body, {
        access: 'public', contentType: 'audio/mpeg',
        addRandomSuffix: false, allowOverwrite: true,
      });
      meta.tracks.push({
        id: t.id, title: t.title, artist: t.artist,
        audio_url: blob.url, artwork_url: null,
        created_at: new Date().toISOString(), folder: t.folder,
      });
      await writeMeta(meta);
      migrated.push(t.title);
    } catch (e) {
      failed.push({ title: t.title, error: e.message });
    }
  }
  const done = MANIFEST.length - pending.length + migrated.length;
  return json(res, 200, {
    total: MANIFEST.length, done,
    remaining: MANIFEST.length - done,
    migrated, failed,
  });
}

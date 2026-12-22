import { authed, body, json } from './_lib.mjs';
import { MUSIC_PREFIX, putObject, r2Ready, readLibrary, writeMeta } from './_r2.mjs';
import { MANIFEST } from './_manifest.mjs';

export const maxDuration = 60;

// POST { limit } (PIN session required) — copies the next batch of built-in
// repo MP3s into Cloudflare R2 under VibeMusic/ and registers metadata.
// Idempotent by manifest id / R2 key; call until remaining === 0.
export default async function handler(req, res) {
  if (!authed(req)) return json(res, 401, { error: 'PIN required' });
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!r2Ready()) return json(res, 503, { error: 'Cloudflare R2 belum terhubung / belum redeploy.' });

  const b = await body(req).catch(() => ({}));
  const limit = Math.min(Math.max(Number(b.limit) || 4, 1), 8);
  const meta = await readLibrary();
  const haveIds = new Set(meta.tracks.map((t) => t.id));
  const haveKeys = new Set(meta.tracks.map((t) => t.key).filter(Boolean));
  const keyFor = (t) => `${MUSIC_PREFIX}${t.file}`;
  const pending = MANIFEST.filter((t) => !haveIds.has(t.id) && !haveKeys.has(keyFor(t)));
  const batch = pending.slice(0, limit);
  const migrated = [];
  const failed = [];

  for (const t of batch) {
    try {
      const response = await fetch(t.src);
      if (!response.ok) throw new Error(`source ${response.status}`);
      const key = keyFor(t);
      const uploaded = await putObject({
        key,
        body: Buffer.from(await response.arrayBuffer()),
        contentType: 'audio/mpeg',
      });
      meta.tracks.push({
        id: t.id,
        key,
        title: t.title,
        artist: t.artist,
        audio_url: uploaded.url,
        artwork_url: null,
        created_at: new Date().toISOString(),
        folder: t.folder,
      });
      await writeMeta(meta);
      migrated.push(t.title);
    } catch (error) {
      failed.push({ title: t.title, error: error.message });
    }
  }

  const done = MANIFEST.length - pending.length + migrated.length;
  return json(res, 200, {
    total: MANIFEST.length,
    done,
    remaining: MANIFEST.length - done,
    migrated,
    failed,
  });
}

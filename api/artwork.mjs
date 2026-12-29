import { authed, body, json } from './_lib.mjs';
import { putObject, r2Ready, readLibrary, writeMeta } from './_r2.mjs';
import { extractEmbeddedArtwork, findArtwork } from './_artwork.mjs';

export const maxDuration = 60;

// POST { limit } (PIN session) — backfills album artwork from iTunes Search
// for tracks that don't have one yet. Idempotent: tracks with artwork_url
// are skipped, unmatched tracks keep their monogram. Call until remaining 0
// (misses stay in remaining; check `missed`).
export default async function handler(req, res) {
  if (!authed(req)) return json(res, 401, { error: 'PIN required' });
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!r2Ready()) return json(res, 503, { error: 'Cloudflare R2 belum terhubung.' });
  const b = await body(req).catch(() => ({}));
  const limit = Math.min(Math.max(Number(b.limit) || 8, 1), 15);
  const meta = await readLibrary();
  const pending = meta.tracks.filter((t) => !t.artwork_url && t.artwork_check_v !== 1);
  const batch = pending.slice(0, limit);
  const matched = [], missed = [];
  for (const t of batch) {
    try {
      // 1) Embedded ID3 APIC picture from the file itself — always wins.
      const embedded = await extractEmbeddedArtwork(t).catch(() => null);
      if (embedded) {
        const key = `VibeMusic/covers/${t.id}.${embedded.ext}`;
        const up = await putObject({ key, body: embedded.data, contentType: embedded.mime });
        t.artwork_url = up.url;
        t.artwork_source = 'embedded';
        matched.push({ title: t.title, matched: 'embedded ID3 APIC', album: t.album || null });
      } else {
        // 2) iTunes match; 3) truly none -> monogram, marked checked so
        // the backfill does not retry this track on every library load.
        const r = await findArtwork(t);
        if (r) {
          t.artwork_url = r.artwork_url;
          t.artwork_source = 'itunes';
          if (r.album) t.album = r.album;
          matched.push({ title: t.title, matched: `${r.matched_title} — ${r.matched_artist}`, album: r.album });
        } else { t.artwork_check_v = 1; missed.push(t.title); }
      }
    } catch (e) {
      missed.push(`${t.title} (${e.message})`);
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  if (matched.length || missed.length) await writeMeta(meta);
  const withArt = meta.tracks.filter((t) => t.artwork_url).length;
  return json(res, 200, {
    total: meta.tracks.length, withArtwork: withArt,
    remaining: meta.tracks.filter((t) => !t.artwork_url && t.artwork_check_v !== 1).length,
    withoutArtwork: meta.tracks.length - withArt,
    matched, missed,
  });
}

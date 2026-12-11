import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { list, put } from '@vercel/blob';

// PIN: env MUSIC_PIN overrides. Fallback is a salted hash of the owner's
// chosen PIN (never stored in plaintext in the repo).
const PIN_HASH = '2c10d8e946cd3923c37008e3cee92ea190f35098427c932486a753b6ea631815';
const pinHash = (pin) => createHash('sha256').update(`vibe-music-pin:${pin}`).digest('hex');
export function pinOk(pin) {
  if (!pin) return false;
  if (process.env.MUSIC_PIN) return pin === process.env.MUSIC_PIN;
  const a = Buffer.from(pinHash(String(pin)));
  const b = Buffer.from(PIN_HASH);
  return a.length === b.length && timingSafeEqual(a, b);
}
const secret = () => process.env.MUSIC_SECRET || PIN_HASH;
export function sessionCookie() {
  const exp = Date.now() + 30 * 24 * 3600 * 1000;
  const sig = createHmac('sha256', secret()).update(String(exp)).digest('hex');
  return `vibe_session=${exp}.${sig}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${30 * 24 * 3600}`;
}
export function authed(req) {
  const raw = /(?:^|;\s*)vibe_session=([^;]+)/.exec(req.headers.cookie || '')?.[1];
  if (!raw) return false;
  const [exp, sig] = raw.split('.');
  if (!exp || Number(exp) < Date.now()) return false;
  const expect = createHmac('sha256', secret()).update(exp).digest('hex');
  return sig === expect;
}
export const blobReady = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN);

const META = 'vibe-music/library.json';
export async function readMeta() {
  if (!blobReady()) return { tracks: [], playlists: [] };
  const { blobs } = await list({ prefix: META, limit: 1 });
  if (!blobs.length) return { tracks: [], playlists: [] };
  const r = await fetch(blobs[0].url, { cache: 'no-store' });
  if (!r.ok) return { tracks: [], playlists: [] };
  const d = await r.json();
  return { ...d, tracks: d.tracks || [], playlists: d.playlists || [] };
}
export async function writeMeta(meta) {
  await put(META, JSON.stringify(meta), {
    access: 'public', contentType: 'application/json',
    addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 0,
  });
}
export const json = (res, status, body) => {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
};
export async function body(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

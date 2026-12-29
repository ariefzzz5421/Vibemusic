import { authed, body, json } from './_lib.mjs';
import { contentTypeForKey, MUSIC_PREFIX, presignUpload, publicObjectUrl, r2Ready } from './_r2.mjs';

const AUDIO_TYPES = new Set([
  'audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/x-wav', 'audio/wave',
]);
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

function safeFilename(value) {
  return String(value || '')
    .split(/[\\/]/).at(-1)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 180);
}

// POST { filename, contentType, size, kind: "audio" | "cover" }
// Returns a short-lived presigned PUT URL. The file goes browser -> R2
// directly (PutObjectCommand), bypassing the serverless body-size limit.
export default async function handler(req, res) {
  if (!authed(req)) return json(res, 401, { error: 'PIN required' });
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!r2Ready()) return json(res, 503, { error: 'Cloudflare R2 belum terhubung. Periksa env R2 di Vercel lalu redeploy.' });

  try {
    const b = await body(req);
    const filename = safeFilename(b.filename);
    const requestedType = String(b.contentType || 'application/octet-stream').toLowerCase();
    const contentType = contentTypeForKey(filename, requestedType);
    const size = Number(b.size) || 0;
    const kind = b.kind === 'cover' ? 'cover' : 'audio';

    if (!filename) return json(res, 400, { error: 'Nama file kosong.' });
    if (kind === 'audio') {
      if (!/\.(mp3|m4a|wav)$/i.test(filename) || !(AUDIO_TYPES.has(requestedType) || AUDIO_TYPES.has(contentType))) {
        return json(res, 400, { error: 'Upload lagu hanya menerima MP3, M4A, atau WAV.' });
      }
      if (size < 1024) return json(res, 400, { error: 'File audio kosong/rusak (di bawah 1 KB). Pilih file aslinya.' });
      if (size > 100 * 1024 * 1024) return json(res, 400, { error: 'File maks 100 MB.' });
    } else {
      if (!(IMAGE_TYPES.has(requestedType) || IMAGE_TYPES.has(contentType))) return json(res, 400, { error: 'Cover harus gambar JPEG, PNG, WebP, atau GIF.' });
      if (size < 1 || size > 10 * 1024 * 1024) return json(res, 400, { error: 'Gambar kosong atau di atas 10 MB.' });
    }

    const key = kind === 'cover'
      ? `${MUSIC_PREFIX}covers/${filename}`
      : `${MUSIC_PREFIX}${filename}`;
    const uploadUrl = await presignUpload({ key, contentType, size });
    return json(res, 200, { uploadUrl, key, url: publicObjectUrl(key), contentType });
  } catch (error) {
    return json(res, 400, { error: error.message || 'Upload gagal disiapkan.' });
  }
}

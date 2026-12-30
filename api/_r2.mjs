import { createHash } from 'node:crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

// Server-only Cloudflare R2 storage. Credentials are read only in API routes;
// the browser receives public object URLs and short-lived presigned PUT URLs.
// Playback uses presigned GET URLs on the S3 endpoint (stream_url), NOT the
// pub-*.r2.dev public URL: Cloudflare rate-limits r2.dev (intermittent 403 /
// connection resets mid-stream, seen as MEDIA_ERR_SRC_NOT_SUPPORTED code 4
// with readyState 0), so it must never be the primary audio source. The
// public URL stays as audio_url for artwork extraction and as a last-resort
// playback fallback on a different host.
export const MUSIC_PREFIX = 'VibeMusic/';
const META_KEY = 'vibe-music/library.json';
const AUDIO_EXT = /\.(mp3|m4a|wav)$/i;
const COVER_EXT = /\.(jpe?g|png|webp)$/i;
const CONTENT_TYPES = { mp3:'audio/mpeg', m4a:'audio/mp4', wav:'audio/wav', jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', webp:'image/webp', gif:'image/gif' };
export const contentTypeForKey = (key, fallback='application/octet-stream') => CONTENT_TYPES[String(key).split('.').at(-1)?.toLowerCase()] || fallback;

const accountId = () => process.env.R2_ACCOUNT_ID || '';
const accessKeyId = () => process.env.R2_ACCESS_KEY_ID || '';
const secretAccessKey = () => process.env.R2_SECRET_ACCESS_KEY || '';
export const r2Bucket = () => process.env.R2_BUCKET_NAME || 'vibemusic';
export const r2PublicUrl = () => (
  process.env.NEXT_PUBLIC_R2_PUBLIC_URL
  || process.env.R2_PUBLIC_URL
  || 'https://pub-981175f789964c579837a387f6a90a48.r2.dev'
).replace(/\/+$/, '');

export const r2Ready = () => Boolean(
  accountId() && accessKeyId() && secretAccessKey() && r2Bucket() && r2PublicUrl(),
);

let client;
export function r2Client() {
  if (!r2Ready()) throw new Error('Cloudflare R2 belum terhubung. Periksa env R2 di Vercel lalu redeploy.');
  client ??= new S3Client({
    region: 'auto',
    endpoint: `https://${accountId()}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: accessKeyId(),
      secretAccessKey: secretAccessKey(),
    },
  });
  return client;
}

export const buildPublicAudioUrl = (key) => `${r2PublicUrl().replace(/\/+$/, '')}/${String(key).replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/')}`;
export const publicObjectUrl = buildPublicAudioUrl;

export async function listObjects(prefix) {
  const objects = [];
  let continuationToken;
  do {
    const page = await r2Client().send(new ListObjectsV2Command({
      Bucket: r2Bucket(),
      Prefix: prefix,
      ContinuationToken: continuationToken,
    }));
    objects.push(...(page.Contents || []));
    continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (continuationToken);
  return objects;
}

const normalize = (value) => String(value || '')
  .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function parseAudioFilename(key) {
  const filename = key.split('/').filter(Boolean).at(-1) || key;
  const clean = filename.replace(AUDIO_EXT, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\d{1,3}\s*(?:[-–—._)]\s*)+/, '').trim();
  const separator = clean.indexOf(' - ');
  if (separator > 0) {
    return {
      artist: clean.slice(0, separator).trim() || 'Unknown artist',
      title: clean.slice(separator + 3).trim().replace(/^\d{1,3}\s*(?:[-–—._)]\s*)+/, '').trim() || clean,
    };
  }
  return { artist: 'Unknown artist', title: clean || 'Untitled' };
}

const stableTrackId = (key) => `r2_${createHash('sha1').update(key).digest('hex').slice(0, 20)}`;

function metaMatch(track, key, parsed) {
  if (!track) return false;
  if (track.key === key) return true;
  const filename = key.split('/').at(-1);
  try {
    const urlPath = decodeURIComponent(new URL(track.audio_url).pathname);
    if (urlPath.endsWith(`/${filename}`)) return true;
  } catch {}
  const sameTitle = normalize(track.title) === normalize(parsed.title);
  const sameArtist = normalize(track.artist) === normalize(parsed.artist);
  return sameTitle && (sameArtist || ['music', 'orchestra music', 'unknown artist'].includes(normalize(track.artist)));
}

export async function readMeta() {
  if (!r2Ready()) return { tracks: [], playlists: [] };
  try {
    const result = await r2Client().send(new GetObjectCommand({
      Bucket: r2Bucket(),
      Key: META_KEY,
    }));
    const text = await result.Body.transformToString();
    const data = JSON.parse(text);
    return { ...data, tracks: data.tracks || [], playlists: data.playlists || [] };
  } catch (error) {
    if (error?.name === 'NoSuchKey' || error?.$metadata?.httpStatusCode === 404) {
      return { tracks: [], playlists: [] };
    }
    throw error;
  }
}

let libraryCache = null;
export async function writeMeta(meta) {
  // stream_url is a short-lived presigned GET: never persist it into the
  // metadata object, it is regenerated on every library read.
  const persistedTracks = (meta.tracks || []).map(({ stream_url, ...t }) => t);
  const persisted = { ...meta, tracks: persistedTracks, playlists: (meta.playlists || []).filter((p) => !p.is_album && !String(p.id).startsWith('album_')) };
  delete persisted.albums;
  await r2Client().send(new PutObjectCommand({
    Bucket: r2Bucket(),
    Key: META_KEY,
    Body: JSON.stringify(persisted),
    ContentType: 'application/json',
    CacheControl: 'no-store',
  }));
  libraryCache = null;
}

function albumInfoForKey(key) {
  if (!key.startsWith(MUSIC_PREFIX)) return null;
  const rel = key.slice(MUSIC_PREFIX.length).split('/').filter(Boolean);
  if (rel.length < 2 || rel[0].toLowerCase() === 'covers') return null;
  const nested = rel[0].toLowerCase() === 'albums';
  if (nested && rel.length < 3) return null;
  const name = nested ? rel[1] : rel[0];
  const root = nested ? `${MUSIC_PREFIX}Albums/${name}/` : `${MUSIC_PREFIX}${name}/`;
  // Preserve actual case of Albums segment from key.
  const actualRoot = key.split('/').slice(0, nested ? 3 : 2).join('/') + '/';
  return { name, root: actualRoot || root, dir: key.slice(0, key.lastIndexOf('/') + 1) };
}

export async function listAudioTracks(meta = { tracks: [] }) {
  if (!r2Ready()) return { tracks: [], albums: [] };
  let all = await listObjects(MUSIC_PREFIX);
  let objects = all.filter((object) => object.Key && AUDIO_EXT.test(object.Key));
  if (!objects.length) {
    all = await listObjects('');
    objects = all.filter((object) => object.Key && AUDIO_EXT.test(object.Key));
  }
  const coversByDir = new Map();
  for (const object of all) {
    if (!object.Key || !COVER_EXT.test(object.Key)) continue;
    const filename = object.Key.split('/').at(-1).toLowerCase();
    if (!/^cover\.(jpe?g|png|webp)$/.test(filename)) continue;
    coversByDir.set(object.Key.slice(0, object.Key.lastIndexOf('/') + 1), buildPublicAudioUrl(object.Key));
  }

  const usedMetaIds = new Set();
  const tracks = await Promise.all(objects
    .sort((a, b) => a.Key.localeCompare(b.Key, undefined, { sensitivity: 'base', numeric: true }))
    .map(async (object) => {
      const key = object.Key;
      const parsed = parseAudioFilename(key);
      const saved = (meta.tracks || []).find(
        (track) => !usedMetaIds.has(track.id) && metaMatch(track, key, parsed),
      );
      if (saved?.id) usedMetaIds.add(saved.id);
      const album = albumInfoForKey(key);
      const folderCover = album ? (coversByDir.get(album.dir) || coversByDir.get(album.root) || null) : null;
      return {
        id: saved?.id || stableTrackId(key),
        key,
        title: parsed.title,
        artist: parsed.artist,
        audio_url: buildPublicAudioUrl(key),
        stream_url: await presignDownload(key).catch(() => null),
        artwork_url: saved?.artwork_url || folderCover || null,
        album: album?.name || saved?.album || null,
        genre: saved?.genre || null,
        artwork_source: saved?.artwork_source || null,
        artwork_check_v: saved?.artwork_check_v || null,
        created_at: saved?.created_at || object.LastModified?.toISOString() || '',
        folder: album?.name || 'My Music',
        size: object.Size || null,
        // A real song is never a few bytes. Two uploads landed as 4-byte
        // truncated ID3 headers and fail with MEDIA_ERR_SRC_NOT_SUPPORTED;
        // flag them so the UI can say so instead of stalling at 0:00.
        broken: (object.Size || 0) < 1024,
        _albumRoot: album?.root || null,
        _folderCover: folderCover,
      };
    }));

  const albumMap = new Map();
  for (const track of tracks) {
    if (!track._albumRoot) continue;
    if (!albumMap.has(track._albumRoot)) {
      albumMap.set(track._albumRoot, {
        id: `album_${createHash('sha1').update(track._albumRoot).digest('hex').slice(0, 20)}`,
        name: track.album,
        folder: track._albumRoot,
        created_at: track.created_at || '',
        is_default: 0,
        is_album: 1,
        track_ids: [],
        track_count: 0,
        cover: null,
        _folderCover: track._folderCover,
      });
    }
    const album = albumMap.get(track._albumRoot);
    album.track_ids.push(track.id);
    album.track_count = album.track_ids.length;
    if (!album._folderCover && track._folderCover) album._folderCover = track._folderCover;
  }
  const albums = [...albumMap.values()]
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))
    .map((album) => {
      const first = tracks.find((t) => t.id === album.track_ids[0]);
      const coverUrl = album._folderCover || first?.artwork_url || null;
      const { _folderCover, ...rest } = album;
      return { ...rest, cover: coverUrl ? { kind: 'image', url: coverUrl } : null, artwork_url: coverUrl };
    });
  for (const track of tracks) { delete track._albumRoot; delete track._folderCover; }
  return { tracks, albums };
}

export async function readLibrary({ refresh = false } = {}) {
  if (!refresh && libraryCache && Date.now() - libraryCache.at < 15_000) return structuredClone(libraryCache.value);
  const meta = await readMeta();
  const { tracks, albums } = await listAudioTracks(meta);
  const savedPlaylists = (meta.playlists || []).filter((p) => !p.is_album && !String(p.id).startsWith('album_'));
  const value = { ...meta, tracks, albums, playlists: [...albums, ...savedPlaylists] };
  libraryCache = { at: Date.now(), value: structuredClone(value) };
  return value;
}

// Presigned GET on the S3 endpoint for playback. 12h is plenty: the library
// (and therefore fresh stream_urls) reloads on every app open, and the
// player refreshes the library once before giving up on a failed source.
export async function presignDownload(key) {
  const command = new GetObjectCommand({ Bucket: r2Bucket(), Key: key });
  return getSignedUrl(r2Client(), command, { expiresIn: 12 * 3600 });
}

export async function presignUpload({ key, contentType, size }) {
  const command = new PutObjectCommand({
    Bucket: r2Bucket(),
    Key: key,
    ContentType: contentTypeForKey(key, contentType),
    // Bind the exact byte length into the signature: a truncated PUT
    // (the failure that left 4-byte songs in R2) is rejected by R2
    // instead of silently storing a corrupt file.
    ...(size > 0 ? { ContentLength: size } : {}),
  });
  return getSignedUrl(r2Client(), command, { expiresIn: 15 * 60 });
}

export async function putObject({ key, body, contentType }) {
  await r2Client().send(new PutObjectCommand({
    Bucket: r2Bucket(),
    Key: key,
    Body: body,
    ContentType: contentTypeForKey(key, contentType),
  }));
  return { key, url: publicObjectUrl(key) };
}

export async function deleteObject(key) {
  if (!key) return;
  await r2Client().send(new DeleteObjectCommand({
    Bucket: r2Bucket(),
    Key: key,
  }));
}

export function keyFromTrack(track) {
  if (track?.key) return track.key;
  try {
    const url = new URL(track.audio_url);
    if (`${url.origin}` === r2PublicUrl()) return decodeURIComponent(url.pathname.replace(/^\/+/, ''));
  } catch {}
  return null;
}

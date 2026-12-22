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
export const MUSIC_PREFIX = 'VibeMusic/';
const META_KEY = 'vibe-music/library.json';
const AUDIO_EXT = /\.(mp3|m4a)$/i;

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

export const publicObjectUrl = (key) => `${r2PublicUrl()}/${encodeURI(key)}`;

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
  const clean = filename.replace(AUDIO_EXT, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  const separator = clean.indexOf(' - ');
  if (separator > 0) {
    return {
      artist: clean.slice(0, separator).trim() || 'Unknown artist',
      title: clean.slice(separator + 3).trim() || clean,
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

export async function writeMeta(meta) {
  await r2Client().send(new PutObjectCommand({
    Bucket: r2Bucket(),
    Key: META_KEY,
    Body: JSON.stringify(meta),
    ContentType: 'application/json',
    CacheControl: 'no-store',
  }));
}

export async function listAudioTracks(meta = { tracks: [] }) {
  if (!r2Ready()) return [];
  let objects = (await listObjects(MUSIC_PREFIX))
    .filter((object) => object.Key && AUDIO_EXT.test(object.Key));
  if (!objects.length) {
    // Fallback for a bucket whose songs were uploaded at the root.
    objects = (await listObjects(''))
      .filter((object) => object.Key && AUDIO_EXT.test(object.Key));
  }

  const usedMetaIds = new Set();
  return objects
    .sort((a, b) => a.Key.localeCompare(b.Key, undefined, { sensitivity: 'base' }))
    .map((object) => {
      const key = object.Key;
      const parsed = parseAudioFilename(key);
      const saved = (meta.tracks || []).find(
        (track) => !usedMetaIds.has(track.id) && metaMatch(track, key, parsed),
      );
      if (saved?.id) usedMetaIds.add(saved.id);
      const parts = key.split('/').filter(Boolean);
      const folder = parts.length > 2 ? parts.at(-2) : 'My Music';
      return {
        id: saved?.id || stableTrackId(key),
        key,
        title: parsed.title,
        artist: parsed.artist,
        audio_url: publicObjectUrl(key),
        artwork_url: saved?.artwork_url || null,
        album: saved?.album || null,
        created_at: saved?.created_at || object.LastModified?.toISOString() || '',
        folder: saved?.folder && saved.folder !== 'Uploads' ? saved.folder : folder,
        size: object.Size || null,
      };
    });
}

export async function readLibrary() {
  const meta = await readMeta();
  const tracks = await listAudioTracks(meta);
  return { ...meta, tracks, playlists: meta.playlists || [] };
}

export async function presignUpload({ key, contentType }) {
  const command = new PutObjectCommand({
    Bucket: r2Bucket(),
    Key: key,
    ContentType: contentType,
  });
  return getSignedUrl(r2Client(), command, { expiresIn: 15 * 60 });
}

export async function putObject({ key, body, contentType }) {
  await r2Client().send(new PutObjectCommand({
    Bucket: r2Bucket(),
    Key: key,
    Body: body,
    ContentType: contentType,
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

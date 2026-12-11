import { handleUpload } from '@vercel/blob/client';
import { authed, body, json } from './_lib.mjs';

// Client-upload token route: audio goes browser -> Blob directly,
// bypassing the serverless body-size limit.
export default async function handler(req, res) {
  if (!authed(req)) return json(res, 401, { error: 'PIN required' });
  try {
    const result = await handleUpload({
      body: await body(req),
      request: req,
      onBeforeGenerateToken: async () => ({
        allowedContentTypes: ['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/mp4', 'audio/x-m4a', 'audio/flac', 'audio/aac', 'audio/webm', 'image/jpeg', 'image/png', 'image/webp', 'image/gif'],
        maximumSizeInBytes: 100 * 1024 * 1024,
        addRandomSuffix: true,
      }),
      onUploadCompleted: async () => {},
    });
    return json(res, 200, result);
  } catch (e) {
    return json(res, 400, { error: e.message || 'Upload gagal' });
  }
}

import { authed, body, json, pinOk, sessionCookie } from './_lib.mjs';
import { readLibrary } from './_r2.mjs';

export default async function handler(req, res) {
  if (req.method === 'GET') {
    // Track count only (no titles/URLs) so the PIN screen can show
    // "N lagu" instead of descriptive text. Null if R2 is unreadable.
    let trackCount = null;
    try { trackCount = (await readLibrary()).tracks.length; } catch {}
    return json(res, 200, { authed: authed(req), trackCount });
  }
  if (req.method === 'POST') {
    const { pin } = await body(req);
    if (!pinOk(pin)) return json(res, 401, { error: 'PIN salah.' });
    res.setHeader('set-cookie', sessionCookie());
    return json(res, 200, { authed: true });
  }
  if (req.method === 'DELETE') {
    res.setHeader('set-cookie', 'vibe_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
    return json(res, 200, { authed: false });
  }
  return json(res, 405, { error: 'Method not allowed' });
}

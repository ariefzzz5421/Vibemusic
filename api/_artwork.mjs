// Shared artwork matcher: iTunes Search, careful title+artist verification.
const norm = (s) => String(s || '').toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/['’]/g, '')
  .replace(/\b(official|music|video|audio|lyric|lyrics|hd|remaster(?:ed)?|live|version|feat\.?|ft\.?)\b/g, ' ')
  .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');

// Curated parse for tracks whose artist field is a folder placeholder.
const OVERRIDES = {
  'Ada Yang Hilang': null, // unknown artist, title-only search is risky -> handled below
  'Coldplay Yellow': { title: 'Yellow', artist: 'Coldplay' },
  'Everything I Do I Do It For You': { title: '(Everything I Do) I Do It for You', artist: 'Bryan Adams' },
  'Ipang Sekali Lagi': { title: 'Sekali Lagi', artist: 'Ipang' },
  'Kita Lawan Mereka': null,
  'Metallica Nothing Else Matters': { title: 'Nothing Else Matters', artist: 'Metallica' },
  "Nothing's Gonna Change My Love For You": { title: "Nothing's Gonna Change My Love for You", artist: 'George Benson' },
  'Queen Bohemian Rhapsody': { title: 'Bohemian Rhapsody', artist: 'Queen' },
  'Sheila On 7 Melompat Lebih Tinggi': { title: 'Melompat Lebih Tinggi', artist: 'Sheila On 7' },
  'Sheila On 7 Sahabat Sejati': { title: 'Sahabat Sejati', artist: 'Sheila On 7' },
  'Sheila on 7 Dan': { title: 'Dan', artist: 'Sheila On 7' },
  'Stand Here Alone Hilang Harapan': { title: 'Hilang Harapan', artist: 'Stand Here Alone' },
  'Wanita Masih Banyak': null,
  'Swan Lake': { title: 'Swan Lake', artist: 'Orchestra', term: 'Swan Lake Tchaikovsky' },
  'Waltz of The Flowers': { title: 'Waltz of the Flowers', artist: 'Orchestra', term: 'Waltz of the Flowers Tchaikovsky' },
  "One Man's Dream": { title: "One Man's Dream", artist: 'Yanni' },
  'Return to Versailles': 'skip',
  'Man of the World': 'skip',
};

export function parseTrack(t) {
  if (OVERRIDES[t.title] === 'skip') return { title: t.title, artist: '', skip: true };
  if (OVERRIDES[t.title]) return OVERRIDES[t.title];
  let title = t.title.replace(/\s*\((official[^)]*|live)\)\s*/gi, ' ').replace(/\s+(?=\S*\d)(?=\S*[A-Za-z])\S{6,}(?:\s+\S{1,4})?\s*$/, '').trim();
  const artist = ['Music', 'Orchestra Music', 'Unknown artist'].includes(t.artist) ? '' : t.artist;
  return { title, artist };
}

const titleOk = (want, got) => {
  const w = norm(want), g = norm(got);
  if (!w || !g) return false;
  if (w === g || w.replace(/ /g, '') === g.replace(/ /g, '')) return true;
  // allow suffix/prefix variants like "Dan" vs "Dan..." but require word boundary containment
  return g.startsWith(w + ' ') || w.startsWith(g + ' ');
};
const artistOk = (want, got) => {
  if (!want) return true; // title-only mode, stricter title check applied by caller
  const w = norm(want), g = norm(got);
  return w === g || g.includes(w) || w.includes(g);
};

export async function findArtwork(track) {
  const { title, artist, skip, term: termOverride } = parseTrack(track);
  if (skip) return null;
  const term = termOverride || (artist ? `${artist} ${title}` : title);
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&entity=song&limit=25&country=ID`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`iTunes ${r.status}`);
  const d = await r.json();
  for (const x of d.results || []) {
    if (!x.artworkUrl100) continue;
    if (!titleOk(title, x.trackName)) continue;
    if (!artistOk(artist, x.artistName)) continue;
    if (!artist && norm(title).replace(/ /g, '') !== norm(x.trackName).replace(/ /g, '')) continue; // title-only: exact only
    return {
      artwork_url: x.artworkUrl100.replace('100x100bb', '600x600bb'),
      matched_title: x.trackName, matched_artist: x.artistName, album: x.collectionName || null,
    };
  }
  return null;
}

// Embedded cover extraction: ID3v2 APIC (v2.3/v2.4) and PIC (v2.2) frames
// read straight from the audio file in R2 via ranged requests — only the
// tag bytes are downloaded, never the whole song. Returns { data, mime,
// ext } or null when the file truly carries no embedded picture.
async function fetchRange(url, start, end) {
  const r = await fetch(url, { headers: { Range: `bytes=${start}-${end}`, 'user-agent': 'Mozilla/5.0 VibeMusic' } });
  if (!r.ok && r.status !== 206) throw new Error(`R2 range ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}
const syncsafe = (b, o) => ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f);
export async function extractEmbeddedArtwork(track) {
  if (!track?.audio_url || !/\.mp3($|\?)/i.test(track.audio_url)) return null;
  const head = await fetchRange(track.audio_url, 0, 9);
  if (head.length < 10 || head.toString('latin1', 0, 3) !== 'ID3') return null;
  const major = head[3];
  const tagSize = syncsafe(head, 6);
  if (!tagSize || tagSize > 16 * 1024 * 1024) return null;
  const tag = await fetchRange(track.audio_url, 0, 10 + tagSize - 1);
  let off = 10;
  if (head[5] & 0x40) { // extended header
    off += major === 4 ? syncsafe(tag, off) : 4 + tag.readUInt32BE(off);
  }
  while (off + (major === 2 ? 6 : 10) <= tag.length) {
    const id = tag.toString('latin1', off, off + (major === 2 ? 3 : 4));
    if (!/^[A-Z0-9]+$/.test(id)) break;
    const size = major === 2
      ? (tag[off + 3] << 16) | (tag[off + 4] << 8) | tag[off + 5]
      : major === 4 ? syncsafe(tag, off + 4) : tag.readUInt32BE(off + 4);
    const frameStart = off + (major === 2 ? 6 : 10);
    if (size <= 0 || frameStart + size > tag.length) break;
    if (id === 'APIC' || id === 'PIC') {
      const f = tag.subarray(frameStart, frameStart + size);
      const encoding = f[0];
      let p = 1, mime = '';
      if (id === 'PIC') { mime = f.toString('latin1', 1, 4).toLowerCase() === 'png' ? 'image/png' : 'image/jpeg'; p = 4; }
      else {
        const mimeEnd = f.indexOf(0, 1);
        if (mimeEnd < 0) return null;
        mime = f.toString('latin1', 1, mimeEnd).toLowerCase() || 'image/jpeg';
        p = mimeEnd + 1;
      }
      p += 1; // picture type byte
      // description, null-terminated (double null for UTF-16)
      if (encoding === 1 || encoding === 2) {
        while (p + 1 < f.length && !(f[p] === 0 && f[p + 1] === 0)) p += 2;
        p += 2;
      } else {
        const dEnd = f.indexOf(0, p);
        if (dEnd < 0) return null;
        p = dEnd + 1;
      }
      const data = f.subarray(p);
      if (data.length < 100) return null;
      const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
      return { data: Buffer.from(data), mime: ext === 'jpg' ? 'image/jpeg' : mime, ext };
    }
    off = frameStart + size;
  }
  return null;
}

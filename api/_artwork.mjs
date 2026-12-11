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

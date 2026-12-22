import {
  PUBLIC_DOMAIN_HYMNS,
  type OfflineSongOrigin,
  type OfflineSongRecord,
} from '../data/publicDomainHymns';
import { formatLyricsIntoSlides } from './lyricFormatter';

const OFFLINE_SONGS_KEY = 'selahcue_offline_songs_v1';
const SEARCH_MODE_KEY = 'selahcue_semantic_search_mode_v1';
const MAX_CACHED_SONGS = 120;

export type SemanticSearchMode = 'offline' | 'online';

export function getSavedSearchMode(): SemanticSearchMode {
  try {
    const raw = window.localStorage.getItem(SEARCH_MODE_KEY);
    return raw === 'online' ? 'online' : 'offline';
  } catch {
    return 'offline';
  }
}

export function saveSearchMode(mode: SemanticSearchMode): void {
  try {
    window.localStorage.setItem(SEARCH_MODE_KEY, mode);
  } catch {
    // Ignore storage quota errors
  }
}

function normalizeKey(title: string, artist: string): string {
  return `${title.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ')}|${artist
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')}`;
}

function readStoredSongs(): OfflineSongRecord[] {
  try {
    const raw = window.localStorage.getItem(OFFLINE_SONGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is OfflineSongRecord =>
        item &&
        typeof item.id === 'string' &&
        typeof item.title === 'string' &&
        typeof item.lyrics === 'string' &&
        Array.isArray(item.slides),
    );
  } catch {
    return [];
  }
}

function writeStoredSongs(songs: OfflineSongRecord[]): void {
  try {
    window.localStorage.setItem(OFFLINE_SONGS_KEY, JSON.stringify(songs));
  } catch {
    // If quota is exceeded, trim oldest cached entries and retry once
    const imported = songs.filter((s) => s.origin === 'imported');
    const cached = songs
      .filter((s) => s.origin === 'cached')
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, Math.max(10, Math.floor(MAX_CACHED_SONGS / 2)));
    try {
      window.localStorage.setItem(OFFLINE_SONGS_KEY, JSON.stringify([...imported, ...cached]));
    } catch {
      // Ignore if still unable to persist
    }
  }
}

/**
 * Returns all offline songs (stored imported + auto-cached + starter public-domain hymns).
 */
export function loadAllOfflineSongs(): OfflineSongRecord[] {
  const stored = readStoredSongs();
  const seen = new Set(stored.map((s) => normalizeKey(s.title, s.artist)));
  const merged = [...stored];
  for (const hymn of PUBLIC_DOMAIN_HYMNS) {
    const key = normalizeKey(hymn.title, hymn.artist);
    if (!seen.has(key)) merged.push(hymn);
  }
  return merged;
}

/**
 * Adds or updates a song in the local offline song store.
 * Imported songs never get evicted when trimming the online cache.
 */
export function saveOfflineSong(input: {
  title: string;
  artist?: string;
  lyrics: string;
  origin: Exclude<OfflineSongOrigin, 'public_domain'>;
  sourceUrl?: string;
}): OfflineSongRecord {
  const title = input.title.trim();
  const artist = (input.artist || '').trim();
  const lyrics = input.lyrics.trim();
  const slides = formatLyricsIntoSlides(lyrics, title, artist || undefined);
  const key = normalizeKey(title, artist);
  const stored = readStoredSongs();

  const existingIdx = stored.findIndex((s) => normalizeKey(s.title, s.artist) === key);
  const record: OfflineSongRecord = {
    id:
      existingIdx >= 0
        ? stored[existingIdx].id
        : `${input.origin}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    artist,
    origin: existingIdx >= 0 && stored[existingIdx].origin === 'imported' ? 'imported' : input.origin,
    lyrics,
    slides,
    sourceUrl: input.sourceUrl || (existingIdx >= 0 ? stored[existingIdx].sourceUrl : undefined),
    updatedAt: Date.now(),
  };

  if (existingIdx >= 0) {
    stored[existingIdx] = record;
  } else {
    stored.unshift(record);
  }

  // Cap cached songs while always keeping all imported songs
  const imported = stored.filter((s) => s.origin === 'imported');
  const cached = stored
    .filter((s) => s.origin === 'cached')
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_CACHED_SONGS);

  writeStoredSongs([...imported, ...cached]);
  return record;
}

export function removeOfflineSong(id: string): void {
  const stored = readStoredSongs().filter((s) => s.id !== id);
  writeStoredSongs(stored);
}

/**
 * Parses a ChordPro (.cho / .chopro / .chordpro) file into clean title, artist, and lyrics.
 */
function parseChordProSong(raw: string, fallbackTitle: string): {
  title: string;
  artist: string;
  lyrics: string;
} {
  let title = fallbackTitle;
  let artist = '';
  const outputLines: string[] = [];

  for (const rawLine of raw.replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.trim();
    const directiveMatch = line.match(/^\{([^:}]+)(?::\s*([^}]*))?\}$/);
    if (directiveMatch) {
      const key = directiveMatch[1].trim().toLowerCase();
      const val = (directiveMatch[2] || '').trim();
      if (key === 'title' || key === 't') {
        if (val) title = val;
      } else if (key === 'artist' || key === 'subtitle' || key === 'st' || key === 'composer' || key === 'a') {
        if (val && !artist) artist = val;
      } else if (key === 'comment' || key === 'c' || key === 'comment_italic' || key === 'ci') {
        if (val) {
          if (outputLines.length > 0 && outputLines[outputLines.length - 1] !== '') {
            outputLines.push('');
          }
          outputLines.push(`[${val}]`);
        }
      } else if (key === 'soc' || key === 'start_of_chorus') {
        if (outputLines.length > 0 && outputLines[outputLines.length - 1] !== '') outputLines.push('');
        outputLines.push(val ? `[${val}]` : '[Chorus]');
      } else if (key === 'sov' || key === 'start_of_verse') {
        if (outputLines.length > 0 && outputLines[outputLines.length - 1] !== '') outputLines.push('');
        outputLines.push(val ? `[${val}]` : '[Verse]');
      } else if (key === 'sob' || key === 'start_of_bridge') {
        if (outputLines.length > 0 && outputLines[outputLines.length - 1] !== '') outputLines.push('');
        outputLines.push(val ? `[${val}]` : '[Bridge]');
      } else if (key === 'eoc' || key === 'eov' || key === 'eob' || key.startsWith('end_of_')) {
        if (outputLines.length > 0 && outputLines[outputLines.length - 1] !== '') outputLines.push('');
      }
      continue;
    }

    if (!line) {
      if (outputLines.length > 0 && outputLines[outputLines.length - 1] !== '') {
        outputLines.push('');
      }
      continue;
    }
    outputLines.push(line);
  }

  return { title, artist, lyrics: outputLines.join('\n').trim() };
}

/**
 * Parses OpenLyrics XML safely via DOMParser textContent extraction (no raw HTML injection).
 */
function parseOpenLyricsXml(raw: string, fallbackTitle: string): {
  title: string;
  artist: string;
  lyrics: string;
} {
  const parser = new DOMParser();
  const doc = parser.parseFromString(raw, 'application/xml');
  const parseErr = doc.querySelector('parsererror');
  if (parseErr) {
    throw new Error('Invalid OpenLyrics XML syntax. Please verify the file is well-formed XML.');
  }

  const titleEl = doc.getElementsByTagName('title')[0];
  const title = (titleEl?.textContent || '').trim() || fallbackTitle;

  const authorEls = Array.from(doc.getElementsByTagName('author'));
  const artist = authorEls
    .map((el) => (el.textContent || '').trim())
    .filter(Boolean)
    .join(', ');

  const verses = Array.from(doc.getElementsByTagName('verse'));
  if (verses.length === 0) {
    throw new Error('No <verse> blocks found in this OpenLyrics XML file.');
  }

  const blocks: string[] = [];
  for (const verse of verses) {
    const rawName = (verse.getAttribute('name') || '').trim();
    const label = rawName
      ? rawName
          .replace(/^v/i, 'Verse ')
          .replace(/^c/i, 'Chorus ')
          .replace(/^b/i, 'Bridge ')
          .replace(/^p/i, 'Pre-Chorus ')
          .replace(/^e/i, 'Ending ')
          .trim()
      : '';
    const lineEls = Array.from(verse.getElementsByTagName('lines'));
    const textParts: string[] = [];

    if (lineEls.length > 0) {
      for (const lineEl of lineEls) {
        // Convert <br/> markers cleanly into newlines using safe DOM node traversal
        const walker = (node: Node): string => {
          if (node.nodeType === Node.TEXT_NODE) return node.textContent || '';
          if (node.nodeType === Node.ELEMENT_NODE) {
            const tag = (node as Element).tagName.toLowerCase();
            if (tag === 'br') return '\n';
            return Array.from(node.childNodes).map(walker).join('');
          }
          return '';
        };
        const part = walker(lineEl).trim();
        if (part) textParts.push(part);
      }
    } else {
      const fallback = (verse.textContent || '').trim();
      if (fallback) textParts.push(fallback);
    }

    if (textParts.length > 0) {
      blocks.push(label ? `[${label}]\n${textParts.join('\n')}` : textParts.join('\n'));
    }
  }

  return { title, artist, lyrics: blocks.join('\n\n').trim() };
}

/**
 * Parses an uploaded song file (TXT, ChordPro, or OpenLyrics XML) into an offline song record.
 */
export function parseImportedSongFile(
  content: string,
  fileName: string,
): { title: string; artist: string; lyrics: string } {
  if (!content || !content.trim()) {
    throw new Error(`"${fileName}" is empty.`);
  }
  if (content.length > 250_000) {
    throw new Error(`"${fileName}" is too large (maximum 250 KB per song file).`);
  }

  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  const baseName = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Imported Song';
  const trimmed = content.trim();

  if (ext === 'xml' || trimmed.startsWith('<?xml') || trimmed.startsWith('<song')) {
    return parseOpenLyricsXml(trimmed, baseName);
  }

  if (
    ext === 'cho' ||
    ext === 'chopro' ||
    ext === 'chordpro' ||
    /\{(?:title|t|soc|sov|start_of_chorus|comment|c):/i.test(trimmed)
  ) {
    const parsed = parseChordProSong(trimmed, baseName);
    if (!parsed.lyrics) {
      throw new Error(`No lyric lines detected in ChordPro file "${fileName}".`);
    }
    return parsed;
  }

  // Plain text file: allow optional "Title: ..." / "Artist: ..." header lines
  const lines = trimmed.replace(/\r\n/g, '\n').split('\n');
  let title = baseName;
  let artist = '';
  let bodyStart = 0;

  for (let i = 0; i < Math.min(4, lines.length); i++) {
    const line = lines[i].trim();
    const tMatch = line.match(/^title\s*:\s*(.+)$/i);
    const aMatch = line.match(/^(?:artist|author|by|composer)\s*:\s*(.+)$/i);
    if (tMatch) {
      title = tMatch[1].trim();
      bodyStart = i + 1;
    } else if (aMatch) {
      artist = aMatch[1].trim();
      bodyStart = i + 1;
    } else if (!line) {
      bodyStart = i + 1;
    } else {
      break;
    }
  }

  const lyrics = lines.slice(bodyStart).join('\n').trim();
  if (!lyrics) {
    throw new Error(`No lyric lines found in "${fileName}".`);
  }
  return { title, artist, lyrics };
}

/**
 * Ranks offline songs quickly with weighted title, artist, exact-phrase, and token overlap scoring.
 */
export function searchOfflineSongs(
  query: string,
  songs: OfflineSongRecord[],
  limit = 20,
): Array<{ song: OfflineSongRecord; score: number }> {
  const q = query.trim().toLowerCase();
  if (!q) {
    return songs.slice(0, limit).map((song) => ({ song, score: 1 }));
  }

  const tokens = Array.from(
    new Set(
      q
        .replace(/[^a-z0-9\s']/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 2),
    ),
  );
  if (tokens.length === 0) return [];

  const scored: Array<{ song: OfflineSongRecord; score: number }> = [];

  for (const song of songs) {
    const titleL = song.title.toLowerCase();
    const artistL = song.artist.toLowerCase();
    const lyricsL = song.lyrics.toLowerCase();
    const combined = `${titleL} ${artistL} ${lyricsL}`;

    let raw = 0;
    if (titleL === q) raw += 100;
    else if (titleL.includes(q)) raw += 58;
    if (artistL.includes(q)) raw += 36;
    if (lyricsL.includes(q)) raw += 44;

    let matchedTokens = 0;
    for (const tok of tokens) {
      if (titleL.includes(tok)) {
        raw += 18;
        matchedTokens++;
      } else if (artistL.includes(tok)) {
        raw += 10;
        matchedTokens++;
      } else if (combined.includes(tok)) {
        raw += 7;
        matchedTokens++;
      }
    }

    if (raw > 0) {
      const coverage = matchedTokens / tokens.length;
      const normScore = Math.min(0.99, Math.max(0.25, (raw / 120) * 0.65 + coverage * 0.35));
      if (coverage >= 0.4 || titleL.includes(q) || lyricsL.includes(q) || artistL.includes(q)) {
        scored.push({ song, score: normScore });
      }
    }
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}

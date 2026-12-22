import type { SlideItem } from '../types';

/**
 * Strips LRC timestamp markers (e.g. [01:23.45], <00:12.3>) from synchronized lyrics.
 */
export function stripLrcTimestamps(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) =>
      line
        .replace(/^\s*(?:\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]\s*)+/g, '')
        .replace(/<\d{1,2}:\d{2}(?:[.:]\d{1,3})?>/g, '')
        .replace(/^\[(?:ar|ti|al|by|offset|length|re|ve):.*\]$/i, '')
        .trimEnd(),
    )
    .join('\n')
    .trim();
}

/**
 * Strips ChordPro inline chords (e.g. [G], [D/F#], [Am7], [Cmaj7]) while keeping
 * section headers like [Chorus], [Verse 1], [Bridge] untouched.
 */
export function stripInlineChords(text: string): string {
  const CHORD_RE =
    /\[(?:[A-G][#b]?(?:maj|min|m|dim|aug|sus|add|M)?\d*(?:[#b]\d+)*(?:\/[A-G][#b]?)?)\]/g;
  return text.replace(CHORD_RE, '').replace(/[ \t]{2,}/g, ' ');
}

const SECTION_HEADER_RE =
  /^\s*(?:\[|\(|\{)?\s*(verse|chorus|pre[- ]?chorus|bridge|outro|intro|tag|refrain|coda|interlude|hook|vamp|ending|stanza)(?:\s+[0-9a-z]+)?\s*(?:\]|\)|\})?\s*:?\s*$/i;

function normalizeSectionLabel(raw: string): string {
  const cleaned = raw.trim().replace(/^[[({]\s*/, '').replace(/\s*[:\])}]$/, '').trim();
  return cleaned
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
}

function splitBlockIntoChunks(lines: string[], minLines = 2, maxLines = 4): string[][] {
  if (lines.length <= maxLines) return [lines];

  const chunks: string[][] = [];
  let i = 0;
  while (i < lines.length) {
    const remaining = lines.length - i;
    if (remaining <= maxLines) {
      chunks.push(lines.slice(i));
      break;
    }
    // Avoid leaving a lonely 1-line orphan slide (e.g., 5 lines -> 3 + 2, 6 -> 3 + 3)
    if (remaining === maxLines + 1) {
      const splitAt = Math.ceil(remaining / 2);
      chunks.push(lines.slice(i, i + splitAt));
      i += splitAt;
    } else if (remaining === 6) {
      chunks.push(lines.slice(i, i + 3));
      i += 3;
    } else {
      const take = remaining >= minLines + maxLines ? maxLines : Math.ceil(remaining / 2);
      chunks.push(lines.slice(i, i + take));
      i += take;
    }
  }
  return chunks;
}

/**
 * Converts raw song lyrics (plain text, LRC, or ChordPro) into clean,
 * sanctuary-ready 2–4 line projection slides with optional section labels.
 */
export function formatLyricsIntoSlides(
  rawLyrics: string,
  songTitle: string,
  artist?: string,
  options?: { maxLinesPerSlide?: number },
): SlideItem[] {
  const maxLines = Math.max(2, Math.min(4, options?.maxLinesPerSlide ?? 4));
  const cleaned = stripInlineChords(stripLrcTimestamps(rawLyrics))
    .replace(/\r\n/g, '\n')
    .trim();

  if (!cleaned) return [];

  const blocks = cleaned.split(/\n{2,}/);
  const sections: Array<{ label: string; lines: string[] }> = [];
  let pendingLabel = '';

  for (const rawBlock of blocks) {
    const rawLines = rawBlock
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (rawLines.length === 0) continue;

    let currentLabel = pendingLabel;
    pendingLabel = '';
    const lyricLines: string[] = [];

    for (const line of rawLines) {
      // Handle ChordPro section directives already normalized like "Chorus:" or "[Verse 1]"
      if (SECTION_HEADER_RE.test(line)) {
        if (lyricLines.length > 0) {
          sections.push({ label: currentLabel, lines: [...lyricLines] });
          lyricLines.length = 0;
        }
        currentLabel = normalizeSectionLabel(line);
      } else {
        lyricLines.push(line);
      }
    }

    if (lyricLines.length > 0) {
      sections.push({ label: currentLabel, lines: lyricLines });
    } else if (currentLabel) {
      pendingLabel = currentLabel;
    }
  }

  const slides: SlideItem[] = [];
  const footerText = artist ? `${songTitle} · ${artist}` : songTitle;
  let verseFallbackNum = 1;

  for (const sec of sections) {
    const baseLabel = sec.label || `Verse ${verseFallbackNum++}`;
    const chunks = splitBlockIntoChunks(sec.lines, 2, maxLines);
    chunks.forEach((chunk, chunkIdx) => {
      const label = chunks.length > 1 ? `${baseLabel} (${chunkIdx + 1}/${chunks.length})` : baseLabel;
      slides.push({
        id: `ly-${slides.length + 1}`,
        label,
        heading: songTitle,
        body: chunk.join('\n'),
        footer: footerText,
      });
    });
  }

  return slides;
}

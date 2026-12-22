import type { CueSuggestion, LibraryItem, ServiceSegment } from '../types';
import { loadAllOfflineSongs } from './offlineSongStore';
import { createRustCueIndexInstance, type WasmCueRecordPayload } from './rustWasmBridge';

interface IndexedSlideEntry {
  id: string;
  source: 'segment' | 'library' | 'song';
  type: CueSuggestion['type'];
  title: string;
  subtitle: string;
  reason: string;
  segmentId?: string;
  slideIndex: number;
  baseBoost: number;
  haystack: string;
  tokenSet: Set<string>;
  slide: ServiceSegment['slides'][number];
  slides?: ServiceSegment['slides'];
}

export interface FastCueIndex {
  entries: IndexedSlideEntry[];
  inverted: Map<string, number[]>;
  search: (query: string, limit?: number) => CueSuggestion[];
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'are', 'but', 'not',
  'have', 'has', 'had', 'you', 'your', 'our', 'will', 'was', 'were', 'been',
  'let', 'turn', 'open', 'read', 'book', 'into', 'unto', 'all', 'who', 'can',
]);

function tokenize(text: string): string[] {
  const raw = text.toLowerCase().split(/[^\p{L}\p{N}]+/u);
  const out: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const t = raw[i];
    if (t.length >= 3 && !STOP_WORDS.has(t)) {
      out.push(t);
    }
  }
  return out;
}

export function buildFastCueIndex(
  segments: ServiceSegment[],
  library: LibraryItem[],
): FastCueIndex {
  const entries: IndexedSlideEntry[] = [];
  const entryMap = new Map<string, IndexedSlideEntry>();
  const inverted = new Map<string, number[]>();

  const addEntry = (entry: IndexedSlideEntry) => {
    const idx = entries.length;
    entries.push(entry);
    entryMap.set(entry.id, entry);
    entry.tokenSet.forEach((tok) => {
      let list = inverted.get(tok);
      if (!list) {
        list = [];
        inverted.set(tok, list);
      }
      list.push(idx);
    });
  };

  for (const seg of segments) {
    seg.slides.forEach((sl, slideIndex) => {
      const hay = `${seg.title} ${sl.heading} ${sl.body}`.toLowerCase();
      addEntry({
        id: `local-seg-${seg.id}-${slideIndex}`,
        source: 'segment',
        type: seg.type,
        title: seg.title,
        subtitle: `Run of Show · ${sl.label}`,
        reason: 'Matched in active Run of Show',
        segmentId: seg.id,
        slideIndex,
        baseBoost: 0.05,
        haystack: hay,
        tokenSet: new Set(tokenize(hay)),
        slide: sl,
      });
    });
  }

  for (const item of library) {
    const type: CueSuggestion['type'] =
      item.category === 'song' ? 'lyrics' : item.category === 'deck' ? 'slide' : 'scripture';
    item.slides.forEach((sl, slideIndex) => {
      const hay = `${item.title} ${sl.heading} ${sl.body}`.toLowerCase();
      addEntry({
        id: `local-lib-${item.id}-${slideIndex}`,
        source: 'library',
        type,
        title: item.title,
        subtitle: `Media Library · ${sl.label}`,
        reason: 'Matched in Media Library',
        slideIndex,
        baseBoost: 0.02,
        haystack: hay,
        tokenSet: new Set(tokenize(hay)),
        slide: sl,
        slides: item.slides,
      });
    });
  }

  // Loaded ONCE per index rebuild instead of parsing localStorage on every cue
  for (const song of loadAllOfflineSongs()) {
    song.slides.forEach((sl, slideIndex) => {
      const hay = `${song.title} ${song.artist} ${sl.heading} ${sl.body}`.toLowerCase();
      addEntry({
        id: `local-song-${song.id}-${slideIndex}`,
        source: 'song',
        type: 'lyrics',
        title: song.title,
        subtitle: `Offline Song · ${sl.label}`,
        reason: 'Matched in Offline Song Store',
        slideIndex,
        baseBoost: 0,
        haystack: hay,
        tokenSet: new Set(tokenize(hay)),
        slide: sl,
        slides: song.slides,
      });
    });
  }

  const wasmIndex = createRustCueIndexInstance();
  if (wasmIndex && entries.length > 0) {
    try {
      const payload: WasmCueRecordPayload[] = entries.map((e) => ({
        id: e.id,
        source: e.source,
        segmentType: e.type,
        title: e.title,
        subtitle: e.subtitle,
        reason: e.reason,
        segmentId: e.segmentId,
        slideIndex: e.slideIndex,
        baseBoost: e.baseBoost,
        searchableText: e.haystack,
      }));
      wasmIndex.add_entries_json(JSON.stringify(payload));
    } catch {
      // Non-fatal: fallback TS search works seamlessly
    }
  }

  const search = (query: string, limit = 6): CueSuggestion[] => {
    const lower = query.trim().toLowerCase();
    if (lower.length < 2) return [];

    if (wasmIndex) {
      try {
        const rustHits = wasmIndex.search(lower, limit);
        if (Array.isArray(rustHits)) {
          return rustHits
            .map((hit) => {
              const entry = entryMap.get(hit.id);
              if (!entry) return null;
              return {
                id: entry.id,
                source: 'catalog' as const,
                type: entry.type,
                title: entry.title,
                subtitle: entry.subtitle,
                segmentId: entry.segmentId,
                slideIndex: entry.slideIndex,
                reason: entry.reason,
                confidence: hit.confidence,
                slide: entry.slide,
                slides: entry.slides,
              };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null);
        }
      } catch {
        // Fallback to TS index below
      }
    }

    const tokens = tokenize(lower);
    if (tokens.length === 0) return [];

    // Count hits only over candidate entries from the inverted posting lists (<1ms)
    const hitCounts = new Map<number, number>();
    for (let i = 0; i < tokens.length; i++) {
      const postings = inverted.get(tokens[i]);
      if (!postings) continue;
      for (let j = 0; j < postings.length; j++) {
        const entryIdx = postings[j];
        hitCounts.set(entryIdx, (hitCounts.get(entryIdx) ?? 0) + 1);
      }
    }

    if (hitCounts.size === 0) return [];

    const minOverlap = Math.min(2, tokens.length);
    const matches: CueSuggestion[] = [];
    hitCounts.forEach((overlap, entryIdx) => {
      const entry = entries[entryIdx];
      const phraseHit = lower.length >= 5 && entry.haystack.includes(lower);
      if (!phraseHit && overlap < minOverlap) return;

      const ratio = overlap / tokens.length;
      const confidence = phraseHit
        ? Math.min(0.92, 0.85 + entry.baseBoost)
        : Number(Math.min(0.84, 0.5 + ratio * 0.28 + entry.baseBoost).toFixed(2));

      matches.push({
        id: entry.id,
        source: 'catalog',
        type: entry.type,
        title: entry.title,
        subtitle: entry.subtitle,
        segmentId: entry.segmentId,
        slideIndex: entry.slideIndex,
        reason: entry.reason,
        confidence,
        slide: entry.slide,
        slides: entry.slides,
      });
    });

    return matches.sort((a, b) => b.confidence - a.confidence).slice(0, limit);
  };

  return { entries, inverted, search };
}

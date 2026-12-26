import { BIBLE_BOOKS, buildScriptureSlides } from '../data/bibleCanon';
import type { BibleBookMeta, BibleVerseRecord, SlideItem } from '../types';

export type ScriptureAutocompleteStage = 'book' | 'chapter' | 'verse' | 'phrase';

export interface ScriptureAutocompleteSuggestion {
  kind: 'book' | 'chapter' | 'verse';
  key: string;
  label: string;
  meta?: string;
  book: BibleBookMeta;
  chapter?: number;
  verse?: BibleVerseRecord;
}

export interface ScriptureAutocompleteResult {
  stage: ScriptureAutocompleteStage;
  raw: string;
  book: BibleBookMeta | null;
  chapter: number | null;
  chapterRaw: string;
  startVerse: number | null;
  endVerse: number | null;
  hasRangeDash: boolean;
  isRangeIncomplete: boolean;
  /** Characters appended directly after the user's typed input inside the ghost overlay. */
  ghostSuffix: string;
  /** Optional short inline cue shown subtly after typed text when ghostSuffix can't align directly (e.g. alias "jn" -> "John"). */
  ghostLabel: string;
  /** True when pressing Space should insert a literal space instead of locking the top book (e.g. "1 ", "2 ", "I "). */
  isAmbiguousMultiWord: boolean;
  /** True if typed chapter number exceeds book.chaptersCount or verse exceeds chapter length. */
  isOutOfRange: boolean;
  rangeNote: string | null;
  suggestions: ScriptureAutocompleteSuggestion[];
}

export interface ResolvedScriptureCommit {
  book: BibleBookMeta;
  chapter: number;
  startVerse?: number;
  endVerse?: number;
  selectedVerseNumbers: number[];
  verses: BibleVerseRecord[];
  title: string;
  slides: SlideItem[];
}

const BOOK_MATCH_ENTRIES: Array<{
  book: BibleBookMeta;
  normalizedName: string;
  compactName: string;
  normalizedAliases: string[];
}> = BIBLE_BOOKS.map((book) => {
  const normalizedName = book.name.toLowerCase().replace(/\s+/g, ' ').trim();
  const normalizedAliases = Array.from(
    new Set(
      book.aliases
        .map((a) => a.toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim())
        .filter(Boolean),
    ),
  );
  return {
    book,
    normalizedName,
    compactName: normalizedName.replace(/\s+/g, ''),
    normalizedAliases,
  };
});

function normalizeQuery(input: string): string {
  return input
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/\s+/g, ' ')
    .trimStart();
}

function findExactBookToken(tokenRaw: string): BibleBookMeta | null {
  const norm = tokenRaw.toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim();
  if (!norm) return null;
  for (const entry of BOOK_MATCH_ENTRIES) {
    if (entry.normalizedName === norm) return entry.book;
  }
  for (const entry of BOOK_MATCH_ENTRIES) {
    if (entry.normalizedAliases.includes(norm)) return entry.book;
  }
  return null;
}

function rankBookMatches(rawQuery: string): {
  matches: BibleBookMeta[];
  isAmbiguousMultiWord: boolean;
} {
  const norm = normalizeQuery(rawQuery);
  const trimmed = norm.trim();
  if (!trimmed) return { matches: [], isAmbiguousMultiWord: false };

  const compact = trimmed.replace(/\s+/g, '');
  const hasTrailingSpace = /\s$/.test(rawQuery);
  const prefixWithSpace = `${trimmed} `;

  // Check how many DISTINCT books have a canonical name or alias continuing after "<trimmed> "
  const multiWordContinuations = new Set<number>();
  for (const entry of BOOK_MATCH_ENTRIES) {
    if (entry.normalizedName.startsWith(prefixWithSpace)) {
      multiWordContinuations.add(entry.book.bookNumber);
      continue;
    }
    if (entry.normalizedAliases.some((a) => a.startsWith(prefixWithSpace))) {
      multiWordContinuations.add(entry.book.bookNumber);
    }
  }
  const isAmbiguousMultiWord = multiWordContinuations.size > 1;

  const scored: Array<{ book: BibleBookMeta; rank: number; nameLen: number }> = [];

  for (const entry of BOOK_MATCH_ENTRIES) {
    let rank = Number.POSITIVE_INFINITY;

    if (entry.normalizedName === trimmed) {
      rank = 0;
    } else if (entry.normalizedAliases.includes(trimmed)) {
      rank = 1;
    } else if (hasTrailingSpace && entry.normalizedName.startsWith(norm)) {
      rank = 2;
    } else if (hasTrailingSpace && entry.normalizedAliases.some((a) => a.startsWith(norm))) {
      rank = 3;
    } else if (!hasTrailingSpace && entry.normalizedName.startsWith(trimmed)) {
      rank = 4;
    } else if (!hasTrailingSpace && entry.normalizedAliases.some((a) => a.startsWith(trimmed))) {
      rank = 5;
    } else if (compact.length >= 2 && entry.compactName.startsWith(compact)) {
      rank = 6;
    } else if (
      compact.length >= 2 &&
      entry.normalizedAliases.some((a) => a.replace(/\s+/g, '').startsWith(compact))
    ) {
      rank = 7;
    }

    if (Number.isFinite(rank)) {
      scored.push({
        book: entry.book,
        rank,
        nameLen: entry.normalizedName.length,
      });
    }
  }

  scored.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    if (a.nameLen !== b.nameLen) return a.nameLen - b.nameLen;
    return a.book.bookNumber - b.book.bookNumber;
  });

  return {
    matches: scored.map((s) => s.book),
    isAmbiguousMultiWord,
  };
}

function buildBookGhost(raw: string, book: BibleBookMeta | null): {
  ghostSuffix: string;
  ghostLabel: string;
} {
  if (!book || !raw) return { ghostSuffix: '', ghostLabel: '' };
  const lowerRaw = raw.toLowerCase();
  const lowerName = book.name.toLowerCase();

  if (lowerName.startsWith(lowerRaw)) {
    return {
      ghostSuffix: book.name.slice(raw.length),
      ghostLabel: '',
    };
  }

  // Handle trimmed leading whitespace or exact alias like "gen" / "1jn" / "ps"
  const leadingSpaces = raw.length - raw.trimStart().length;
  const trimmedRaw = raw.slice(leadingSpaces);
  if (trimmedRaw && lowerName.startsWith(trimmedRaw.toLowerCase())) {
    return {
      ghostSuffix: book.name.slice(trimmedRaw.length),
      ghostLabel: '',
    };
  }

  // Fallback for non-prefix aliases ("jn" -> "John", "1cor" -> "1 Corinthians")
  if (trimmedRaw.toLowerCase() !== lowerName) {
    return {
      ghostSuffix: '',
      ghostLabel: ` → ${book.name}`,
    };
  }

  return { ghostSuffix: '', ghostLabel: '' };
}

function buildChapterSuggestions(
  book: BibleBookMeta,
  chapterRaw: string,
): ScriptureAutocompleteSuggestion[] {
  const total = book.chaptersCount;
  const list: number[] = [];

  if (!chapterRaw) {
    for (let ch = 1; ch <= total; ch++) list.push(ch);
  } else {
    const exact = parseInt(chapterRaw, 10);
    if (Number.isFinite(exact) && exact >= 1 && exact <= total) {
      list.push(exact);
    }
    for (let ch = 1; ch <= total; ch++) {
      if (ch === exact) continue;
      if (String(ch).startsWith(chapterRaw)) {
        list.push(ch);
      }
    }
  }

  return list.slice(0, 60).map((ch) => ({
    kind: 'chapter' as const,
    key: `ch:${book.bookNumber}:${ch}`,
    label: `Ch ${ch}`,
    meta: `${book.name} ${ch}`,
    book,
    chapter: ch,
  }));
}

function buildVerseSuggestions(
  book: BibleBookMeta,
  chapter: number,
  startVerseRaw: string,
  endVerseRaw: string,
  hasRangeDash: boolean,
  chapterVerses?: BibleVerseRecord[],
): ScriptureAutocompleteSuggestion[] {
  if (!chapterVerses || chapterVerses.length === 0) return [];

  if (!startVerseRaw) {
    return chapterVerses.map((v) => ({
      kind: 'verse' as const,
      key: `v:${book.bookNumber}:${chapter}:${v.verseNumber}`,
      label: String(v.verseNumber),
      meta: v.text,
      book,
      chapter,
      verse: v,
    }));
  }

  if (hasRangeDash) {
    const startNum = parseInt(startVerseRaw, 10);
    const filtered = chapterVerses.filter((v) => {
      if (Number.isFinite(startNum) && v.verseNumber < startNum) return false;
      if (endVerseRaw) return String(v.verseNumber).startsWith(endVerseRaw);
      return true;
    });
    return filtered.slice(0, 60).map((v) => ({
      kind: 'verse' as const,
      key: `v:${book.bookNumber}:${chapter}:${v.verseNumber}`,
      label: String(v.verseNumber),
      meta: v.text,
      book,
      chapter,
      verse: v,
    }));
  }

  const exactNum = parseInt(startVerseRaw, 10);
  const exactRow = chapterVerses.find((v) => v.verseNumber === exactNum);
  const prefixRows = chapterVerses.filter(
    (v) => v.verseNumber !== exactNum && String(v.verseNumber).startsWith(startVerseRaw),
  );
  const ordered = exactRow ? [exactRow, ...prefixRows] : prefixRows;

  return ordered.slice(0, 60).map((v) => ({
    kind: 'verse' as const,
    key: `v:${book.bookNumber}:${chapter}:${v.verseNumber}`,
    label: String(v.verseNumber),
    meta: v.text,
    book,
    chapter,
    verse: v,
  }));
}

const BOOK_AND_REST_REGEX =
  /^((?:[1-3]|I{1,3})\s+[A-Za-z][A-Za-z\s.]*?|(?:[1-3]|I{1,3})[A-Za-z][A-Za-z\s.]*?|[A-Za-z][A-Za-z\s.]*?)\s+(.*)$/i;

export function analyzeScriptureInput(
  raw: string,
  opts?: { chapterVerses?: BibleVerseRecord[] },
): ScriptureAutocompleteResult {
  const emptyResult: ScriptureAutocompleteResult = {
    stage: 'phrase',
    raw,
    book: null,
    chapter: null,
    chapterRaw: '',
    startVerse: null,
    endVerse: null,
    hasRangeDash: false,
    isRangeIncomplete: false,
    ghostSuffix: '',
    ghostLabel: '',
    isAmbiguousMultiWord: false,
    isOutOfRange: false,
    rangeNote: null,
    suggestions: [],
  };

  const trimmed = raw.trim();
  if (!trimmed) return emptyResult;

  // 1) Try matching "<ExactBook> <rest>" for chapter or verse stage
  const leadTrimmed = raw.trimStart();
  const splitMatch = leadTrimmed.match(BOOK_AND_REST_REGEX);

  if (splitMatch) {
    const [, bookCandidate, restRaw] = splitMatch;
    const exactBook = findExactBookToken(bookCandidate);

    if (exactBook) {
      // Check if "<bookCandidate> <rest>" is still matching a longer book name (e.g. "Song of")
      const fullBookMatches = rankBookMatches(leadTrimmed);
      const restTrimmed = restRaw.trim();
      const restStartsWithDigit = /^\d/.test(restTrimmed);

      if (!restStartsWithDigit && restTrimmed.length > 0 && fullBookMatches.matches.length > 0) {
        const top = fullBookMatches.matches[0];
        const ghost = buildBookGhost(raw, top);
        return {
          stage: 'book',
          raw,
          book: top,
          chapter: null,
          chapterRaw: '',
          startVerse: null,
          endVerse: null,
          hasRangeDash: false,
          isRangeIncomplete: false,
          ghostSuffix: ghost.ghostSuffix,
          ghostLabel: ghost.ghostLabel,
          isAmbiguousMultiWord: fullBookMatches.isAmbiguousMultiWord,
          isOutOfRange: false,
          rangeNote: null,
          suggestions: fullBookMatches.matches.slice(0, 8).map((b) => ({
            kind: 'book' as const,
            key: `b:${b.bookNumber}`,
            label: b.name,
            meta: b.chaptersCount === 1 ? '1 ch' : `${b.chaptersCount} ch`,
            book: b,
          })),
        };
      }

      // Single-chapter book shortcut: "Jude 24" or "Jude 24-25"
      if (exactBook.chaptersCount === 1 && /^\d+(?:\s*[-–—]\s*\d*)?$/.test(restTrimmed)) {
        const rangeMatch = restTrimmed.match(/^(\d+)(?:\s*([-–—])\s*(\d*))?$/);
        if (rangeMatch) {
          const [, sStr, dash, eStr = ''] = rangeMatch;
          const startV = Math.max(1, parseInt(sStr, 10));
          const hasRangeDash = Boolean(dash);
          const endV = eStr ? Math.max(startV, parseInt(eStr, 10)) : null;
          const maxV = opts?.chapterVerses?.length ?? 0;
          const isOutOfRange = maxV > 0 && startV > maxV;
          const suggestions = buildVerseSuggestions(
            exactBook,
            1,
            sStr,
            eStr,
            hasRangeDash,
            opts?.chapterVerses,
          );
          let ghostSuffix = '';
          if (hasRangeDash && !eStr && maxV > 0 && startV < maxV) {
            ghostSuffix = String(Math.min(maxV, startV + 2));
          }
          return {
            stage: 'verse',
            raw,
            book: exactBook,
            chapter: 1,
            chapterRaw: '1',
            startVerse: startV,
            endVerse: endV,
            hasRangeDash,
            isRangeIncomplete: hasRangeDash && !eStr,
            ghostSuffix,
            ghostLabel: '',
            isAmbiguousMultiWord: false,
            isOutOfRange,
            rangeNote: isOutOfRange ? `1–${maxV}` : null,
            suggestions,
          };
        }
      }

      // Empty rest right after book + space: e.g. "John "
      if (restRaw === '') {
        // Keep single-chapter books straight in verse stage when already formatted with colon
        if (exactBook.chaptersCount === 1) {
          const maxV = opts?.chapterVerses?.length ?? 0;
          return {
            stage: 'verse',
            raw,
            book: exactBook,
            chapter: 1,
            chapterRaw: '1',
            startVerse: null,
            endVerse: null,
            hasRangeDash: false,
            isRangeIncomplete: false,
            ghostSuffix: maxV > 0 ? `1–${maxV}` : '1',
            ghostLabel: '',
            isAmbiguousMultiWord: false,
            isOutOfRange: false,
            rangeNote: null,
            suggestions: buildVerseSuggestions(exactBook, 1, '', '', false, opts?.chapterVerses),
          };
        }

        return {
          stage: 'chapter',
          raw,
          book: exactBook,
          chapter: null,
          chapterRaw: '',
          startVerse: null,
          endVerse: null,
          hasRangeDash: false,
          isRangeIncomplete: false,
          ghostSuffix: `1–${exactBook.chaptersCount}`,
          ghostLabel: '',
          isAmbiguousMultiWord: false,
          isOutOfRange: false,
          rangeNote: null,
          suggestions: buildChapterSuggestions(exactBook, ''),
        };
      }

      // Chapter stage: "John 3"
      const chapterOnlyMatch = restRaw.match(/^(\d+)$/);
      if (chapterOnlyMatch) {
        const chapterRaw = chapterOnlyMatch[1];
        const num = parseInt(chapterRaw, 10);
        const isValid = num >= 1 && num <= exactBook.chaptersCount;
        const isOutOfRange = num < 1 || num > exactBook.chaptersCount;

        return {
          stage: 'chapter',
          raw,
          book: exactBook,
          chapter: isValid ? num : null,
          chapterRaw,
          startVerse: null,
          endVerse: null,
          hasRangeDash: false,
          isRangeIncomplete: false,
          ghostSuffix: '',
          ghostLabel: isOutOfRange ? ` (max ${exactBook.chaptersCount})` : '',
          isAmbiguousMultiWord: false,
          isOutOfRange,
          rangeNote: isOutOfRange ? `1–${exactBook.chaptersCount}` : null,
          suggestions: buildChapterSuggestions(exactBook, chapterRaw),
        };
      }

      // Verse stage: "John 3:", "John 3:16", "John 3:16-18", "John 3 16", "John 3:16-"
      const verseMatch = restRaw.match(
        /^(\d+)(?:\s*[:.]\s*|\s+)(\d*)(?:\s*([-–—])\s*(\d*))?$/,
      );
      if (verseMatch) {
        const [, chStr, startVStr = '', dash, endVStr = ''] = verseMatch;
        const chNum = parseInt(chStr, 10);
        if (chNum < 1 || chNum > exactBook.chaptersCount) {
          return {
            stage: 'chapter',
            raw,
            book: exactBook,
            chapter: null,
            chapterRaw: chStr,
            startVerse: null,
            endVerse: null,
            hasRangeDash: false,
            isRangeIncomplete: false,
            ghostSuffix: '',
            ghostLabel: ` (max ${exactBook.chaptersCount})`,
            isAmbiguousMultiWord: false,
            isOutOfRange: true,
            rangeNote: `1–${exactBook.chaptersCount}`,
            suggestions: buildChapterSuggestions(exactBook, chStr),
          };
        }

        const hasRangeDash = Boolean(dash);
        const startVerse = startVStr ? Math.max(1, parseInt(startVStr, 10)) : null;
        const endVerse =
          startVerse !== null && endVStr
            ? Math.max(startVerse, parseInt(endVStr, 10))
            : null;
        const maxV = opts?.chapterVerses?.length ?? 0;
        const isOutOfRange =
          maxV > 0 &&
          ((startVerse !== null && startVerse > maxV) ||
            (endVerse !== null && endVerse > maxV));

        let ghostSuffix = '';
        if (!startVStr && maxV > 0) {
          ghostSuffix = `1–${maxV}`;
        } else if (hasRangeDash && !endVStr && startVerse !== null && maxV > 0 && startVerse < maxV) {
          ghostSuffix = String(Math.min(maxV, startVerse + 2));
        }

        return {
          stage: 'verse',
          raw,
          book: exactBook,
          chapter: chNum,
          chapterRaw: chStr,
          startVerse,
          endVerse,
          hasRangeDash,
          isRangeIncomplete: hasRangeDash && !endVStr,
          ghostSuffix,
          ghostLabel: isOutOfRange ? ` (max ${maxV})` : '',
          isAmbiguousMultiWord: false,
          isOutOfRange,
          rangeNote: isOutOfRange ? `1–${maxV}` : null,
          suggestions: buildVerseSuggestions(
            exactBook,
            chNum,
            startVStr,
            endVStr,
            hasRangeDash,
            opts?.chapterVerses,
          ),
        };
      }

      // Any trailing text after "<Book> <something non-numeric>" falls through to phrase search
      return emptyResult;
    }
  }

  // 2) Book stage: prefix/alias matching across all 66 books
  const { matches, isAmbiguousMultiWord } = rankBookMatches(leadTrimmed);
  if (matches.length === 0) return emptyResult;

  const top = matches[0];
  const ghost = buildBookGhost(raw, top);

  return {
    stage: 'book',
    raw,
    book: top,
    chapter: null,
    chapterRaw: '',
    startVerse: null,
    endVerse: null,
    hasRangeDash: false,
    isRangeIncomplete: false,
    ghostSuffix: ghost.ghostSuffix,
    ghostLabel: ghost.ghostLabel,
    isAmbiguousMultiWord,
    isOutOfRange: false,
    rangeNote: null,
    suggestions: matches.slice(0, 8).map((b) => ({
      kind: 'book' as const,
      key: `b:${b.bookNumber}`,
      label: b.name,
      meta: b.chaptersCount === 1 ? '1 ch' : `${b.chaptersCount} ch`,
      book: b,
    })),
  };
}

export function formatBookAdvanceValue(book: BibleBookMeta): string {
  return book.chaptersCount === 1 ? `${book.name} 1:` : `${book.name} `;
}

export function formatChapterAdvanceValue(book: BibleBookMeta, chapter: number): string {
  const clamped = Math.min(Math.max(1, chapter), book.chaptersCount);
  return `${book.name} ${clamped}:`;
}

/**
 * Decides what pressing Spacebar in `'book'` stage should replace the input with.
 * Returns `null` when a literal space should be inserted instead (e.g. "1 ", "2 ", "I ").
 */
export function commitBookSpacebar(
  result: ScriptureAutocompleteResult,
  activeBook: BibleBookMeta | null,
  didNavigateManually: boolean,
): string | null {
  if (result.stage !== 'book' || !activeBook) return null;
  if (didNavigateManually) return formatBookAdvanceValue(activeBook);
  if (result.isAmbiguousMultiWord) return null;
  return formatBookAdvanceValue(activeBook);
}

/**
 * Decides what pressing Spacebar in `'chapter'` stage should replace the input with.
 * Returns `null` when the chapter input is out of range or invalid.
 */
export function commitChapterSpacebar(
  result: ScriptureAutocompleteResult,
  activeChapter?: number | null,
): string | null {
  if (result.stage !== 'chapter' || !result.book) return null;
  const chosen =
    typeof activeChapter === 'number' && activeChapter >= 1 && activeChapter <= result.book.chaptersCount
      ? activeChapter
      : result.chapter !== null
        ? result.chapter
        : result.chapterRaw === ''
          ? 1
          : null;
  if (chosen === null) return null;
  return formatChapterAdvanceValue(result.book, chosen);
}

export function buildResolvedScriptureCommit(options: {
  book: BibleBookMeta;
  chapter: number;
  chapterVerses: BibleVerseRecord[];
  startVerse?: number | null;
  endVerse?: number | null;
  translationCode: string;
  versesPerSlide?: number;
  includeTranslation?: boolean;
  showVerseNumbers?: boolean;
}): ResolvedScriptureCommit | null {
  const {
    book,
    chapter,
    chapterVerses,
    startVerse,
    endVerse,
    translationCode,
    versesPerSlide = 2,
    includeTranslation = true,
    showVerseNumbers = true,
  } = options;

  if (chapterVerses.length === 0) return null;

  let targetVerses: BibleVerseRecord[] = [];
  if (typeof startVerse === 'number' && startVerse >= 1) {
    const clampedStart = Math.min(startVerse, chapterVerses.length);
    const clampedEnd =
      typeof endVerse === 'number' && endVerse >= clampedStart
        ? Math.min(endVerse, chapterVerses.length)
        : clampedStart;
    targetVerses = chapterVerses.filter(
      (v) => v.verseNumber >= clampedStart && v.verseNumber <= clampedEnd,
    );
    if (targetVerses.length === 0) {
      const exact = chapterVerses[clampedStart - 1];
      if (exact) targetVerses = [exact];
    }
  } else {
    targetVerses = chapterVerses;
  }

  if (targetVerses.length === 0) return null;

  const isSingleVerse = targetVerses.length === 1;
  const built = buildScriptureSlides({
    book,
    chapterNumber: chapter,
    verses: targetVerses,
    translationCode,
    versesPerSlide: isSingleVerse ? 1 : versesPerSlide,
    includeTranslation,
    showVerseNumbers,
  });

  if (built.slides.length === 0) return null;

  return {
    book,
    chapter,
    startVerse: targetVerses[0].verseNumber,
    endVerse: targetVerses[targetVerses.length - 1].verseNumber,
    selectedVerseNumbers: targetVerses.map((v) => v.verseNumber),
    verses: targetVerses,
    title: built.title,
    slides: built.slides,
  };
}

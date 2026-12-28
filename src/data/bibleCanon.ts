import type { BibleBookMeta, BibleCatalogEntry, BibleVerseRecord, SlideItem } from '../types';

export const BIBLE_BOOKS: BibleBookMeta[] = [
  // Old Testament (39 books)
  { bookNumber: 1, code: 'GEN', name: 'Genesis', testament: 'OT', chaptersCount: 50, aliases: ['gen', 'ge', 'gn'] },
  { bookNumber: 2, code: 'EXO', name: 'Exodus', testament: 'OT', chaptersCount: 40, aliases: ['exod', 'ex', 'exo'] },
  { bookNumber: 3, code: 'LEV', name: 'Leviticus', testament: 'OT', chaptersCount: 27, aliases: ['lev', 'le', 'lv'] },
  { bookNumber: 4, code: 'NUM', name: 'Numbers', testament: 'OT', chaptersCount: 36, aliases: ['num', 'nu', 'nm', 'nb'] },
  { bookNumber: 5, code: 'DEU', name: 'Deuteronomy', testament: 'OT', chaptersCount: 34, aliases: ['deut', 'deu', 'dt', 'de'] },
  { bookNumber: 6, code: 'JOS', name: 'Joshua', testament: 'OT', chaptersCount: 24, aliases: ['josh', 'jos', 'jsh'] },
  { bookNumber: 7, code: 'JDG', name: 'Judges', testament: 'OT', chaptersCount: 21, aliases: ['judg', 'jdg', 'jg', 'jdgs'] },
  { bookNumber: 8, code: 'RUT', name: 'Ruth', testament: 'OT', chaptersCount: 4, aliases: ['ruth', 'rut', 'ru', 'rth'] },
  { bookNumber: 9, code: '1SA', name: '1 Samuel', testament: 'OT', chaptersCount: 31, aliases: ['1sam', '1sa', '1sm', 'i samuel', 'i sam', '1 sam', '1 samuel'] },
  { bookNumber: 10, code: '2SA', name: '2 Samuel', testament: 'OT', chaptersCount: 24, aliases: ['2sam', '2sa', '2sm', 'ii samuel', 'ii sam', '2 sam', '2 samuel'] },
  { bookNumber: 11, code: '1KI', name: '1 Kings', testament: 'OT', chaptersCount: 22, aliases: ['1kgs', '1ki', '1k', 'i kings', 'i kgs', '1 kings', '1 kgs'] },
  { bookNumber: 12, code: '2KI', name: '2 Kings', testament: 'OT', chaptersCount: 25, aliases: ['2kgs', '2ki', '2k', 'ii kings', 'ii kgs', '2 kings', '2 kgs'] },
  { bookNumber: 13, code: '1CH', name: '1 Chronicles', testament: 'OT', chaptersCount: 29, aliases: ['1chr', '1ch', 'i chronicles', 'i chr', '1 chron', '1 chr'] },
  { bookNumber: 14, code: '2CH', name: '2 Chronicles', testament: 'OT', chaptersCount: 36, aliases: ['2chr', '2ch', 'ii chronicles', 'ii chr', '2 chron', '2 chr'] },
  { bookNumber: 15, code: 'EZR', name: 'Ezra', testament: 'OT', chaptersCount: 10, aliases: ['ezra', 'ezr'] },
  { bookNumber: 16, code: 'NEH', name: 'Nehemiah', testament: 'OT', chaptersCount: 13, aliases: ['neh', 'ne'] },
  { bookNumber: 17, code: 'EST', name: 'Esther', testament: 'OT', chaptersCount: 10, aliases: ['esth', 'est', 'es'] },
  { bookNumber: 18, code: 'JOB', name: 'Job', testament: 'OT', chaptersCount: 42, aliases: ['job', 'jb'] },
  { bookNumber: 19, code: 'PSA', name: 'Psalms', testament: 'OT', chaptersCount: 150, aliases: ['psalm', 'psalms', 'psa', 'ps', 'pss'] },
  { bookNumber: 20, code: 'PRO', name: 'Proverbs', testament: 'OT', chaptersCount: 31, aliases: ['prov', 'pro', 'prv', 'pr'] },
  { bookNumber: 21, code: 'ECC', name: 'Ecclesiastes', testament: 'OT', chaptersCount: 12, aliases: ['eccl', 'ecc', 'ec', 'qoh'] },
  { bookNumber: 22, code: 'SNG', name: 'Song of Solomon', testament: 'OT', chaptersCount: 8, aliases: ['song', 'sos', 'sng', 'song of songs', 'canticles', 'canticle of canticles'] },
  { bookNumber: 23, code: 'ISA', name: 'Isaiah', testament: 'OT', chaptersCount: 66, aliases: ['isa', 'is'] },
  { bookNumber: 24, code: 'JER', name: 'Jeremiah', testament: 'OT', chaptersCount: 52, aliases: ['jer', 'je', 'jr'] },
  { bookNumber: 25, code: 'LAM', name: 'Lamentations', testament: 'OT', chaptersCount: 5, aliases: ['lam', 'la'] },
  { bookNumber: 26, code: 'EZK', name: 'Ezekiel', testament: 'OT', chaptersCount: 48, aliases: ['ezek', 'ezk', 'eze'] },
  { bookNumber: 27, code: 'DAN', name: 'Daniel', testament: 'OT', chaptersCount: 12, aliases: ['dan', 'da', 'dn'] },
  { bookNumber: 28, code: 'HOS', name: 'Hosea', testament: 'OT', chaptersCount: 14, aliases: ['hos', 'ho'] },
  { bookNumber: 29, code: 'JOL', name: 'Joel', testament: 'OT', chaptersCount: 3, aliases: ['joel', 'jol', 'jl'] },
  { bookNumber: 30, code: 'AMO', name: 'Amos', testament: 'OT', chaptersCount: 9, aliases: ['amos', 'amo', 'am'] },
  { bookNumber: 31, code: 'OBA', name: 'Obadiah', testament: 'OT', chaptersCount: 1, aliases: ['obad', 'oba', 'ob'] },
  { bookNumber: 32, code: 'JON', name: 'Jonah', testament: 'OT', chaptersCount: 4, aliases: ['jonah', 'jon', 'jnh'] },
  { bookNumber: 33, code: 'MIC', name: 'Micah', testament: 'OT', chaptersCount: 7, aliases: ['mic', 'mc'] },
  { bookNumber: 34, code: 'NAM', name: 'Nahum', testament: 'OT', chaptersCount: 3, aliases: ['nah', 'nam', 'na'] },
  { bookNumber: 35, code: 'HAB', name: 'Habakkuk', testament: 'OT', chaptersCount: 3, aliases: ['hab', 'hb'] },
  { bookNumber: 36, code: 'ZEP', name: 'Zephaniah', testament: 'OT', chaptersCount: 3, aliases: ['zeph', 'zep', 'zp'] },
  { bookNumber: 37, code: 'HAG', name: 'Haggai', testament: 'OT', chaptersCount: 2, aliases: ['hag', 'hg'] },
  { bookNumber: 38, code: 'ZEC', name: 'Zechariah', testament: 'OT', chaptersCount: 14, aliases: ['zech', 'zec', 'zc'] },
  { bookNumber: 39, code: 'MAL', name: 'Malachi', testament: 'OT', chaptersCount: 4, aliases: ['mal', 'ml'] },

  // New Testament (27 books)
  { bookNumber: 40, code: 'MAT', name: 'Matthew', testament: 'NT', chaptersCount: 28, aliases: ['matt', 'mat', 'mt'] },
  { bookNumber: 41, code: 'MRK', name: 'Mark', testament: 'NT', chaptersCount: 16, aliases: ['mark', 'mrk', 'mk', 'mr'] },
  { bookNumber: 42, code: 'LUK', name: 'Luke', testament: 'NT', chaptersCount: 24, aliases: ['luke', 'luk', 'lk'] },
  { bookNumber: 43, code: 'JHN', name: 'John', testament: 'NT', chaptersCount: 21, aliases: ['john', 'jhn', 'jn', 'joh'] },
  { bookNumber: 44, code: 'ACT', name: 'Acts', testament: 'NT', chaptersCount: 28, aliases: ['acts', 'act', 'ac'] },
  { bookNumber: 45, code: 'ROM', name: 'Romans', testament: 'NT', chaptersCount: 16, aliases: ['rom', 'ro', 'rm'] },
  { bookNumber: 46, code: '1CO', name: '1 Corinthians', testament: 'NT', chaptersCount: 16, aliases: ['1cor', '1co', 'i corinthians', 'i cor', '1 cor', '1 corinthians'] },
  { bookNumber: 47, code: '2CO', name: '2 Corinthians', testament: 'NT', chaptersCount: 13, aliases: ['2cor', '2co', 'ii corinthians', 'ii cor', '2 cor', '2 corinthians'] },
  { bookNumber: 48, code: 'GAL', name: 'Galatians', testament: 'NT', chaptersCount: 6, aliases: ['gal', 'ga'] },
  { bookNumber: 49, code: 'EPH', name: 'Ephesians', testament: 'NT', chaptersCount: 6, aliases: ['eph', 'ephes'] },
  { bookNumber: 50, code: 'PHP', name: 'Philippians', testament: 'NT', chaptersCount: 4, aliases: ['phil', 'php', 'pp'] },
  { bookNumber: 51, code: 'COL', name: 'Colossians', testament: 'NT', chaptersCount: 4, aliases: ['col', 'co'] },
  { bookNumber: 52, code: '1TH', name: '1 Thessalonians', testament: 'NT', chaptersCount: 5, aliases: ['1thess', '1th', '1thes', 'i thessalonians', '1 thess', '1 thes'] },
  { bookNumber: 53, code: '2TH', name: '2 Thessalonians', testament: 'NT', chaptersCount: 3, aliases: ['2thess', '2th', '2thes', 'ii thessalonians', '2 thess', '2 thes'] },
  { bookNumber: 54, code: '1TI', name: '1 Timothy', testament: 'NT', chaptersCount: 6, aliases: ['1tim', '1ti', '1tm', 'i timothy', '1 tim', '1 timothy'] },
  { bookNumber: 55, code: '2TI', name: '2 Timothy', testament: 'NT', chaptersCount: 4, aliases: ['2tim', '2ti', '2tm', 'ii timothy', '2 tim', '2 timothy'] },
  { bookNumber: 56, code: 'TIT', name: 'Titus', testament: 'NT', chaptersCount: 3, aliases: ['titus', 'tit', 'ti'] },
  { bookNumber: 57, code: 'PHM', name: 'Philemon', testament: 'NT', chaptersCount: 1, aliases: ['philem', 'phm', 'pm'] },
  { bookNumber: 58, code: 'HEB', name: 'Hebrews', testament: 'NT', chaptersCount: 13, aliases: ['heb', 'he'] },
  { bookNumber: 59, code: 'JAS', name: 'James', testament: 'NT', chaptersCount: 5, aliases: ['jas', 'jm', 'jam'] },
  { bookNumber: 60, code: '1PE', name: '1 Peter', testament: 'NT', chaptersCount: 5, aliases: ['1pet', '1pe', '1pt', 'i peter', '1 pet', '1 peter'] },
  { bookNumber: 61, code: '2PE', name: '2 Peter', testament: 'NT', chaptersCount: 3, aliases: ['2pet', '2pe', '2pt', 'ii peter', '2 pet', '2 peter'] },
  { bookNumber: 62, code: '1JN', name: '1 John', testament: 'NT', chaptersCount: 5, aliases: ['1john', '1jn', '1jhn', 'i john', '1 john', '1 jn'] },
  { bookNumber: 63, code: '2JN', name: '2 John', testament: 'NT', chaptersCount: 1, aliases: ['2john', '2jn', '2jhn', 'ii john', '2 john', '2 jn'] },
  { bookNumber: 64, code: '3JN', name: '3 John', testament: 'NT', chaptersCount: 1, aliases: ['3john', '3jn', '3jhn', 'iii john', '3 john', '3 jn'] },
  { bookNumber: 65, code: 'JUD', name: 'Jude', testament: 'NT', chaptersCount: 1, aliases: ['jude', 'jud', 'jd'] },
  { bookNumber: 66, code: 'REV', name: 'Revelation', testament: 'NT', chaptersCount: 22, aliases: ['rev', 're', 'rv', 'revelation of john', 'apocalypse'] },
];

export const BIBLE_CATALOG: BibleCatalogEntry[] = [
  {
    code: 'KJV',
    name: 'King James Version (1769)',
    language: 'en',
    licenseType: 'public-domain',
    licenseNote: 'Public Domain · Included locally for immediate offline use',
    bundlePath: '/bibles/kjv.json',
    autoInstall: true,
  },
  {
    code: 'BSB',
    name: 'Berean Standard Bible',
    language: 'en',
    licenseType: 'open-license',
    licenseNote: 'Public Domain / Open Berean License · Ready for 1-click offline install',
    bundlePath: '/bibles/bsb.json',
  },
  {
    code: 'ASV',
    name: 'American Standard Version (1901)',
    language: 'en',
    licenseType: 'public-domain',
    licenseNote: 'Public Domain · Ready for 1-click offline install',
    bundlePath: '/bibles/asv.json',
  },
  {
    code: 'BBE',
    name: 'Bible in Basic English',
    language: 'en',
    licenseType: 'public-domain',
    licenseNote: 'Public Domain · Ready for 1-click offline install',
    bundlePath: '/bibles/bbe.json',
  },
  {
    code: 'YLT',
    name: "Young's Literal Translation",
    language: 'en',
    licenseType: 'public-domain',
    licenseNote: 'Public Domain · Ready for 1-click offline install',
    bundlePath: '/bibles/ylt.json',
  },
  {
    code: 'NIV',
    name: 'New International Version',
    language: 'en',
    licenseType: 'licensed-import',
    licenseNote: 'Publisher copyright (Biblica) · Requires authorized local file import',
  },
  {
    code: 'NKJV',
    name: 'New King James Version',
    language: 'en',
    licenseType: 'licensed-import',
    licenseNote: 'Publisher copyright (Thomas Nelson) · Requires authorized local file import',
  },
  {
    code: 'ESV',
    name: 'English Standard Version',
    language: 'en',
    licenseType: 'licensed-import',
    licenseNote: 'Publisher copyright (Crossway) · Requires authorized local file import',
  },
  {
    code: 'NLT',
    name: 'New Living Translation',
    language: 'en',
    licenseType: 'licensed-import',
    licenseNote: 'Publisher copyright (Tyndale House) · Requires authorized local file import',
  },
  {
    code: 'NASB',
    name: 'New American Standard Bible',
    language: 'en',
    licenseType: 'licensed-import',
    licenseNote: 'Publisher copyright (Lockman Foundation) · Requires authorized local file import',
  },
];

export function getBookByNumber(bookNumber: number): BibleBookMeta | undefined {
  return BIBLE_BOOKS[bookNumber - 1];
}

function normalizeBookKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/^iii\s+/i, '3 ')
    .replace(/^ii\s+/i, '2 ')
    .replace(/^i\s+/i, '1 ')
    .replace(/\s+/g, ' ')
    .trim();
}

const BOOK_LOOKUP_INDEX: Array<{ key: string; book: BibleBookMeta }> = (() => {
  const entries: Array<{ key: string; book: BibleBookMeta }> = [];
  for (const book of BIBLE_BOOKS) {
    entries.push({ key: normalizeBookKey(book.name), book });
    entries.push({ key: book.code.toLowerCase(), book });
    entries.push({ key: normalizeBookKey(book.name).replace(/\s+/g, ''), book });
    for (const alias of book.aliases) {
      const clean = normalizeBookKey(alias);
      entries.push({ key: clean, book });
      entries.push({ key: clean.replace(/\s+/g, ''), book });
    }
  }
  entries.sort((a, b) => b.key.length - a.key.length);
  return entries;
})();

export function matchBibleBookName(raw: string): BibleBookMeta | null {
  const clean = normalizeBookKey(raw);
  if (!clean) return null;
  const compact = clean.replace(/\s+/g, '');

  for (const item of BOOK_LOOKUP_INDEX) {
    if (item.key === clean || item.key === compact) {
      return item.book;
    }
  }
  if (clean.length >= 3) {
    const startsWith = BIBLE_BOOKS.find(
      (b) =>
        normalizeBookKey(b.name).startsWith(clean) ||
        b.aliases.some((a) => normalizeBookKey(a).startsWith(clean)),
    );
    if (startsWith) return startsWith;
  }
  return null;
}

export interface ParsedScriptureRef {
  book: BibleBookMeta;
  chapter: number;
  startVerse?: number;
  endVerse?: number;
}

const AMBIGUOUS_SHORT_KEYS = new Set([
  'am',
  'is',
  'in',
  'so',
  'he',
  'ro',
  'ac',
  'ex',
  'pr',
  'jd',
  'mt',
  'mr',
  'ru',
  'ne',
  'ho',
  'hg',
  'jl',
  'na',
  'ob',
  'jm',
  'pm',
  'ti',
  're',
  'es',
  'da',
  'de',
  'dt',
  'ge',
  'gn',
  'le',
  'lv',
  'nu',
  'nm',
  'nb',
  'jr',
  'la',
  'dn',
  'zp',
  'zc',
  'ml',
  'lk',
  'jn',
  'rm',
  'ga',
  'pp',
  'co',
]);

const EXACT_BOOK_MAP = new Map<string, BibleBookMeta>(
  BOOK_LOOKUP_INDEX.map((e) => [e.key, e.book]),
);

function normalizeSpokenOrdinals(input: string): string {
  return input
    .replace(/\b(first|1st)\s+(samuel|kings|chronicles|corinthians|thessalonians|timothy|peter|john|sam|kgs|chr|cor|thess|tim|pet|jn)\b/gi, '1 $2')
    .replace(/\b(second|2nd)\s+(samuel|kings|chronicles|corinthians|thessalonians|timothy|peter|john|sam|kgs|chr|cor|thess|tim|pet|jn)\b/gi, '2 $2')
    .replace(/\b(third|3rd)\s+(john|jn)\b/gi, '3 $2');
}

export function extractScriptureReferences(input: string): ParsedScriptureRef[] {
  const normalized = normalizeSpokenOrdinals(input.trim());
  if (!normalized) return [];

  const results: ParsedScriptureRef[] = [];
  const seen = new Set<string>();

  const regex =
    /(?:^|[\s(,;])((?:[1-3]|I{1,3})\s*[A-Za-z]+|Song\s+of\s+(?:Solomon|Songs)|Canticle\s+of\s+Canticles|[A-Za-z]{2,})\s+(chapter\s+)?(\d{1,3})(?:\s*(?::|\bverses?\s+|\bvv?\.?\s*)(\d{1,3})(?:\s*(?:-|–|—|\bto\b|\bthrough\b)\s*(\d{1,3}))?)?(?=$|[\s).,;!?])/gi;

  // Use exec (not matchAll) so a rejected candidate can retry one character later.
  // Example: "read 1 peter 5:7" first matches "read 1" (not a book); retrying from the
  // next position lets "1 peter 5:7" match as the numbered book it really is.
  let match: RegExpExecArray | null;
  while ((match = regex.exec(normalized)) !== null) {
    const retryNextChar = () => {
      regex.lastIndex = match!.index + 1;
    };
    const rawBook = match[1];
    const hasChapterWord = Boolean(match[2]);
    const chStr = match[3];
    const vStartStr = match[4];
    const vEndStr = match[5];

    const key = normalizeBookKey(rawBook);
    const compact = key.replace(/\s+/g, '');
    if (
      !vStartStr &&
      !hasChapterWord &&
      AMBIGUOUS_SHORT_KEYS.has(compact)
    ) {
      retryNextChar();
      continue;
    }

    const book = EXACT_BOOK_MAP.get(key) ?? EXACT_BOOK_MAP.get(compact);
    if (!book) {
      retryNextChar();
      continue;
    }

    // Skip an incomplete spoken cue such as "John chapter 3 verse" (no verse number yet).
    // Treating it as a whole-chapter match would project the wrong verses mid-sentence.
    const rest = normalized.slice(match.index + match[0].length);
    if (!vStartStr && /^\s*verses?\b/i.test(rest)) {
      retryNextChar();
      continue;
    }

    const rawChapter = parseInt(chStr, 10);
    if (!Number.isFinite(rawChapter) || rawChapter <= 0) {
      retryNextChar();
      continue;
    }

    let ref: ParsedScriptureRef;
    if (book.chaptersCount === 1 && !vStartStr && rawChapter > 1) {
      ref = {
        book,
        chapter: 1,
        startVerse: rawChapter,
        endVerse: rawChapter,
      };
    } else {
      if (rawChapter > book.chaptersCount) {
        retryNextChar();
        continue;
      }
      const startVerse = vStartStr ? Math.max(1, parseInt(vStartStr, 10)) : undefined;
      const endVerse = vEndStr ? Math.max(startVerse ?? 1, parseInt(vEndStr, 10)) : startVerse;
      ref = { book, chapter: rawChapter, startVerse, endVerse };
    }

    const sig = `${ref.book.bookNumber}:${ref.chapter}:${ref.startVerse ?? ''}:${ref.endVerse ?? ''}`;
    if (!seen.has(sig)) {
      seen.add(sig);
      results.push(ref);
    }
  }

  if (results.length === 0) {
    const direct = parseScriptureReference(normalized);
    if (direct) results.push(direct);
  }

  return results;
}

export function parseScriptureReference(input: string): ParsedScriptureRef | null {
  const trimmed = normalizeSpokenOrdinals(input.trim());
  if (!trimmed) return null;

  // Patterns like: "John 3:16", "John 3:16-18", "1 Cor 13:4–8", "Psalm 23", "Gen 1 1", "Jude 24"
  const match = trimmed.match(
    /^((?:[1-3]|I{1,3})\s*[A-Za-z][A-Za-z\s.]*?|[A-Za-z][A-Za-z\s.]*?)\s+(?:chapter\s+)?(\d+)(?:(?:\s*[:.]\s*|\s+(?:verses?\s+)?|\s+)(\d+)(?:\s*(?:-|–|—|\bto\b|\bthrough\b)\s*(\d+))?)?$/i,
  );
  if (match) {
    const [, bookPart, chStr, vStartStr, vEndStr] = match;
    const book = matchBibleBookName(bookPart);
    if (!book) return null;

    const rawChapter = parseInt(chStr, 10);
    // Single-chapter books e.g. "Jude 24" or "Obadiah 3"
    if (book.chaptersCount === 1 && !vStartStr && rawChapter > 1) {
      return {
        book,
        chapter: 1,
        startVerse: rawChapter,
        endVerse: rawChapter,
      };
    }

    const chapter = Math.min(Math.max(1, rawChapter), book.chaptersCount);
    const startVerse = vStartStr ? Math.max(1, parseInt(vStartStr, 10)) : undefined;
    const endVerse = vEndStr ? Math.max(startVerse ?? 1, parseInt(vEndStr, 10)) : startVerse;
    return { book, chapter, startVerse, endVerse };
  }

  // Book name alone (exact match) -> Chapter 1
  const exactBook = matchBibleBookName(trimmed);
  if (exactBook && trimmed.length >= 3) {
    return { book: exactBook, chapter: 1 };
  }
  return null;
}

export function formatVerseRangeLabel(
  bookName: string,
  chapterNumber: number,
  verses: number[],
): string {
  if (verses.length === 0) return `${bookName} ${chapterNumber}`;
  const sorted = [...new Set(verses)].sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0];
  let end = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === end + 1) {
      end = sorted[i];
    } else {
      ranges.push(start === end ? `${start}` : `${start}–${end}`);
      start = sorted[i];
      end = sorted[i];
    }
  }
  ranges.push(start === end ? `${start}` : `${start}–${end}`);
  return `${bookName} ${chapterNumber}:${ranges.join(', ')}`;
}

export function buildScriptureSlides(options: {
  book: BibleBookMeta;
  chapterNumber: number;
  verses: BibleVerseRecord[];
  translationCode: string;
  versesPerSlide?: number;
  includeTranslation?: boolean;
  showVerseNumbers?: boolean;
}): { title: string; slides: SlideItem[] } {
  const {
    book,
    chapterNumber,
    verses,
    translationCode,
    versesPerSlide = 2,
    includeTranslation = true,
    showVerseNumbers = true,
  } = options;

  const sorted = [...verses].sort((a, b) => a.verseNumber - b.verseNumber);
  const refLabel = formatVerseRangeLabel(
    book.name,
    chapterNumber,
    sorted.map((v) => v.verseNumber),
  );
  const title = includeTranslation ? `${refLabel} (${translationCode})` : refLabel;

  const chunkSize = Math.max(1, Math.min(4, versesPerSlide));
  const slides: SlideItem[] = [];
  for (let i = 0; i < sorted.length; i += chunkSize) {
    const chunk = sorted.slice(i, i + chunkSize);
    const chunkRef = formatVerseRangeLabel(
      book.name,
      chapterNumber,
      chunk.map((v) => v.verseNumber),
    );
    const body = chunk
      .map((v) => (showVerseNumbers ? `${v.verseNumber} ${v.text}` : v.text))
      .join('\n');
    const footer = includeTranslation
      ? `${translationCode} · ${book.testament === 'OT' ? 'Old Testament' : 'New Testament'}`
      : book.testament === 'OT'
        ? 'Old Testament'
        : 'New Testament';

    slides.push({
      id: `bible-${translationCode.toLowerCase()}-${book.bookNumber}-${chapterNumber}-${chunk[0].verseNumber}`,
      label: chunk.length === 1 ? `Verse ${chunk[0].verseNumber}` : `Verses ${chunk[0].verseNumber}–${chunk[chunk.length - 1].verseNumber}`,
      heading: includeTranslation ? `${chunkRef} · ${translationCode}` : chunkRef,
      body,
      footer,
    });
  }

  return { title, slides };
}

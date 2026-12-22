import { BIBLE_BOOKS, matchBibleBookName } from '../data/bibleCanon';

export type CanonicalBibleArray = string[][][]; // [bookIdx 0..65][chapterIdx][verseIdx]

export interface ParsedCustomBiblePayload {
  verseTuples: Array<{
    bookNumber: number;
    chapterNumber: number;
    verseNumber: number;
    text: string;
  }>;
  detectedBooks: number;
}

type VerseMap = Map<number, Map<number, Map<number, string>>>;

function addVerse(
  map: VerseMap,
  bookNumber: number,
  chapterNumber: number,
  verseNumber: number,
  text: string,
) {
  if (!bookNumber || !chapterNumber || !verseNumber) return;
  if (!Number.isFinite(bookNumber) || !Number.isFinite(chapterNumber) || !Number.isFinite(verseNumber)) return;
  if (bookNumber < 1 || bookNumber > 66 || chapterNumber < 1 || verseNumber < 1) return;
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return;
  if (!map.has(bookNumber)) map.set(bookNumber, new Map());
  const cMap = map.get(bookNumber)!;
  if (!cMap.has(chapterNumber)) cMap.set(chapterNumber, new Map());
  cMap.get(chapterNumber)!.set(verseNumber, cleaned);
}

function collectTuples(map: VerseMap): ParsedCustomBiblePayload {
  const verseTuples: ParsedCustomBiblePayload['verseTuples'] = [];
  const booksSeen = new Set<number>();

  for (let b = 1; b <= 66; b++) {
    const chapMap = map.get(b);
    if (!chapMap) continue;
    booksSeen.add(b);
    const chapters = [...chapMap.keys()].sort((a, z) => a - z);
    for (const c of chapters) {
      const verseMap = chapMap.get(c)!;
      const verses = [...verseMap.keys()].sort((a, z) => a - z);
      for (const v of verses) {
        const text = verseMap.get(v)?.trim();
        if (text) {
          verseTuples.push({ bookNumber: b, chapterNumber: c, verseNumber: v, text });
        }
      }
    }
  }

  return {
    verseTuples,
    detectedBooks: booksSeen.size,
  };
}

function buildDiagnosticError(
  detectedFormat: string,
  matchedCount: number,
  cleanText: string,
  hint?: string,
): Error {
  const firstLine =
    cleanText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean)
      ?.slice(0, 88) ?? '';
  const sampleNote = firstLine ? ` Sample start: "${firstLine}${firstLine.length >= 88 ? '...' : ''}".` : '';
  const countNote =
    matchedCount > 0 ? ` Only ${matchedCount} verse${matchedCount === 1 ? '' : 's'} matched (minimum 10 required).` : '';
  const hintNote = hint ? ` ${hint}` : '';
  return new Error(
    `Could not detect valid Bible verses (detected: ${detectedFormat}).${countNote}${hintNote}${sampleNote} Supported formats: JSON (3D array, Scrollmapper, Thiago Bodruk, wrapped verses/books, or keyed book/chapter/verse dictionaries), XML (OSIS, Zefania, USFX, Beblia/generic), CSV/TSV/semicolon/pipe tables, or plain text lines like "Genesis 1:1 In the beginning...".`,
  );
}

function validateAndCollect(
  map: VerseMap,
  detectedFormat: string,
  cleanText: string,
  hint?: string,
): ParsedCustomBiblePayload {
  const payload = collectTuples(map);
  if (payload.verseTuples.length < 10) {
    throw buildDiagnosticError(detectedFormat, payload.verseTuples.length, cleanText, hint);
  }
  return payload;
}

function resolveBookNumber(raw: unknown, fallbackIndex?: number): number {
  if (typeof raw === 'number' && raw >= 1 && raw <= 66) return Math.round(raw);
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^\d+$/.test(trimmed)) {
      const n = Number(trimmed);
      if (n >= 1 && n <= 66) return n;
    }
    const matched = matchBibleBookName(trimmed);
    if (matched) return matched.bookNumber;
  }
  if (typeof fallbackIndex === 'number' && fallbackIndex >= 0 && fallbackIndex < BIBLE_BOOKS.length) {
    return BIBLE_BOOKS[fallbackIndex].bookNumber;
  }
  return 0;
}

function parseReferenceKey(rawRef: string): { bookNumber: number; chapterNumber: number; verseNumber: number } | null {
  const m = rawRef
    .trim()
    .match(/^((?:[1-3]|I{1,3})?\s*[A-Za-z][A-Za-z\s.]*?)\s+(\d+):(\d+)$/);
  if (!m) return null;
  const book = matchBibleBookName(m[1]);
  if (!book) return null;
  return {
    bookNumber: book.bookNumber,
    chapterNumber: Number(m[2]),
    verseNumber: Number(m[3]),
  };
}

function extractVerseText(obj: Record<string, unknown>): string {
  const candidates = [
    obj.text,
    obj.t,
    obj.content,
    obj.scripture,
    obj.verseText,
    obj.verse_text,
    obj.value,
    obj.body,
    obj.kjv,
    obj.web,
    obj.esv,
    obj.niv,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c;
  }
  return '';
}

function extractFlatVerseRecords(rows: unknown[], map: VerseMap): void {
  for (const item of rows) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const text = extractVerseText(row);
    if (!text) continue;

    // Support ref string keys like { ref: "Genesis 1:1", text: "..." }
    const refCandidate = row.ref ?? row.reference ?? row.osisID ?? row.id;
    if (typeof refCandidate === 'string' && row.chapter === undefined && row.c === undefined) {
      const parsedRef = parseReferenceKey(refCandidate.replace(/\./g, ' ').replace(/ (\d+) (\d+)$/, ' $1:$2'));
      if (parsedRef) {
        addVerse(map, parsedRef.bookNumber, parsedRef.chapterNumber, parsedRef.verseNumber, text);
        continue;
      }
    }

    const rawBook =
      row.bookNumber ??
      row.book_number ??
      row.bookNum ??
      row.book_num ??
      row.bnumber ??
      row.b ??
      row.bookName ??
      row.book_name ??
      row.book ??
      row.name;
    const bookNum = resolveBookNumber(rawBook);
    const chNum = Number(row.chapter ?? row.chapterNumber ?? row.chapter_number ?? row.cnumber ?? row.c ?? row.ch);
    const vNum = Number(row.verse ?? row.verseNumber ?? row.verse_number ?? row.vnumber ?? row.v ?? row.vs);
    addVerse(map, bookNum, chNum, vNum, text);
  }
}

function extractBookObjectArray(booksArr: unknown[], map: VerseMap): void {
  booksArr.forEach((rawBook, idx) => {
    if (!rawBook || typeof rawBook !== 'object') return;
    const bookObj = rawBook as Record<string, unknown>;
    const bookNum =
      resolveBookNumber(
        bookObj.name ?? bookObj.book ?? bookObj.title ?? bookObj.abbrev ?? bookObj.id ?? bookObj.bookNumber ?? bookObj.b,
        idx,
      );
    if (!bookNum) return;

    const chapters = bookObj.chapters ?? bookObj.chapter;
    if (Array.isArray(chapters)) {
      chapters.forEach((chEntry, ci) => {
        if (Array.isArray(chEntry)) {
          // Thiago Bodruk style: string[][]
          chEntry.forEach((vText, vi) => {
            if (typeof vText === 'string' || typeof vText === 'number') {
              addVerse(map, bookNum, ci + 1, vi + 1, String(vText));
            } else if (vText && typeof vText === 'object') {
              const vo = vText as Record<string, unknown>;
              addVerse(map, bookNum, ci + 1, Number(vo.verse ?? vo.v ?? vi + 1), extractVerseText(vo));
            }
          });
        } else if (chEntry && typeof chEntry === 'object') {
          const chObj = chEntry as Record<string, unknown>;
          const cNum = Number(chObj.chapter ?? chObj.number ?? chObj.c ?? chObj.id ?? ci + 1);
          const verses = chObj.verses ?? chObj.verse;
          if (Array.isArray(verses)) {
            verses.forEach((vItem, vi) => {
              if (typeof vItem === 'string' || typeof vItem === 'number') {
                addVerse(map, bookNum, cNum, vi + 1, String(vItem));
              } else if (vItem && typeof vItem === 'object') {
                const vo = vItem as Record<string, unknown>;
                addVerse(map, bookNum, cNum, Number(vo.verse ?? vo.v ?? vo.number ?? vi + 1), extractVerseText(vo));
              }
            });
          } else if (verses && typeof verses === 'object') {
            for (const [vk, vv] of Object.entries(verses as Record<string, unknown>)) {
              const vNum = Number(vk);
              if (typeof vv === 'string' || typeof vv === 'number') {
                addVerse(map, bookNum, cNum, vNum, String(vv));
              } else if (vv && typeof vv === 'object') {
                addVerse(map, bookNum, cNum, vNum, extractVerseText(vv as Record<string, unknown>));
              }
            }
          }
        }
      });
    } else if (chapters && typeof chapters === 'object') {
      extractChapterDictionary(bookNum, chapters as Record<string, unknown>, map);
    }
  });
}

function extractChapterDictionary(bookNum: number, chDict: Record<string, unknown>, map: VerseMap): void {
  for (const [ck, chVal] of Object.entries(chDict)) {
    const cNum = Number(ck);
    if (!Number.isFinite(cNum) || cNum < 1) continue;
    if (Array.isArray(chVal)) {
      chVal.forEach((vItem, vi) => {
        if (typeof vItem === 'string' || typeof vItem === 'number') {
          addVerse(map, bookNum, cNum, vi + 1, String(vItem));
        } else if (vItem && typeof vItem === 'object') {
          const vo = vItem as Record<string, unknown>;
          addVerse(map, bookNum, cNum, Number(vo.verse ?? vo.v ?? vi + 1), extractVerseText(vo));
        }
      });
    } else if (chVal && typeof chVal === 'object') {
      for (const [vk, vVal] of Object.entries(chVal as Record<string, unknown>)) {
        const vNum = Number(vk);
        if (!Number.isFinite(vNum) || vNum < 1) continue;
        if (typeof vVal === 'string' || typeof vVal === 'number') {
          addVerse(map, bookNum, cNum, vNum, String(vVal));
        } else if (vVal && typeof vVal === 'object') {
          addVerse(map, bookNum, cNum, vNum, extractVerseText(vVal as Record<string, unknown>));
        }
      }
    }
  }
}

function parseJsonBible(clean: string, map: VerseMap): ParsedCustomBiblePayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(clean);
  } catch (err) {
    throw buildDiagnosticError(
      'JSON',
      0,
      clean,
      `JSON syntax error: ${err instanceof Error ? err.message : 'invalid JSON'}.`,
    );
  }

  // 1a. Compact 3D array: string[][][] (66 books -> chapters -> verses)
  if (
    Array.isArray(parsed) &&
    parsed.length > 0 &&
    Array.isArray(parsed[0]) &&
    Array.isArray(parsed[0][0])
  ) {
    (parsed as string[][][]).forEach((chapters, bi) => {
      chapters.forEach((verses, ci) => {
        verses.forEach((text, vi) => {
          addVerse(map, bi + 1, ci + 1, vi + 1, String(text ?? ''));
        });
      });
    });
    return validateAndCollect(map, 'JSON 3D array', clean);
  }

  // 1b. Thiago Bodruk / book-object array: [{ name, abbrev, chapters }]
  if (
    Array.isArray(parsed) &&
    parsed.length > 0 &&
    parsed[0] &&
    typeof parsed[0] === 'object' &&
    ('chapters' in (parsed[0] as Record<string, unknown>) || 'chapter' in (parsed[0] as Record<string, unknown>))
  ) {
    extractBookObjectArray(parsed, map);
    return validateAndCollect(map, 'JSON book array', clean);
  }

  // 1c. Flat verse record array: [{ book/book_name/b, chapter/c, verse/v, text/t }]
  if (Array.isArray(parsed) && parsed.length > 0) {
    extractFlatVerseRecords(parsed, map);
    return validateAndCollect(map, 'JSON verse list', clean);
  }

  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;

    // 1d. Scrollmapper / object wrappers: { books: [...] } or { books: { Genesis: ... } }
    if (Array.isArray(obj.books)) {
      extractBookObjectArray(obj.books, map);
      if (collectTuples(map).verseTuples.length >= 10) {
        return validateAndCollect(map, 'JSON books array', clean);
      }
    } else if (obj.books && typeof obj.books === 'object') {
      const booksObj = obj.books as Record<string, unknown>;
      for (const [bk, bv] of Object.entries(booksObj)) {
        const bNum = resolveBookNumber(bk);
        if (bNum && bv && typeof bv === 'object') {
          extractChapterDictionary(bNum, bv as Record<string, unknown>, map);
        }
      }
      if (collectTuples(map).verseTuples.length >= 10) {
        return validateAndCollect(map, 'JSON books map', clean);
      }
    }

    // 1e. Wrapped verse arrays: { verses: [...] }, { data: [...] }, { resultset: { row: [...] } }
    const wrappedArrays: unknown[] = [];
    if (Array.isArray(obj.verses)) wrappedArrays.push(obj.verses);
    if (Array.isArray(obj.data)) wrappedArrays.push(obj.data);
    if (Array.isArray(obj.rows)) wrappedArrays.push(obj.rows);
    if (obj.resultset && typeof obj.resultset === 'object') {
      const rs = obj.resultset as Record<string, unknown>;
      if (Array.isArray(rs.row)) wrappedArrays.push(rs.row);
    }
    if (obj.bible && typeof obj.bible === 'object' && !Array.isArray(obj.bible)) {
      const inner = obj.bible as Record<string, unknown>;
      if (Array.isArray(inner.books)) extractBookObjectArray(inner.books, map);
      if (Array.isArray(inner.verses)) wrappedArrays.push(inner.verses);
    }
    for (const arr of wrappedArrays) {
      extractFlatVerseRecords(arr as unknown[], map);
    }
    if (collectTuples(map).verseTuples.length >= 10) {
      return validateAndCollect(map, 'JSON wrapped verses', clean);
    }

    // 1f. Keyed dictionary JSON:
    //   { "Genesis": { "1": { "1": "In the beginning..." } } }
    //   OR flat ref keys: { "Genesis 1:1": "In the beginning..." }
    for (const [key, val] of Object.entries(obj)) {
      if (typeof val === 'string') {
        const parsedRef = parseReferenceKey(key);
        if (parsedRef) {
          addVerse(map, parsedRef.bookNumber, parsedRef.chapterNumber, parsedRef.verseNumber, val);
        }
      } else if (val && typeof val === 'object' && !Array.isArray(val)) {
        const bNum = resolveBookNumber(key);
        if (bNum) {
          extractChapterDictionary(bNum, val as Record<string, unknown>, map);
        }
      }
    }

    const keysPreview = Object.keys(obj).slice(0, 5).join(', ');
    return validateAndCollect(
      map,
      'JSON object',
      clean,
      keysPreview ? `Top-level keys found: ${keysPreview}.` : undefined,
    );
  }

  throw buildDiagnosticError('JSON', 0, clean, 'Expected an array or object containing Bible books or verses.');
}

function parseXmlBible(clean: string, map: VerseMap): ParsedCustomBiblePayload {
  const parser = new DOMParser();
  const doc = parser.parseFromString(clean, 'application/xml');
  const parserErr = doc.querySelector('parsererror');
  if (parserErr) {
    const errText = (parserErr.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 110);
    throw buildDiagnosticError('XML', 0, clean, `XML syntax error: ${errText || 'malformed XML'}.`);
  }

  // 2a. Zefania XML (case-insensitive): <BIBLEBOOK bnumber="1"><CHAPTER cnumber="1"><VERS vnumber="1">
  const zBooks = [...doc.getElementsByTagName('*')].filter(
    (el) => el.localName.toLowerCase() === 'biblebook',
  );
  if (zBooks.length > 0) {
    zBooks.forEach((bEl, idx) => {
      const bNum = resolveBookNumber(
        bEl.getAttribute('bnumber') || bEl.getAttribute('bname') || bEl.getAttribute('bsname'),
        idx,
      );
      [...bEl.getElementsByTagName('*')]
        .filter((el) => el.localName.toLowerCase() === 'chapter')
        .forEach((cEl) => {
          const cNum = Number(cEl.getAttribute('cnumber') || cEl.getAttribute('c'));
          [...cEl.getElementsByTagName('*')]
            .filter((el) => el.localName.toLowerCase() === 'vers')
            .forEach((vEl) => {
              const vNum = Number(vEl.getAttribute('vnumber') || vEl.getAttribute('v'));
              addVerse(map, bNum, cNum, vNum, vEl.textContent ?? '');
            });
        });
    });
    return validateAndCollect(map, 'Zefania XML', clean);
  }

  // 2b. OSIS XML: <verse osisID="Gen.1.1">text</verse> or milestone <verse sID="Gen.1.1"/>...<verse eID="Gen.1.1"/>
  const osisVerses = [...doc.getElementsByTagName('*')].filter(
    (el) => el.localName.toLowerCase() === 'verse' && (el.getAttribute('osisID') || el.getAttribute('sID')),
  );
  if (osisVerses.length > 0) {
    for (const vEl of osisVerses) {
      const osisId = vEl.getAttribute('osisID') || vEl.getAttribute('sID') || '';
      const firstId = osisId.split(/\s+/)[0];
      const parts = firstId.split('.');
      if (parts.length < 3) continue;
      const bNum = resolveBookNumber(parts[0]);
      const cNum = Number(parts[1]);
      const vNum = Number(parts[2]);
      if (!bNum || !cNum || !vNum) continue;

      let text = (vEl.textContent ?? '').trim();
      // Handle OSIS milestone verses (<verse sID="..."/>text<verse eID="..."/>)
      if (!text && vEl.getAttribute('sID')) {
        const sid = vEl.getAttribute('sID')!;
        const chunks: string[] = [];
        let node: ChildNode | null = vEl.nextSibling;
        let safety = 0;
        while (node && safety++ < 200) {
          if (
            node.nodeType === 1 &&
            (node as Element).localName.toLowerCase() === 'verse' &&
            (node as Element).getAttribute('eID') === sid
          ) {
            break;
          }
          chunks.push(node.textContent ?? '');
          node = node.nextSibling;
        }
        text = chunks.join(' ');
      }
      addVerse(map, bNum, cNum, vNum, text);
    }
    return validateAndCollect(map, 'OSIS XML', clean);
  }

  // 2c. USFX XML: <book id="GEN"><c id="1"/><v id="1"/>In the beginning...
  const usfxBooks = [...doc.getElementsByTagName('*')].filter(
    (el) => el.localName.toLowerCase() === 'book' && el.getElementsByTagName('v').length > 0,
  );
  if (usfxBooks.length > 0) {
    usfxBooks.forEach((bEl, idx) => {
      const bNum = resolveBookNumber(bEl.getAttribute('id') || bEl.getAttribute('name'), idx);
      if (!bNum) return;
      let curChapter = 0;
      let curVerse = 0;
      let buf: string[] = [];

      const flush = () => {
        if (curChapter > 0 && curVerse > 0 && buf.length > 0) {
          addVerse(map, bNum, curChapter, curVerse, buf.join(' '));
        }
        buf = [];
      };

      const walk = (node: Node) => {
        if (node.nodeType === 3) {
          if (curChapter > 0 && curVerse > 0 && node.textContent?.trim()) {
            buf.push(node.textContent);
          }
          return;
        }
        if (node.nodeType !== 1) return;
        const el = node as Element;
        const tag = el.localName.toLowerCase();
        if (tag === 'c') {
          flush();
          const cId = Number(el.getAttribute('id'));
          if (cId > 0) curChapter = cId;
          curVerse = 0;
          return;
        }
        if (tag === 'v') {
          flush();
          const vId = Number((el.getAttribute('id') || '').split('-')[0]);
          if (vId > 0) curVerse = vId;
          return;
        }
        if (tag === 've') {
          flush();
          curVerse = 0;
          return;
        }
        if (tag === 'f' || tag === 'x' || tag === 'h' || tag === 'toc1' || tag === 'toc2' || tag === 'toc3' || tag === 'mt') {
          // Skip footnotes, cross-references, headers
          return;
        }
        el.childNodes.forEach(walk);
      };

      bEl.childNodes.forEach(walk);
      flush();
    });
    if (collectTuples(map).verseTuples.length >= 10) {
      return validateAndCollect(map, 'USFX XML', clean);
    }
  }

  // 2d. Beblia / generic nested XML: <book number="1|name="Genesis""><chapter number="1"><verse number="1">text</verse>
  const genericBooks = [...doc.getElementsByTagName('*')].filter((el) => {
    const t = el.localName.toLowerCase();
    return t === 'book' || t === 'b';
  });
  if (genericBooks.length > 0) {
    genericBooks.forEach((bEl, idx) => {
      const bNum = resolveBookNumber(
        bEl.getAttribute('number') ||
          bEl.getAttribute('n') ||
          bEl.getAttribute('name') ||
          bEl.getAttribute('id') ||
          bEl.getAttribute('code'),
        idx,
      );
      if (!bNum) return;
      [...bEl.getElementsByTagName('*')]
        .filter((el) => el.localName.toLowerCase() === 'chapter' || el.localName.toLowerCase() === 'c')
        .forEach((cEl) => {
          const cNum = Number(
            cEl.getAttribute('number') || cEl.getAttribute('n') || cEl.getAttribute('id'),
          );
          if (!cNum) return;
          [...cEl.getElementsByTagName('*')]
            .filter(
              (el) =>
                el.localName.toLowerCase() === 'verse' ||
                el.localName.toLowerCase() === 'v' ||
                el.localName.toLowerCase() === 'vers',
            )
            .forEach((vEl) => {
              const vNum = Number(
                vEl.getAttribute('number') || vEl.getAttribute('n') || vEl.getAttribute('id'),
              );
              addVerse(map, bNum, cNum, vNum, vEl.textContent ?? '');
            });
        });
    });
    return validateAndCollect(map, 'Beblia / generic XML', clean);
  }

  throw buildDiagnosticError(
    `XML (<${doc.documentElement?.localName ?? 'unknown'}>)`,
    0,
    clean,
    'No recognized Bible book/chapter/verse tags found.',
  );
}

/** Proper RFC-4180 delimited row parser supporting quoted fields and escaped quotes. */
function splitDelimitedLine(line: string, delimiter: string): string[] {
  const fields: string[] = [];
  let cur = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      fields.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  fields.push(cur.trim());
  return fields;
}

function detectDelimiter(sampleLines: string[]): string | null {
  const candidates = ['\t', ';', '|', ','];
  let bestDelim: string | null = null;
  let bestScore = 0;

  for (const delim of candidates) {
    let multiColLines = 0;
    for (const line of sampleLines.slice(0, 20)) {
      if (line.includes(delim)) {
        const cols = splitDelimitedLine(line, delim);
        if (cols.length >= 2) multiColLines++;
      }
    }
    if (multiColLines > bestScore) {
      bestScore = multiColLines;
      bestDelim = delim;
    }
  }
  return bestScore >= 2 ? bestDelim : null;
}

function parsePlainOrDelimitedBible(clean: string, map: VerseMap): ParsedCustomBiblePayload {
  const lines = clean.split(/\r?\n/);
  const nonEmpty = lines.map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && !l.startsWith('//'));
  const delim = detectDelimiter(nonEmpty);

  let currentBookNum = 0;
  let currentChapterNum = 0;

  for (const line of nonEmpty) {
    // Skip typical CSV/TSV headers
    if (/^(?:id[,;\t|])?(?:book|book_name|bookname|b)[,;\t|](?:chapter|ch|c)[,;\t|](?:verse|v)[,;\t|]/i.test(line)) {
      continue;
    }

    // 3a. Bracketed / plain text reference line:
    //   "Genesis 1:1 In the beginning..."
    //   "[Gen 1:1] In the beginning..."
    //   "(John 3:16) For God so loved..."
    const refMatch = line.match(
      /^[\[(]?((?:[1-3]|I{1,3})?\s*[A-Za-z][A-Za-z\s.]*?)\s+(\d+):(\d+)[\])]?[\t\s:\-]+(.+)$/,
    );
    if (refMatch) {
      const book = matchBibleBookName(refMatch[1]);
      if (book) {
        addVerse(
          map,
          book.bookNumber,
          Number(refMatch[2]),
          Number(refMatch[3]),
          refMatch[4].replace(/^"|"$/g, ''),
        );
        currentBookNum = book.bookNumber;
        currentChapterNum = Number(refMatch[2]);
        continue;
      }
    }

    // 3b. Delimited row (CSV / TSV / semicolon / pipe)
    if (delim && line.includes(delim)) {
      const cols = splitDelimitedLine(line, delim);

      // 2-col: "Gen 1:1","In the beginning..."
      if (cols.length === 2) {
        const ref = parseReferenceKey(cols[0]);
        if (ref && cols[1]) {
          addVerse(map, ref.bookNumber, ref.chapterNumber, ref.verseNumber, cols[1]);
          continue;
        }
      }

      // 4-col: Book,Chapter,Verse,Text (or 5+ col where col[0] is verse id)
      if (cols.length >= 4) {
        const firstBook = resolveBookNumber(cols[0]);
        const c1 = Number(cols[1]);
        const v1 = Number(cols[2]);
        if (firstBook && Number.isFinite(c1) && c1 >= 1 && Number.isFinite(v1) && v1 >= 1) {
          addVerse(map, firstBook, c1, v1, cols.slice(3).join(delim));
          continue;
        }
        if (cols.length >= 5) {
          // 5-col: id,book,chapter,verse,text
          const secondBook = resolveBookNumber(cols[1]);
          const c2 = Number(cols[2]);
          const v2 = Number(cols[3]);
          if (secondBook && Number.isFinite(c2) && c2 >= 1 && Number.isFinite(v2) && v2 >= 1) {
            addVerse(map, secondBook, c2, v2, cols.slice(4).join(delim));
            continue;
          }
        }
      }
    }

    // 3c. Heading-based plain text:
    //   "=== Genesis ===" or "Genesis 1" or "Chapter 3"
    const headingClean = line.replace(/^=+\s*|\s*=+$/g, '').trim();
    const bookChapMatch = headingClean.match(/^((?:[1-3]|I{1,3})?\s*[A-Za-z][A-Za-z\s.]*?)\s+(?:Chapter\s+)?(\d+)$/i);
    if (bookChapMatch) {
      const book = matchBibleBookName(bookChapMatch[1]);
      if (book) {
        currentBookNum = book.bookNumber;
        currentChapterNum = Number(bookChapMatch[2]);
        continue;
      }
    }
    const chapOnlyMatch = headingClean.match(/^(?:Chapter|Ch\.?|Psalm)\s+(\d+)$/i);
    if (chapOnlyMatch && currentBookNum) {
      currentChapterNum = Number(chapOnlyMatch[1]);
      continue;
    }
    const standaloneBook = matchBibleBookName(headingClean);
    if (standaloneBook && headingClean.length <= 24) {
      currentBookNum = standaloneBook.bookNumber;
      currentChapterNum = 1;
      continue;
    }

    // 3d. Numbered verse under an active heading: "1:1 In the beginning..." or "1 In the beginning..."
    if (currentBookNum && currentChapterNum) {
      const chVerseLine = line.match(/^(\d+):(\d+)[\t\s.\-]+(.+)$/);
      if (chVerseLine) {
        addVerse(map, currentBookNum, Number(chVerseLine[1]), Number(chVerseLine[2]), chVerseLine[3]);
        currentChapterNum = Number(chVerseLine[1]);
        continue;
      }
      const verseLine = line.match(/^(\d{1,3})[\t\s.\)]+(.{6,})$/);
      if (verseLine) {
        addVerse(map, currentBookNum, currentChapterNum, Number(verseLine[1]), verseLine[2]);
      }
    }
  }

  const label = delim === '\t' ? 'TSV' : delim === ';' ? 'semicolon CSV' : delim === '|' ? 'pipe-delimited text' : delim === ',' ? 'CSV' : 'plain text';
  return validateAndCollect(map, label, clean);
}

export function parseBibleFileContent(
  rawText: string,
  fileName: string,
): ParsedCustomBiblePayload {
  const clean = rawText.replace(/^\uFEFF/, '').trim();
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  const map: VerseMap = new Map();

  if (!clean) {
    throw buildDiagnosticError('empty file', 0, '', 'The selected file has no readable text.');
  }

  // 1. JSON formats (do not misroute bracketed plain text like "[John 3:1] ...")
  const looksLikeJson =
    ext === 'json' ||
    clean.startsWith('{') ||
    (clean.startsWith('[') && !/^\[(?:[1-3]|I{1,3})?\s*[A-Za-z][A-Za-z\s.]*?\s+\d+:\d+\]/.test(clean));
  if (looksLikeJson) {
    if (ext === 'json') {
      return parseJsonBible(clean, map);
    }
    try {
      return parseJsonBible(clean, map);
    } catch {
      // Fall through to XML / plain text when extension is not explicitly .json
    }
  }

  // 2. XML formats (Zefania, OSIS, USFX, Beblia / generic)
  if (ext === 'xml' || ext === 'osis' || ext === 'usfx' || clean.startsWith('<')) {
    if (ext === 'xml' || ext === 'osis' || ext === 'usfx') {
      return parseXmlBible(clean, map);
    }
    try {
      return parseXmlBible(clean, map);
    } catch {
      // Fall through to plain text / delimited parsing
    }
  }

  // 3. Plain Text / CSV / TSV / Semicolon / Pipe formats
  return parsePlainOrDelimitedBible(clean, map);
}

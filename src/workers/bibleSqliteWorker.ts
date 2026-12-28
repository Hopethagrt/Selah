import sqlite3InitModule, { type Database, type Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import {
  BIBLE_BOOKS,
  BIBLE_CATALOG,
  extractScriptureReferences,
  getBookByNumber,
  parseScriptureReference,
} from '../data/bibleCanon';
import type {
  BibleBookmarkRecord,
  BibleHighlightColor,
  BibleHighlightRecord,
  BibleSearchHit,
  BibleTestamentId,
  BibleVerseRecord,
  InstalledBibleTranslation,
} from '../types';

const IDB_NAME = 'selahcue_bible_sqlite_v1';
const IDB_STORE = 'sqlite_files';
const IDB_KEY = 'bible_main.sqlite3';

let sqlite3: Sqlite3Static | null = null;
let db: Database | null = null;
let initPromise: Promise<void> | null = null;

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const idb = req.result;
      if (!idb.objectStoreNames.contains(IDB_STORE)) {
        idb.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

async function readDbBytesFromIdb(): Promise<Uint8Array | null> {
  try {
    const idb = await openIdb();
    return await new Promise<Uint8Array | null>((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(IDB_KEY);
      req.onsuccess = () => {
        const res = req.result;
        if (res instanceof Uint8Array) resolve(res);
        else if (res instanceof ArrayBuffer) resolve(new Uint8Array(res));
        else resolve(null);
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => idb.close();
    });
  } catch {
    return null;
  }
}

async function writeDbBytesToIdb(bytes: Uint8Array): Promise<void> {
  const idb = await openIdb();
  await new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    store.put(bytes, IDB_KEY);
    tx.oncomplete = () => {
      idb.close();
      resolve();
    };
    tx.onerror = () => {
      idb.close();
      reject(tx.error ?? new Error('Failed to persist SQLite database to IndexedDB'));
    };
  });
}

async function persistDb(): Promise<void> {
  if (!sqlite3 || !db || !db.pointer) return;
  const exported = sqlite3.capi.sqlite3_js_db_export(db.pointer);
  const copy = new Uint8Array(exported);
  await writeDbBytesToIdb(copy);
}

function ensureSchema(database: Database) {
  database.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS translations (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      language TEXT NOT NULL DEFAULT 'en',
      license_type TEXT NOT NULL,
      license_note TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      installed_at INTEGER NOT NULL,
      verse_count INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS testaments (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      sort_order INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS books (
      book_number INTEGER PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      testament_id TEXT NOT NULL REFERENCES testaments(id),
      chapters_count INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chapters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      translation_id TEXT NOT NULL REFERENCES translations(id) ON DELETE CASCADE,
      book_number INTEGER NOT NULL REFERENCES books(book_number),
      chapter_number INTEGER NOT NULL,
      verse_count INTEGER NOT NULL,
      UNIQUE(translation_id, book_number, chapter_number)
    );
    CREATE TABLE IF NOT EXISTS verses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      translation_id TEXT NOT NULL REFERENCES translations(id) ON DELETE CASCADE,
      book_number INTEGER NOT NULL REFERENCES books(book_number),
      chapter_number INTEGER NOT NULL,
      verse_number INTEGER NOT NULL,
      ref_key TEXT NOT NULL,
      text TEXT NOT NULL,
      UNIQUE(translation_id, book_number, chapter_number, verse_number)
    );
    CREATE INDEX IF NOT EXISTS idx_verses_lookup
      ON verses(translation_id, book_number, chapter_number, verse_number);
    CREATE INDEX IF NOT EXISTS idx_verses_ref
      ON verses(translation_id, ref_key);
    CREATE VIRTUAL TABLE IF NOT EXISTS verses_fts USING fts5(
      translation_id UNINDEXED,
      book_number UNINDEXED,
      testament_id UNINDEXED,
      chapter_number UNINDEXED,
      verse_number UNINDEXED,
      text,
      tokenize='porter unicode61'
    );
    CREATE TABLE IF NOT EXISTS bookmarks (
      id TEXT PRIMARY KEY,
      translation_id TEXT NOT NULL,
      book_number INTEGER NOT NULL,
      chapter_number INTEGER NOT NULL,
      verse_number INTEGER NOT NULL,
      ref_key TEXT NOT NULL,
      label TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS highlights (
      translation_id TEXT NOT NULL,
      book_number INTEGER NOT NULL,
      chapter_number INTEGER NOT NULL,
      verse_number INTEGER NOT NULL,
      color TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY(translation_id, book_number, chapter_number, verse_number)
    );
  `);

  database.transaction(() => {
    database.exec(`
      INSERT OR IGNORE INTO testaments(id, name, sort_order) VALUES
        ('OT', 'Old Testament', 1),
        ('NT', 'New Testament', 2);
    `);
    const bookStmt = database.prepare(`
      INSERT OR IGNORE INTO books(book_number, code, name, testament_id, chapters_count)
      VALUES (?, ?, ?, ?, ?);
    `);
    try {
      for (const b of BIBLE_BOOKS) {
        bookStmt.bind([b.bookNumber, b.code, b.name, b.testament, b.chaptersCount]);
        bookStmt.stepReset();
      }
    } finally {
      bookStmt.finalize();
    }
  });
}

function insertTranslationTuples(
  database: Database,
  meta: {
    code: string;
    name: string;
    language: string;
    licenseType: string;
    licenseNote: string;
    isDefault: boolean;
  },
  tuples: Array<{
    bookNumber: number;
    chapterNumber: number;
    verseNumber: number;
    text: string;
  }>,
): InstalledBibleTranslation {
  const translationId = meta.code.trim().toUpperCase();
  const now = Date.now();

  const existingDefault = database.selectValue(
    'SELECT COUNT(*) FROM translations WHERE is_default = 1 AND id != ?',
    [translationId],
  ) as number;
  const shouldBeDefault = meta.isDefault || existingDefault === 0;

  database.transaction(() => {
    // Clean any previous copy of same code cleanly
    database.exec({ sql: 'DELETE FROM verses_fts WHERE translation_id = ?', bind: [translationId] });
    database.exec({ sql: 'DELETE FROM verses WHERE translation_id = ?', bind: [translationId] });
    database.exec({ sql: 'DELETE FROM chapters WHERE translation_id = ?', bind: [translationId] });
    database.exec({ sql: 'DELETE FROM translations WHERE id = ?', bind: [translationId] });

    if (shouldBeDefault) {
      database.exec('UPDATE translations SET is_default = 0');
    }

    database.exec({
      sql: `INSERT INTO translations(id, code, name, language, license_type, license_note, is_default, installed_at, verse_count)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      bind: [
        translationId,
        translationId,
        meta.name.trim(),
        meta.language || 'en',
        meta.licenseType,
        meta.licenseNote,
        shouldBeDefault ? 1 : 0,
        now,
        tuples.length,
      ],
    });

    const chapterCounts = new Map<string, number>();
    const verseStmt = database.prepare(
      `INSERT INTO verses(translation_id, book_number, chapter_number, verse_number, ref_key, text)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const ftsStmt = database.prepare(
      `INSERT INTO verses_fts(translation_id, book_number, testament_id, chapter_number, verse_number, text)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const chStmt = database.prepare(
      `INSERT INTO chapters(translation_id, book_number, chapter_number, verse_count)
       VALUES (?, ?, ?, ?)`,
    );

    try {
      for (const row of tuples) {
        const book = getBookByNumber(row.bookNumber);
        if (!book) continue;
        const refKey = `${book.name} ${row.chapterNumber}:${row.verseNumber}`;
        const chKey = `${row.bookNumber}:${row.chapterNumber}`;
        chapterCounts.set(chKey, (chapterCounts.get(chKey) ?? 0) + 1);

        verseStmt.bind([
          translationId,
          row.bookNumber,
          row.chapterNumber,
          row.verseNumber,
          refKey,
          row.text,
        ]);
        verseStmt.stepReset();

        ftsStmt.bind([
          translationId,
          row.bookNumber,
          book.testament,
          row.chapterNumber,
          row.verseNumber,
          row.text,
        ]);
        ftsStmt.stepReset();
      }

      for (const [chKey, vCount] of chapterCounts.entries()) {
        const [bStr, cStr] = chKey.split(':');
        chStmt.bind([translationId, Number(bStr), Number(cStr), vCount]);
        chStmt.stepReset();
      }
    } finally {
      verseStmt.finalize();
      ftsStmt.finalize();
      chStmt.finalize();
    }
  });

  return {
    id: translationId,
    code: translationId,
    name: meta.name.trim(),
    language: meta.language || 'en',
    licenseType: meta.licenseType,
    licenseNote: meta.licenseNote,
    isDefault: shouldBeDefault,
    installedAt: now,
    verseCount: tuples.length,
  };
}

function compactArrayToTuples(compact: string[][][]) {
  const tuples: Array<{
    bookNumber: number;
    chapterNumber: number;
    verseNumber: number;
    text: string;
  }> = [];
  for (let bIdx = 0; bIdx < compact.length; bIdx++) {
    const chapters = compact[bIdx];
    if (!Array.isArray(chapters)) continue;
    for (let cIdx = 0; cIdx < chapters.length; cIdx++) {
      const verses = chapters[cIdx];
      if (!Array.isArray(verses)) continue;
      for (let vIdx = 0; vIdx < verses.length; vIdx++) {
        const text = String(verses[vIdx] ?? '').trim();
        if (text) {
          tuples.push({
            bookNumber: bIdx + 1,
            chapterNumber: cIdx + 1,
            verseNumber: vIdx + 1,
            text,
          });
        }
      }
    }
  }
  return tuples;
}

async function installBundled(code: string, isDefault = false): Promise<InstalledBibleTranslation> {
  if (!db) throw new Error('Database not initialized');
  const entry = BIBLE_CATALOG.find((c) => c.code.toUpperCase() === code.toUpperCase());
  if (!entry || !entry.bundlePath) {
    throw new Error(`Translation "${code}" does not include a redistributable bundle.`);
  }
  const resp = await fetch(entry.bundlePath);
  if (!resp.ok) {
    throw new Error(`Could not load local bundle for ${entry.code} (HTTP ${resp.status}).`);
  }
  const compact = (await resp.json()) as string[][][];
  const tuples = compactArrayToTuples(compact);
  const installed = insertTranslationTuples(
    db,
    {
      code: entry.code,
      name: entry.name,
      language: entry.language,
      licenseType: entry.licenseType,
      licenseNote: entry.licenseNote,
      isDefault,
    },
    tuples,
  );
  await persistDb();
  return installed;
}

async function initEngine(): Promise<void> {
  if (db) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const initFn = sqlite3InitModule as unknown as (
      opts?: Record<string, unknown>,
    ) => ReturnType<typeof sqlite3InitModule>;
    sqlite3 = await initFn({
      locateFile: (file: string) => (file === 'sqlite3.wasm' ? '/sqlite3.wasm' : file),
    });

    const savedBytes = await readDbBytesFromIdb();
    const database = new sqlite3.oo1.DB();

    if (savedBytes && savedBytes.byteLength > 0 && database.pointer) {
      try {
        const ptr = sqlite3.wasm.allocFromTypedArray(savedBytes);
        const rc = sqlite3.capi.sqlite3_deserialize(
          database.pointer,
          'main',
          ptr,
          savedBytes.byteLength,
          savedBytes.byteLength,
          sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite3.capi.SQLITE_DESERIALIZE_RESIZEABLE,
        );
        database.checkRc(rc);
      } catch {
        // Fallback cleanly to fresh DB if saved blob was corrupt
      }
    }

    ensureSchema(database);
    db = database;

    const installedCount = (database.selectValue('SELECT COUNT(*) FROM translations') as number) || 0;
    if (installedCount === 0) {
      await installBundled('KJV', true);
    }
  })();

  return initPromise;
}

function listTranslations(): InstalledBibleTranslation[] {
  if (!db) return [];
  const rows = db.selectObjects(
    `SELECT id, code, name, language, license_type, license_note, is_default, installed_at, verse_count
     FROM translations ORDER BY is_default DESC, installed_at ASC`,
  ) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    code: String(r.code),
    name: String(r.name),
    language: String(r.language),
    licenseType: String(r.license_type),
    licenseNote: String(r.license_note),
    isDefault: Number(r.is_default) === 1,
    installedAt: Number(r.installed_at),
    verseCount: Number(r.verse_count),
  }));
}

function getChapter(
  translationId: string,
  bookNumber: number,
  chapterNumber: number,
): BibleVerseRecord[] {
  if (!db) return [];
  const rows = db.selectObjects(
    `SELECT translation_id, book_number, chapter_number, verse_number, ref_key, text
     FROM verses
     WHERE translation_id = ? AND book_number = ? AND chapter_number = ?
     ORDER BY verse_number ASC`,
    [translationId.toUpperCase(), bookNumber, chapterNumber],
  ) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    translationId: String(r.translation_id),
    bookNumber: Number(r.book_number),
    chapterNumber: Number(r.chapter_number),
    verseNumber: Number(r.verse_number),
    refKey: String(r.ref_key),
    text: String(r.text),
  }));
}

function buildFtsQuery(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Preserve quoted exact phrase search while keeping tokens safe for FTS5 syntax
  const phraseMatch = trimmed.match(/^"([^"]+)"$/);
  if (phraseMatch) {
    const words = phraseMatch[1]
      .split(/[^\p{L}\p{N}]+/u)
      .map((w) => w.trim())
      .filter(Boolean);
    if (words.length === 0) return null;
    return `"${words.join(' ')}"`;
  }

  const tokens = trimmed
    .split(/[^\p{L}\p{N}]+/u)
    .map((w) => w.trim())
    .filter(Boolean);
  if (tokens.length === 0) return null;
  if (tokens.length === 1) {
    return `${tokens[0]}*`;
  }
  return tokens.map((t) => `"${t}"`).join(' ');
}

const SPOKEN_STOPWORDS = new Set([
  'the', 'and', 'of', 'to', 'in', 'is', 'it', 'you', 'that', 'he', 'was', 'for',
  'on', 'are', 'as', 'with', 'his', 'they', 'at', 'be', 'this', 'from', 'i',
  'have', 'or', 'by', 'one', 'had', 'not', 'but', 'what', 'all', 'were', 'we',
  'when', 'your', 'can', 'said', 'there', 'let', 'lets', 'read', 'turn', 'open',
  'scripture', 'bible', 'chapter', 'verse', 'verses', 'says', 'say', 'pastor',
  'speaker', 'book', 'go', 'look', 'into', 'our', 'bibles', 'me', 'my', 'today',
  'about', 'like', 'where', 'will', 'also', 'us', 'who', 'them', 'her', 'she',
]);

function extractSpokenContentTokens(raw: string): string[] {
  return [
    ...new Set(
      raw
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .map((w) => w.trim())
        .filter((w) => w.length >= 3 && !SPOKEN_STOPWORDS.has(w)),
    ),
  ];
}

function searchBible(params: {
  query: string;
  translationId: string;
  testamentScope?: 'ALL' | BibleTestamentId;
  bookNumber?: number | null;
  limit?: number;
  spokenMatch?: boolean;
}): BibleSearchHit[] {
  if (!db) return [];
  const {
    query,
    translationId,
    testamentScope = 'ALL',
    bookNumber = null,
    limit = 60,
    spokenMatch = false,
  } = params;
  const tCode = translationId.toUpperCase();
  const hits: BibleSearchHit[] = [];
  const seenKeys = new Set<string>();

  // 1. Direct or spoken-sentence Scripture reference match (e.g., "John 3:16", "Turn to Romans 8:28")
  const directRef = parseScriptureReference(query);
  const extractedRefs = directRef
    ? [directRef]
    : spokenMatch
      ? extractScriptureReferences(query)
      : [];

  // If a verse-specific reference (e.g. "John 3:16") and a chapter-only reference
  // (e.g. trailing partial "John 3") target the same chapter, keep only the specific one.
  const specificChapters = new Set(
    extractedRefs
      .filter((r) => r.startVerse !== undefined)
      .map((r) => `${r.book.bookNumber}:${r.chapter}`),
  );
  const refsToSearch = extractedRefs.filter(
    (r) => r.startVerse !== undefined || !specificChapters.has(`${r.book.bookNumber}:${r.chapter}`),
  );

  for (const ref of refsToSearch) {
    const vStart = ref.startVerse ?? 1;
    const vEnd = ref.endVerse ?? (ref.startVerse ? ref.startVerse : 12);
    const refRows = db.selectObjects(
      `SELECT v.translation_id, v.book_number, b.name AS book_name, b.testament_id,
              v.chapter_number, v.verse_number, v.ref_key, v.text
       FROM verses v
       JOIN books b ON b.book_number = v.book_number
       WHERE v.translation_id = ?
         AND v.book_number = ?
         AND v.chapter_number = ?
         AND v.verse_number BETWEEN ? AND ?
       ORDER BY v.verse_number ASC`,
      [tCode, ref.book.bookNumber, ref.chapter, vStart, vEnd],
    ) as Array<Record<string, unknown>>;

    for (const r of refRows) {
      const key = `${r.book_number}:${r.chapter_number}:${r.verse_number}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      hits.push({
        translationId: String(r.translation_id),
        translationCode: tCode,
        bookNumber: Number(r.book_number),
        bookName: String(r.book_name),
        testamentId: String(r.testament_id) as BibleTestamentId,
        chapterNumber: Number(r.chapter_number),
        verseNumber: Number(r.verse_number),
        refKey: String(r.ref_key),
        text: String(r.text),
        isReferenceMatch: true,
      });
    }
  }

  const hasSatisfiedRef = refsToSearch.length > 0 && hits.length > 0;

  // 2. Exact/AND Full-Text Search (FTS5)
  const ftsQuery = buildFtsQuery(query);
  if (ftsQuery && !hasSatisfiedRef && hits.length < limit) {
    const whereClauses = ['verses_fts MATCH ?', 'f.translation_id = ?'];
    const bindParams: Array<string | number> = [ftsQuery, tCode];

    if (testamentScope === 'OT' || testamentScope === 'NT') {
      whereClauses.push('f.testament_id = ?');
      bindParams.push(testamentScope);
    }
    if (typeof bookNumber === 'number' && bookNumber >= 1 && bookNumber <= 66) {
      whereClauses.push('f.book_number = ?');
      bindParams.push(bookNumber);
    }
    bindParams.push(limit);

    try {
      const ftsRows = db.selectObjects(
        `SELECT f.translation_id, f.book_number, b.name AS book_name, f.testament_id,
                f.chapter_number, f.verse_number,
                (b.name || ' ' || f.chapter_number || ':' || f.verse_number) AS ref_key,
                f.text
         FROM verses_fts f
         JOIN books b ON b.book_number = f.book_number
         WHERE ${whereClauses.join(' AND ')}
         ORDER BY bm25(verses_fts), f.book_number ASC, f.chapter_number ASC, f.verse_number ASC
         LIMIT ?`,
        bindParams,
      ) as Array<Record<string, unknown>>;

      for (const r of ftsRows) {
        const key = `${r.book_number}:${r.chapter_number}:${r.verse_number}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        hits.push({
          translationId: String(r.translation_id),
          translationCode: tCode,
          bookNumber: Number(r.book_number),
          bookName: String(r.book_name),
          testamentId: String(r.testament_id) as BibleTestamentId,
          chapterNumber: Number(r.chapter_number),
          verseNumber: Number(r.verse_number),
          refKey: String(r.ref_key),
          text: String(r.text),
        });
      }
    } catch {
      // Fall back to spoken OR / LIKE query below
    }
  }

  // 3. Spoken-quote FTS5 OR+BM25 overlap fallback (handles natural speech with extra intro words)
  if (spokenMatch && hits.length === 0) {
    const contentTokens = extractSpokenContentTokens(query);
    if (contentTokens.length >= 2) {
      const orFts = contentTokens.slice(0, 10).map((t) => `"${t}"`).join(' OR ');
      const whereClauses = ['verses_fts MATCH ?', 'f.translation_id = ?'];
      const bindParams: Array<string | number> = [orFts, tCode];
      if (testamentScope === 'OT' || testamentScope === 'NT') {
        whereClauses.push('f.testament_id = ?');
        bindParams.push(testamentScope);
      }
      if (typeof bookNumber === 'number' && bookNumber >= 1 && bookNumber <= 66) {
        whereClauses.push('f.book_number = ?');
        bindParams.push(bookNumber);
      }
      bindParams.push(30);

      try {
        const rawRows = db.selectObjects(
          `SELECT f.translation_id, f.book_number, b.name AS book_name, f.testament_id,
                  f.chapter_number, f.verse_number,
                  (b.name || ' ' || f.chapter_number || ':' || f.verse_number) AS ref_key,
                  f.text
           FROM verses_fts f
           JOIN books b ON b.book_number = f.book_number
           WHERE ${whereClauses.join(' AND ')}
           ORDER BY bm25(verses_fts)
           LIMIT ?`,
          bindParams,
        ) as Array<Record<string, unknown>>;

        const minOverlap = contentTokens.length >= 3 ? 2 : 2;
        const scored = rawRows
          .map((r, idx) => {
            const lower = String(r.text).toLowerCase();
            const matchedCount = contentTokens.reduce(
              (acc, tok) => (lower.includes(tok) ? acc + 1 : acc),
              0,
            );
            return { r, idx, matchedCount };
          })
          .filter((item) => item.matchedCount >= minOverlap)
          .sort((a, b) => b.matchedCount - a.matchedCount || a.idx - b.idx);

        for (const { r } of scored.slice(0, limit)) {
          const key = `${r.book_number}:${r.chapter_number}:${r.verse_number}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          hits.push({
            translationId: String(r.translation_id),
            translationCode: tCode,
            bookNumber: Number(r.book_number),
            bookName: String(r.book_name),
            testamentId: String(r.testament_id) as BibleTestamentId,
            chapterNumber: Number(r.chapter_number),
            verseNumber: Number(r.verse_number),
            refKey: String(r.ref_key),
            text: String(r.text),
          });
        }
      } catch {
        // Fall through to LIKE
      }
    }
  }

  // 4. Exact substring fallback if no FTS hit yet (e.g. phrase with punctuation)
  if (hits.length === 0 && query.trim().length >= 2) {
    const cleanNeedle = `%${query.trim().replace(/^"|"$/g, '')}%`;
    const whereClauses = ['v.translation_id = ?', 'v.text LIKE ?'];
    const bindParams: Array<string | number> = [tCode, cleanNeedle];
    if (testamentScope === 'OT' || testamentScope === 'NT') {
      whereClauses.push('b.testament_id = ?');
      bindParams.push(testamentScope);
    }
    if (typeof bookNumber === 'number' && bookNumber >= 1 && bookNumber <= 66) {
      whereClauses.push('v.book_number = ?');
      bindParams.push(bookNumber);
    }
    bindParams.push(limit);

    const likeRows = db.selectObjects(
      `SELECT v.translation_id, v.book_number, b.name AS book_name, b.testament_id,
              v.chapter_number, v.verse_number, v.ref_key, v.text
       FROM verses v
       JOIN books b ON b.book_number = v.book_number
       WHERE ${whereClauses.join(' AND ')}
       ORDER BY v.book_number ASC, v.chapter_number ASC, v.verse_number ASC
       LIMIT ?`,
      bindParams,
    ) as Array<Record<string, unknown>>;

    for (const r of likeRows) {
      hits.push({
        translationId: String(r.translation_id),
        translationCode: tCode,
        bookNumber: Number(r.book_number),
        bookName: String(r.book_name),
        testamentId: String(r.testament_id) as BibleTestamentId,
        chapterNumber: Number(r.chapter_number),
        verseNumber: Number(r.verse_number),
        refKey: String(r.ref_key),
        text: String(r.text),
      });
    }
  }

  return hits.slice(0, limit);
}

function listAnnotations(): {
  bookmarks: BibleBookmarkRecord[];
  highlights: BibleHighlightRecord[];
} {
  if (!db) return { bookmarks: [], highlights: [] };
  const bmRows = db.selectObjects(
    'SELECT id, translation_id, book_number, chapter_number, verse_number, ref_key, label, created_at FROM bookmarks ORDER BY created_at DESC',
  ) as Array<Record<string, unknown>>;
  const hlRows = db.selectObjects(
    'SELECT translation_id, book_number, chapter_number, verse_number, color, updated_at FROM highlights',
  ) as Array<Record<string, unknown>>;

  return {
    bookmarks: bmRows.map((r) => ({
      id: String(r.id),
      translationId: String(r.translation_id),
      bookNumber: Number(r.book_number),
      chapterNumber: Number(r.chapter_number),
      verseNumber: Number(r.verse_number),
      refKey: String(r.ref_key),
      label: String(r.label),
      createdAt: Number(r.created_at),
    })),
    highlights: hlRows.map((r) => ({
      translationId: String(r.translation_id),
      bookNumber: Number(r.book_number),
      chapterNumber: Number(r.chapter_number),
      verseNumber: Number(r.verse_number),
      color: String(r.color) as BibleHighlightColor,
      updatedAt: Number(r.updated_at),
    })),
  };
}

self.onmessage = async (event: MessageEvent) => {
  const { id, type, payload } = event.data ?? {};
  try {
    await initEngine();
    if (!db) throw new Error('SQLite Bible database could not be initialized.');

    switch (type) {
      case 'INIT': {
        self.postMessage({
          id,
          ok: true,
          data: {
            translations: listTranslations(),
            annotations: listAnnotations(),
          },
        });
        break;
      }

      case 'LIST_TRANSLATIONS': {
        self.postMessage({ id, ok: true, data: listTranslations() });
        break;
      }

      case 'GET_CHAPTER': {
        const verses = getChapter(
          String(payload.translationId),
          Number(payload.bookNumber),
          Number(payload.chapterNumber),
        );
        self.postMessage({ id, ok: true, data: verses });
        break;
      }

      case 'SEARCH': {
        const hits = searchBible(payload);
        self.postMessage({ id, ok: true, data: hits });
        break;
      }

      case 'INSTALL_BUNDLED': {
        const installed = await installBundled(
          String(payload.code),
          Boolean(payload.isDefault),
        );
        self.postMessage({
          id,
          ok: true,
          data: { installed, translations: listTranslations() },
        });
        break;
      }

      case 'IMPORT_CUSTOM': {
        const installed = insertTranslationTuples(
          db,
          {
            code: String(payload.code),
            name: String(payload.name),
            language: String(payload.language || 'en'),
            licenseType: 'licensed-import',
            licenseNote: String(
              payload.licenseNote || 'User-authorized local translation import',
            ),
            isDefault: Boolean(payload.isDefault),
          },
          payload.verseTuples,
        );
        await persistDb();
        self.postMessage({
          id,
          ok: true,
          data: { installed, translations: listTranslations() },
        });
        break;
      }

      case 'SET_DEFAULT': {
        const code = String(payload.code).toUpperCase();
        db.transaction(() => {
          db!.exec('UPDATE translations SET is_default = 0');
          db!.exec({ sql: 'UPDATE translations SET is_default = 1 WHERE code = ?', bind: [code] });
        });
        await persistDb();
        self.postMessage({ id, ok: true, data: listTranslations() });
        break;
      }

      case 'REMOVE_TRANSLATION': {
        const code = String(payload.code).toUpperCase();
        const total = (db.selectValue('SELECT COUNT(*) FROM translations') as number) || 0;
        if (total <= 1) {
          throw new Error('At least one offline Bible translation must remain installed.');
        }
        db.transaction(() => {
          db!.exec({ sql: 'DELETE FROM verses_fts WHERE translation_id = ?', bind: [code] });
          db!.exec({ sql: 'DELETE FROM verses WHERE translation_id = ?', bind: [code] });
          db!.exec({ sql: 'DELETE FROM chapters WHERE translation_id = ?', bind: [code] });
          db!.exec({ sql: 'DELETE FROM translations WHERE id = ?', bind: [code] });
          const defaultCnt = (db!.selectValue('SELECT COUNT(*) FROM translations WHERE is_default = 1') as number) || 0;
          if (defaultCnt === 0) {
            db!.exec(
              'UPDATE translations SET is_default = 1 WHERE id = (SELECT id FROM translations ORDER BY installed_at ASC LIMIT 1)',
            );
          }
        });
        await persistDb();
        self.postMessage({ id, ok: true, data: listTranslations() });
        break;
      }

      case 'TOGGLE_BOOKMARK': {
        const { translationId, bookNumber, chapterNumber, verseNumber, refKey, label } = payload;
        const bmId = `${String(translationId).toUpperCase()}-${bookNumber}-${chapterNumber}-${verseNumber}`;
        const existing = db.selectValue('SELECT COUNT(*) FROM bookmarks WHERE id = ?', [bmId]) as number;
        if (existing > 0) {
          db.exec({ sql: 'DELETE FROM bookmarks WHERE id = ?', bind: [bmId] });
        } else {
          db.exec({
            sql: `INSERT INTO bookmarks(id, translation_id, book_number, chapter_number, verse_number, ref_key, label, created_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            bind: [
              bmId,
              String(translationId).toUpperCase(),
              Number(bookNumber),
              Number(chapterNumber),
              Number(verseNumber),
              String(refKey),
              String(label || ''),
              Date.now(),
            ],
          });
        }
        await persistDb();
        self.postMessage({ id, ok: true, data: listAnnotations() });
        break;
      }

      case 'SET_HIGHLIGHT': {
        const { translationId, bookNumber, chapterNumber, verseNumber, color } = payload;
        const tId = String(translationId).toUpperCase();
        if (!color) {
          db.exec({
            sql: 'DELETE FROM highlights WHERE translation_id = ? AND book_number = ? AND chapter_number = ? AND verse_number = ?',
            bind: [tId, Number(bookNumber), Number(chapterNumber), Number(verseNumber)],
          });
        } else {
          db.exec({
            sql: `INSERT OR REPLACE INTO highlights(translation_id, book_number, chapter_number, verse_number, color, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?)`,
            bind: [
              tId,
              Number(bookNumber),
              Number(chapterNumber),
              Number(verseNumber),
              String(color),
              Date.now(),
            ],
          });
        }
        await persistDb();
        self.postMessage({ id, ok: true, data: listAnnotations() });
        break;
      }

      default:
        throw new Error(`Unknown Bible worker command: ${String(type)}`);
    }
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : 'Bible database operation failed.',
    });
  }
};

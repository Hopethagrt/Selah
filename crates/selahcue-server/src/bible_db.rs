use rusqlite::{params, Connection, OptionalExtension};
use selahcue_core::{
    extract_scripture_references, get_book_by_number, normalize_spoken_cue, BIBLE_BOOKS,
};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledTranslation {
    pub id: String,
    pub code: String,
    pub name: String,
    pub language: String,
    pub license_type: String,
    pub license_note: String,
    pub is_default: bool,
    pub installed_at: i64,
    pub verse_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BibleVerseRecord {
    pub translation_id: String,
    pub book_number: u16,
    pub chapter_number: u16,
    pub verse_number: u16,
    pub ref_key: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BibleSearchHit {
    pub translation_id: String,
    pub translation_code: String,
    pub book_number: u16,
    pub book_name: String,
    pub testament_id: String,
    pub chapter_number: u16,
    pub verse_number: u16,
    pub ref_key: String,
    pub text: String,
    pub is_reference_match: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BibleBookmarkRecord {
    pub id: String,
    pub translation_id: String,
    pub book_number: u16,
    pub chapter_number: u16,
    pub verse_number: u16,
    pub ref_key: String,
    pub label: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BibleHighlightRecord {
    pub translation_id: String,
    pub book_number: u16,
    pub chapter_number: u16,
    pub verse_number: u16,
    pub color: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BibleAnnotations {
    pub bookmarks: Vec<BibleBookmarkRecord>,
    pub highlights: Vec<BibleHighlightRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VerseTupleInput {
    pub book_number: u16,
    pub chapter_number: u16,
    pub verse_number: u16,
    pub text: String,
}

pub struct BundledMeta {
    pub code: &'static str,
    pub name: &'static str,
    pub language: &'static str,
    pub license_type: &'static str,
    pub license_note: &'static str,
    pub file_name: &'static str,
}

pub const BUNDLED_BIBLE_CATALOG: &[BundledMeta] = &[
    BundledMeta {
        code: "KJV",
        name: "King James Version (1769)",
        language: "en",
        license_type: "public-domain",
        license_note: "Public Domain · Included locally for immediate offline use",
        file_name: "kjv.json",
    },
    BundledMeta {
        code: "BSB",
        name: "Berean Standard Bible",
        language: "en",
        license_type: "open-license",
        license_note: "Public Domain / Open Berean License · Ready for 1-click offline install",
        file_name: "bsb.json",
    },
    BundledMeta {
        code: "ASV",
        name: "American Standard Version (1901)",
        language: "en",
        license_type: "public-domain",
        license_note: "Public Domain · Ready for 1-click offline install",
        file_name: "asv.json",
    },
    BundledMeta {
        code: "BBE",
        name: "Bible in Basic English",
        language: "en",
        license_type: "public-domain",
        license_note: "Public Domain · Ready for 1-click offline install",
        file_name: "bbe.json",
    },
    BundledMeta {
        code: "YLT",
        name: "Young's Literal Translation",
        language: "en",
        license_type: "public-domain",
        license_note: "Public Domain · Ready for 1-click offline install",
        file_name: "ylt.json",
    },
];

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[derive(Clone)]
pub struct BibleDatabase {
    conn: Arc<Mutex<Connection>>,
    bibles_dir: PathBuf,
}

impl BibleDatabase {
    pub fn open(db_path: &Path, bibles_dir: &Path) -> Result<Self, String> {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Failed creating Bible DB dir: {e}"))?;
        }
        let conn = Connection::open(db_path)
            .map_err(|e| format!("Failed opening Bible SQLite DB: {e}"))?;
        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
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
            INSERT OR IGNORE INTO testaments(id, name, sort_order) VALUES
              ('OT', 'Old Testament', 1),
              ('NT', 'New Testament', 2);
            "#,
        )
        .map_err(|e| format!("Failed initializing SQLite schema: {e}"))?;

        {
            let mut stmt = conn
                .prepare(
                    "INSERT OR IGNORE INTO books(book_number, code, name, testament_id, chapters_count) VALUES (?1, ?2, ?3, ?4, ?5)",
                )
                .map_err(|e| e.to_string())?;
            for b in BIBLE_BOOKS {
                let test_str = match b.testament {
                    selahcue_core::bible_canon::Testament::OT => "OT",
                    selahcue_core::bible_canon::Testament::NT => "NT",
                };
                stmt.execute(params![b.book_number, b.code, b.name, test_str, b.chapters_count])
                    .map_err(|e| e.to_string())?;
            }
        }

        let instance = Self {
            conn: Arc::new(Mutex::new(conn)),
            bibles_dir: bibles_dir.to_path_buf(),
        };
        instance.seed_default_if_empty()?;
        Ok(instance)
    }

    fn seed_default_if_empty(&self) -> Result<(), String> {
        let count: i64 = {
            let conn = self.conn.lock().map_err(|_| "DB lock poisoned")?;
            conn.query_row("SELECT COUNT(*) FROM translations", [], |row| row.get(0))
                .map_err(|e| e.to_string())?
        };
        if count == 0 {
            let kjv_path = self.bibles_dir.join("kjv.json");
            if kjv_path.exists() {
                let _ = self.install_bundled("KJV", true);
            }
        }
        Ok(())
    }

    pub fn list_translations(&self) -> Result<Vec<InstalledTranslation>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned")?;
        let mut stmt = conn
            .prepare(
                "SELECT id, code, name, language, license_type, license_note, is_default, installed_at, verse_count
                 FROM translations ORDER BY is_default DESC, installed_at ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                Ok(InstalledTranslation {
                    id: row.get(0)?,
                    code: row.get(1)?,
                    name: row.get(2)?,
                    language: row.get(3)?,
                    license_type: row.get(4)?,
                    license_note: row.get(5)?,
                    is_default: row.get::<_, i64>(6)? != 0,
                    installed_at: row.get(7)?,
                    verse_count: row.get(8)?,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn get_annotations(&self) -> Result<BibleAnnotations, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned")?;
        let mut b_stmt = conn
            .prepare(
                "SELECT id, translation_id, book_number, chapter_number, verse_number, ref_key, label, created_at
                 FROM bookmarks ORDER BY created_at DESC",
            )
            .map_err(|e| e.to_string())?;
        let bookmarks = b_stmt
            .query_map([], |row| {
                Ok(BibleBookmarkRecord {
                    id: row.get(0)?,
                    translation_id: row.get(1)?,
                    book_number: row.get(2)?,
                    chapter_number: row.get(3)?,
                    verse_number: row.get(4)?,
                    ref_key: row.get(5)?,
                    label: row.get(6)?,
                    created_at: row.get(7)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        let mut h_stmt = conn
            .prepare(
                "SELECT translation_id, book_number, chapter_number, verse_number, color, updated_at
                 FROM highlights ORDER BY updated_at DESC",
            )
            .map_err(|e| e.to_string())?;
        let highlights = h_stmt
            .query_map([], |row| {
                Ok(BibleHighlightRecord {
                    translation_id: row.get(0)?,
                    book_number: row.get(1)?,
                    chapter_number: row.get(2)?,
                    verse_number: row.get(3)?,
                    color: row.get(4)?,
                    updated_at: row.get(5)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        Ok(BibleAnnotations {
            bookmarks,
            highlights,
        })
    }

    pub fn get_chapter(
        &self,
        translation_id: &str,
        book_number: u16,
        chapter_number: u16,
    ) -> Result<Vec<BibleVerseRecord>, String> {
        let tid = translation_id.trim().to_uppercase();
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned")?;
        let mut stmt = conn
            .prepare(
                "SELECT translation_id, book_number, chapter_number, verse_number, ref_key, text
                 FROM verses
                 WHERE translation_id = ?1 AND book_number = ?2 AND chapter_number = ?3
                 ORDER BY verse_number ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![tid, book_number, chapter_number], |row| {
                Ok(BibleVerseRecord {
                    translation_id: row.get(0)?,
                    book_number: row.get(1)?,
                    chapter_number: row.get(2)?,
                    verse_number: row.get(3)?,
                    ref_key: row.get(4)?,
                    text: row.get(5)?,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn search(
        &self,
        query: &str,
        translation_id: &str,
        testament_scope: &str,
        book_number: Option<u16>,
        limit: usize,
        spoken_match: bool,
    ) -> Result<Vec<BibleSearchHit>, String> {
        let tid = translation_id.trim().to_uppercase();
        let capped_limit = limit.clamp(1, 100);
        let raw_query = query.trim();
        if raw_query.is_empty() {
            return Ok(Vec::new());
        }

        let effective_query = if spoken_match {
            normalize_spoken_cue(raw_query)
        } else {
            raw_query.to_string()
        };

        let mut hits: Vec<BibleSearchHit> = Vec::new();
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned")?;

        // 1. Canonical scripture reference lookup
        let extracted_refs = extract_scripture_references(&effective_query);
        // If a verse-specific reference (e.g. "John 3:16") and a chapter-only reference
        // (e.g. trailing partial "John 3") target the same chapter, keep only the specific one.
        let specific_chapters: HashSet<(u16, u16)> = extracted_refs
            .iter()
            .filter(|r| r.start_verse.is_some())
            .map(|r| (r.book_number, r.chapter))
            .collect();
        let refs: Vec<_> = extracted_refs
            .into_iter()
            .filter(|r| {
                r.start_verse.is_some() || !specific_chapters.contains(&(r.book_number, r.chapter))
            })
            .collect();
        if !refs.is_empty() {
            let mut stmt = conn
                .prepare(
                    "SELECT translation_id, book_number, chapter_number, verse_number, ref_key, text
                     FROM verses
                     WHERE translation_id = ?1 AND book_number = ?2 AND chapter_number = ?3
                       AND (?4 IS NULL OR (verse_number >= ?4 AND verse_number <= ?5))
                     ORDER BY verse_number ASC
                     LIMIT ?6",
                )
                .map_err(|e| e.to_string())?;
            for r in refs {
                let test_str = match r.testament {
                    selahcue_core::bible_canon::Testament::OT => "OT",
                    selahcue_core::bible_canon::Testament::NT => "NT",
                };
                if (testament_scope == "OT" || testament_scope == "NT")
                    && testament_scope != test_str
                {
                    continue;
                }
                if let Some(req_book) = book_number {
                    if req_book != r.book_number {
                        continue;
                    }
                }
                let start_v = r.start_verse.map(i64::from);
                let end_v = r.end_verse.or(r.start_verse).map(i64::from);
                let rows = stmt
                    .query_map(
                        params![tid, r.book_number, r.chapter, start_v, end_v, capped_limit as i64],
                        |row| {
                            Ok(BibleSearchHit {
                                translation_id: row.get(0)?,
                                translation_code: tid.clone(),
                                book_number: row.get(1)?,
                                book_name: r.book_name.clone(),
                                testament_id: test_str.to_string(),
                                chapter_number: row.get(2)?,
                                verse_number: row.get(3)?,
                                ref_key: row.get(4)?,
                                text: row.get(5)?,
                                is_reference_match: true,
                            })
                        },
                    )
                    .map_err(|e| e.to_string())?;
                for row in rows {
                    if let Ok(hit) = row {
                        hits.push(hit);
                    }
                }
                if hits.len() >= capped_limit {
                    hits.truncate(capped_limit);
                    return Ok(hits);
                }
            }
        }

        // 2. Full-Text FTS5 Search with sanitized query tokens
        let tokens: Vec<String> = effective_query
            .split(|c: char| !c.is_alphanumeric())
            .map(|t| t.trim().to_lowercase())
            .filter(|t| t.len() >= 2)
            .collect();
        if tokens.is_empty() {
            return Ok(hits);
        }

        let fts_query = tokens
            .iter()
            .take(8)
            .map(|t| format!("\"{}\"*", t.replace('"', "")))
            .collect::<Vec<_>>()
            .join(if spoken_match && tokens.len() > 3 {
                " OR "
            } else {
                " AND "
            });

        let scope_param = if testament_scope == "OT" || testament_scope == "NT" {
            Some(testament_scope.to_string())
        } else {
            None
        };

        let mut fts_stmt = conn
            .prepare(
                "SELECT f.translation_id, f.book_number, b.name, f.testament_id, f.chapter_number, f.verse_number, v.ref_key, f.text
                 FROM verses_fts f
                 JOIN books b ON b.book_number = f.book_number
                 JOIN verses v ON v.translation_id = f.translation_id
                   AND v.book_number = f.book_number
                   AND v.chapter_number = f.chapter_number
                   AND v.verse_number = f.verse_number
                 WHERE f.verses_fts MATCH ?1
                   AND f.translation_id = ?2
                   AND (?3 IS NULL OR f.testament_id = ?3)
                   AND (?4 IS NULL OR f.book_number = ?4)
                 ORDER BY bm25(verses_fts)
                 LIMIT ?5",
            )
            .map_err(|e| e.to_string())?;

        let rows = fts_stmt
            .query_map(
                params![fts_query, tid, scope_param, book_number, capped_limit as i64],
                |row| {
                    Ok(BibleSearchHit {
                        translation_id: row.get(0)?,
                        translation_code: tid.clone(),
                        book_number: row.get(1)?,
                        book_name: row.get(2)?,
                        testament_id: row.get(3)?,
                        chapter_number: row.get(4)?,
                        verse_number: row.get(5)?,
                        ref_key: row.get(6)?,
                        text: row.get(7)?,
                        is_reference_match: false,
                    })
                },
            )
            .map_err(|e| e.to_string())?;

        for row in rows {
            if let Ok(hit) = row {
                let dup = hits.iter().any(|h| {
                    h.book_number == hit.book_number
                        && h.chapter_number == hit.chapter_number
                        && h.verse_number == hit.verse_number
                });
                if !dup {
                    hits.push(hit);
                    if hits.len() >= capped_limit {
                        break;
                    }
                }
            }
        }

        Ok(hits)
    }

    pub fn install_bundled(
        &self,
        code: &str,
        is_default: bool,
    ) -> Result<InstalledTranslation, String> {
        let upper = code.trim().to_uppercase();
        let meta = BUNDLED_BIBLE_CATALOG
            .iter()
            .find(|c| c.code == upper)
            .ok_or_else(|| format!("Unknown bundled Bible translation: {upper}"))?;
        let json_path = self.bibles_dir.join(meta.file_name);
        let raw = std::fs::read_to_string(&json_path)
            .map_err(|e| format!("Failed reading {}: {e}", json_path.display()))?;
        let books_json: Vec<Vec<Vec<String>>> =
            serde_json::from_str(&raw).map_err(|e| format!("Invalid bundled JSON format: {e}"))?;

        let mut tuples = Vec::with_capacity(31200);
        for (b_idx, chapters) in books_json.into_iter().enumerate() {
            let book_number = (b_idx + 1) as u16;
            for (c_idx, verses) in chapters.into_iter().enumerate() {
                let chapter_number = (c_idx + 1) as u16;
                for (v_idx, text) in verses.into_iter().enumerate() {
                    let clean = text.trim();
                    if !clean.is_empty() {
                        tuples.push(VerseTupleInput {
                            book_number,
                            chapter_number,
                            verse_number: (v_idx + 1) as u16,
                            text: clean.to_string(),
                        });
                    }
                }
            }
        }

        self.insert_translation(
            meta.code,
            meta.name,
            meta.language,
            meta.license_type,
            meta.license_note,
            is_default,
            &tuples,
        )
    }

    pub fn insert_translation(
        &self,
        code: &str,
        name: &str,
        language: &str,
        license_type: &str,
        license_note: &str,
        is_default: bool,
        tuples: &[VerseTupleInput],
    ) -> Result<InstalledTranslation, String> {
        let translation_id = code.trim().to_uppercase();
        if translation_id.is_empty() {
            return Err("Translation code cannot be empty".into());
        }
        let now = now_ms();
        let mut conn = self.conn.lock().map_err(|_| "DB lock poisoned")?;

        let existing_default: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM translations WHERE is_default = 1 AND id != ?1",
                params![translation_id],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?;
        let should_default = is_default || existing_default == 0;

        let tx = conn.transaction().map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM verses_fts WHERE translation_id = ?1", params![translation_id])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM verses WHERE translation_id = ?1", params![translation_id])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM chapters WHERE translation_id = ?1", params![translation_id])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM translations WHERE id = ?1", params![translation_id])
            .map_err(|e| e.to_string())?;

        if should_default {
            tx.execute("UPDATE translations SET is_default = 0", [])
                .map_err(|e| e.to_string())?;
        }

        tx.execute(
            "INSERT INTO translations(id, code, name, language, license_type, license_note, is_default, installed_at, verse_count)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                translation_id,
                translation_id,
                name.trim(),
                language,
                license_type,
                license_note,
                if should_default { 1 } else { 0 },
                now,
                tuples.len() as i64
            ],
        )
        .map_err(|e| e.to_string())?;

        let mut chapter_counts: HashMap<(u16, u16), i64> = HashMap::new();
        {
            let mut v_stmt = tx
                .prepare(
                    "INSERT INTO verses(translation_id, book_number, chapter_number, verse_number, ref_key, text)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                )
                .map_err(|e| e.to_string())?;
            let mut fts_stmt = tx
                .prepare(
                    "INSERT INTO verses_fts(translation_id, book_number, testament_id, chapter_number, verse_number, text)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                )
                .map_err(|e| e.to_string())?;

            for row in tuples {
                let Some(book) = get_book_by_number(row.book_number) else {
                    continue;
                };
                let test_str = match book.testament {
                    selahcue_core::bible_canon::Testament::OT => "OT",
                    selahcue_core::bible_canon::Testament::NT => "NT",
                };
                let ref_key = format!("{} {}:{}", book.name, row.chapter_number, row.verse_number);
                *chapter_counts
                    .entry((row.book_number, row.chapter_number))
                    .or_insert(0) += 1;

                v_stmt
                    .execute(params![
                        translation_id,
                        row.book_number,
                        row.chapter_number,
                        row.verse_number,
                        ref_key,
                        row.text
                    ])
                    .map_err(|e| e.to_string())?;
                fts_stmt
                    .execute(params![
                        translation_id,
                        row.book_number,
                        test_str,
                        row.chapter_number,
                        row.verse_number,
                        row.text
                    ])
                    .map_err(|e| e.to_string())?;
            }
        }
        {
            let mut c_stmt = tx
                .prepare(
                    "INSERT INTO chapters(translation_id, book_number, chapter_number, verse_count)
                     VALUES (?1, ?2, ?3, ?4)",
                )
                .map_err(|e| e.to_string())?;
            for ((b_num, c_num), v_count) in chapter_counts {
                c_stmt
                    .execute(params![translation_id, b_num, c_num, v_count])
                    .map_err(|e| e.to_string())?;
            }
        }
        tx.commit().map_err(|e| e.to_string())?;

        Ok(InstalledTranslation {
            id: translation_id.clone(),
            code: translation_id,
            name: name.trim().to_string(),
            language: language.to_string(),
            license_type: license_type.to_string(),
            license_note: license_note.to_string(),
            is_default: should_default,
            installed_at: now,
            verse_count: tuples.len() as i64,
        })
    }

    pub fn set_default(&self, code: &str) -> Result<Vec<InstalledTranslation>, String> {
        let tid = code.trim().to_uppercase();
        {
            let mut conn = self.conn.lock().map_err(|_| "DB lock poisoned")?;
            let tx = conn.transaction().map_err(|e| e.to_string())?;
            tx.execute("UPDATE translations SET is_default = 0", [])
                .map_err(|e| e.to_string())?;
            tx.execute("UPDATE translations SET is_default = 1 WHERE id = ?1", params![tid])
                .map_err(|e| e.to_string())?;
            tx.commit().map_err(|e| e.to_string())?;
        }
        self.list_translations()
    }

    pub fn remove_translation(&self, code: &str) -> Result<Vec<InstalledTranslation>, String> {
        let tid = code.trim().to_uppercase();
        {
            let mut conn = self.conn.lock().map_err(|_| "DB lock poisoned")?;
            let tx = conn.transaction().map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM verses_fts WHERE translation_id = ?1", params![tid])
                .map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM verses WHERE translation_id = ?1", params![tid])
                .map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM chapters WHERE translation_id = ?1", params![tid])
                .map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM translations WHERE id = ?1", params![tid])
                .map_err(|e| e.to_string())?;
            let default_count: i64 = tx
                .query_row("SELECT COUNT(*) FROM translations WHERE is_default = 1", [], |r| {
                    r.get(0)
                })
                .map_err(|e| e.to_string())?;
            if default_count == 0 {
                let first: Option<String> = tx
                    .query_row(
                        "SELECT id FROM translations ORDER BY installed_at ASC LIMIT 1",
                        [],
                        |r| r.get(0),
                    )
                    .optional()
                    .map_err(|e| e.to_string())?;
                if let Some(first_id) = first {
                    tx.execute(
                        "UPDATE translations SET is_default = 1 WHERE id = ?1",
                        params![first_id],
                    )
                    .map_err(|e| e.to_string())?;
                }
            }
            tx.commit().map_err(|e| e.to_string())?;
        }
        self.list_translations()
    }

    pub fn toggle_bookmark(
        &self,
        translation_id: &str,
        book_number: u16,
        chapter_number: u16,
        verse_number: u16,
        ref_key: &str,
        label: Option<&str>,
    ) -> Result<BibleAnnotations, String> {
        let tid = translation_id.trim().to_uppercase();
        let id = format!("{tid}:{book_number}:{chapter_number}:{verse_number}");
        {
            let conn = self.conn.lock().map_err(|_| "DB lock poisoned")?;
            let exists: Option<String> = conn
                .query_row("SELECT id FROM bookmarks WHERE id = ?1", params![id], |r| r.get(0))
                .optional()
                .map_err(|e| e.to_string())?;
            if exists.is_some() {
                conn.execute("DELETE FROM bookmarks WHERE id = ?1", params![id])
                    .map_err(|e| e.to_string())?;
            } else {
                conn.execute(
                    "INSERT INTO bookmarks(id, translation_id, book_number, chapter_number, verse_number, ref_key, label, created_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                    params![
                        id,
                        tid,
                        book_number,
                        chapter_number,
                        verse_number,
                        ref_key,
                        label.unwrap_or(ref_key),
                        now_ms()
                    ],
                )
                .map_err(|e| e.to_string())?;
            }
        }
        self.get_annotations()
    }

    pub fn set_highlight(
        &self,
        translation_id: &str,
        book_number: u16,
        chapter_number: u16,
        verse_number: u16,
        color: Option<&str>,
    ) -> Result<BibleAnnotations, String> {
        let tid = translation_id.trim().to_uppercase();
        {
            let conn = self.conn.lock().map_err(|_| "DB lock poisoned")?;
            match color {
                None | Some("") => {
                    conn.execute(
                        "DELETE FROM highlights WHERE translation_id = ?1 AND book_number = ?2 AND chapter_number = ?3 AND verse_number = ?4",
                        params![tid, book_number, chapter_number, verse_number],
                    )
                    .map_err(|e| e.to_string())?;
                }
                Some(c) => {
                    conn.execute(
                        "INSERT INTO highlights(translation_id, book_number, chapter_number, verse_number, color, updated_at)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                         ON CONFLICT(translation_id, book_number, chapter_number, verse_number)
                         DO UPDATE SET color = excluded.color, updated_at = excluded.updated_at",
                        params![tid, book_number, chapter_number, verse_number, c, now_ms()],
                    )
                    .map_err(|e| e.to_string())?;
                }
            }
        }
        self.get_annotations()
    }
}

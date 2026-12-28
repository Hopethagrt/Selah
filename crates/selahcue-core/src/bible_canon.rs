use once_cell::sync::Lazy;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "UPPERCASE")]
pub enum Testament {
    OT,
    NT,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BibleBookMeta {
    pub book_number: u16,
    pub code: &'static str,
    pub name: &'static str,
    pub testament: Testament,
    pub chapters_count: u16,
    pub aliases: &'static [&'static str],
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ParsedScriptureRef {
    pub book_number: u16,
    pub book_code: String,
    pub book_name: String,
    pub testament: Testament,
    pub chapter: u16,
    pub start_verse: Option<u16>,
    pub end_verse: Option<u16>,
}

macro_rules! book {
    ($num:expr, $code:expr, $name:expr, $test:expr, $ch:expr, [$($al:expr),*]) => {
        BibleBookMeta {
            book_number: $num,
            code: $code,
            name: $name,
            testament: $test,
            chapters_count: $ch,
            aliases: &[$($al),*],
        }
    };
}

pub const BIBLE_BOOKS: &[BibleBookMeta] = &[
    // Old Testament (39)
    book!(1, "GEN", "Genesis", Testament::OT, 50, ["gen", "ge", "gn"]),
    book!(2, "EXO", "Exodus", Testament::OT, 40, ["exod", "ex", "exo"]),
    book!(3, "LEV", "Leviticus", Testament::OT, 27, ["lev", "le", "lv"]),
    book!(4, "NUM", "Numbers", Testament::OT, 36, ["num", "nu", "nm", "nb"]),
    book!(5, "DEU", "Deuteronomy", Testament::OT, 34, ["deut", "deu", "dt", "de"]),
    book!(6, "JOS", "Joshua", Testament::OT, 24, ["josh", "jos", "jsh"]),
    book!(7, "JDG", "Judges", Testament::OT, 21, ["judg", "jdg", "jg", "jdgs"]),
    book!(8, "RUT", "Ruth", Testament::OT, 4, ["ruth", "rut", "ru", "rth"]),
    book!(9, "1SA", "1 Samuel", Testament::OT, 31, ["1sam", "1sa", "1sm", "i samuel", "i sam", "1 sam", "1 samuel"]),
    book!(10, "2SA", "2 Samuel", Testament::OT, 24, ["2sam", "2sa", "2sm", "ii samuel", "ii sam", "2 sam", "2 samuel"]),
    book!(11, "1KI", "1 Kings", Testament::OT, 22, ["1kgs", "1ki", "1k", "i kings", "i kgs", "1 kings", "1 kgs"]),
    book!(12, "2KI", "2 Kings", Testament::OT, 25, ["2kgs", "2ki", "2k", "ii kings", "ii kgs", "2 kings", "2 kgs"]),
    book!(13, "1CH", "1 Chronicles", Testament::OT, 29, ["1chr", "1ch", "i chronicles", "i chr", "1 chron", "1 chr"]),
    book!(14, "2CH", "2 Chronicles", Testament::OT, 36, ["2chr", "2ch", "ii chronicles", "ii chr", "2 chron", "2 chr"]),
    book!(15, "EZR", "Ezra", Testament::OT, 10, ["ezra", "ezr"]),
    book!(16, "NEH", "Nehemiah", Testament::OT, 13, ["neh", "ne"]),
    book!(17, "EST", "Esther", Testament::OT, 10, ["esth", "est", "es"]),
    book!(18, "JOB", "Job", Testament::OT, 42, ["job", "jb"]),
    book!(19, "PSA", "Psalms", Testament::OT, 150, ["psalm", "psalms", "psa", "ps", "pss"]),
    book!(20, "PRO", "Proverbs", Testament::OT, 31, ["prov", "pro", "prv", "pr"]),
    book!(21, "ECC", "Ecclesiastes", Testament::OT, 12, ["eccl", "ecc", "ec", "qoh"]),
    book!(22, "SNG", "Song of Solomon", Testament::OT, 8, ["song", "sos", "sng", "song of songs", "canticles", "canticle of canticles"]),
    book!(23, "ISA", "Isaiah", Testament::OT, 66, ["isa", "is"]),
    book!(24, "JER", "Jeremiah", Testament::OT, 52, ["jer", "je", "jr"]),
    book!(25, "LAM", "Lamentations", Testament::OT, 5, ["lam", "la"]),
    book!(26, "EZK", "Ezekiel", Testament::OT, 48, ["ezek", "ezk", "eze"]),
    book!(27, "DAN", "Daniel", Testament::OT, 12, ["dan", "da", "dn"]),
    book!(28, "HOS", "Hosea", Testament::OT, 14, ["hos", "ho"]),
    book!(29, "JOL", "Joel", Testament::OT, 3, ["joel", "jol", "jl"]),
    book!(30, "AMO", "Amos", Testament::OT, 9, ["amos", "amo", "am"]),
    book!(31, "OBA", "Obadiah", Testament::OT, 1, ["obad", "oba", "ob"]),
    book!(32, "JON", "Jonah", Testament::OT, 4, ["jonah", "jon", "jnh"]),
    book!(33, "MIC", "Micah", Testament::OT, 7, ["mic", "mc"]),
    book!(34, "NAM", "Nahum", Testament::OT, 3, ["nah", "nam", "na"]),
    book!(35, "HAB", "Habakkuk", Testament::OT, 3, ["hab", "hb"]),
    book!(36, "ZEP", "Zephaniah", Testament::OT, 3, ["zeph", "zep", "zp"]),
    book!(37, "HAG", "Haggai", Testament::OT, 2, ["hag", "hg"]),
    book!(38, "ZEC", "Zechariah", Testament::OT, 14, ["zech", "zec", "zc"]),
    book!(39, "MAL", "Malachi", Testament::OT, 4, ["mal", "ml"]),
    // New Testament (27)
    book!(40, "MAT", "Matthew", Testament::NT, 28, ["matt", "mat", "mt"]),
    book!(41, "MRK", "Mark", Testament::NT, 16, ["mark", "mrk", "mk", "mr"]),
    book!(42, "LUK", "Luke", Testament::NT, 24, ["luke", "luk", "lk"]),
    book!(43, "JHN", "John", Testament::NT, 21, ["john", "jhn", "jn", "joh"]),
    book!(44, "ACT", "Acts", Testament::NT, 28, ["acts", "act", "ac"]),
    book!(45, "ROM", "Romans", Testament::NT, 16, ["rom", "ro", "rm"]),
    book!(46, "1CO", "1 Corinthians", Testament::NT, 16, ["1cor", "1co", "i corinthians", "i cor", "1 cor", "1 corinthians"]),
    book!(47, "2CO", "2 Corinthians", Testament::NT, 13, ["2cor", "2co", "ii corinthians", "ii cor", "2 cor", "2 corinthians"]),
    book!(48, "GAL", "Galatians", Testament::NT, 6, ["gal", "ga"]),
    book!(49, "EPH", "Ephesians", Testament::NT, 6, ["eph", "ephes"]),
    book!(50, "PHP", "Philippians", Testament::NT, 4, ["phil", "php", "pp"]),
    book!(51, "COL", "Colossians", Testament::NT, 4, ["col", "co"]),
    book!(52, "1TH", "1 Thessalonians", Testament::NT, 5, ["1thess", "1th", "1thes", "i thessalonians", "1 thess", "1 thes"]),
    book!(53, "2TH", "2 Thessalonians", Testament::NT, 3, ["2thess", "2th", "2thes", "ii thessalonians", "2 thess", "2 thes"]),
    book!(54, "1TI", "1 Timothy", Testament::NT, 6, ["1tim", "1ti", "1tm", "i timothy", "1 tim", "1 timothy"]),
    book!(55, "2TI", "2 Timothy", Testament::NT, 4, ["2tim", "2ti", "2tm", "ii timothy", "2 tim", "2 timothy"]),
    book!(56, "TIT", "Titus", Testament::NT, 3, ["titus", "tit", "ti"]),
    book!(57, "PHM", "Philemon", Testament::NT, 1, ["philem", "phm", "pm"]),
    book!(58, "HEB", "Hebrews", Testament::NT, 13, ["heb", "he"]),
    book!(59, "JAS", "James", Testament::NT, 5, ["jas", "jm", "jam"]),
    book!(60, "1PE", "1 Peter", Testament::NT, 5, ["1pet", "1pe", "1pt", "i peter", "1 pet", "1 peter"]),
    book!(61, "2PE", "2 Peter", Testament::NT, 3, ["2pet", "2pe", "2pt", "ii peter", "2 pet", "2 peter"]),
    book!(62, "1JN", "1 John", Testament::NT, 5, ["1john", "1jn", "1jhn", "i john", "1 john", "1 jn"]),
    book!(63, "2JN", "2 John", Testament::NT, 1, ["2john", "2jn", "2jhn", "ii john", "2 john", "2 jn"]),
    book!(64, "3JN", "3 John", Testament::NT, 1, ["3john", "3jn", "3jhn", "iii john", "3 john", "3 jn"]),
    book!(65, "JUD", "Jude", Testament::NT, 1, ["jude", "jud", "jd"]),
    book!(66, "REV", "Revelation", Testament::NT, 22, ["rev", "re", "rv", "revelation of john", "apocalypse"]),
];

pub fn get_book_by_number(book_number: u16) -> Option<&'static BibleBookMeta> {
    if book_number == 0 {
        return None;
    }
    BIBLE_BOOKS.get((book_number - 1) as usize)
}

fn normalize_book_key(raw: &str) -> String {
    let mut s = raw.to_lowercase().replace('.', "");
    let re_ws = Regex::new(r"\s+").unwrap();
    s = re_ws.replace_all(s.trim(), " ").into_owned();
    if let Some(rest) = s.strip_prefix("iii ") {
        s = format!("3 {}", rest);
    } else if let Some(rest) = s.strip_prefix("ii ") {
        s = format!("2 {}", rest);
    } else if let Some(rest) = s.strip_prefix("i ") {
        s = format!("1 {}", rest);
    }
    s
}

static EXACT_BOOK_MAP: Lazy<HashMap<String, &'static BibleBookMeta>> = Lazy::new(|| {
    let mut map = HashMap::new();
    for book in BIBLE_BOOKS {
        let name_key = normalize_book_key(book.name);
        map.entry(name_key.replace(' ', "")).or_insert(book);
        map.entry(name_key).or_insert(book);
        map.entry(book.code.to_lowercase()).or_insert(book);
        for alias in book.aliases {
            let clean = normalize_book_key(alias);
            map.entry(clean.replace(' ', "")).or_insert(book);
            map.entry(clean).or_insert(book);
        }
    }
    map
});

static AMBIGUOUS_SHORT_KEYS: Lazy<HashSet<&'static str>> = Lazy::new(|| {
    [
        "am", "is", "in", "so", "he", "ro", "ac", "ex", "pr", "jd", "mt", "mr", "ru", "ne",
        "ho", "hg", "jl", "na", "ob", "jm", "pm", "ti", "re", "es", "da", "de", "dt", "ge",
        "gn", "le", "lv", "nu", "nm", "nb", "jr", "la", "dn", "zp", "zc", "ml", "lk", "jn",
        "rm", "ga", "pp", "co",
    ]
    .into_iter()
    .collect()
});

pub fn match_bible_book(raw: &str) -> Option<&'static BibleBookMeta> {
    let clean = normalize_book_key(raw);
    if clean.is_empty() {
        return None;
    }
    let compact = clean.replace(' ', "");
    if let Some(book) = EXACT_BOOK_MAP.get(&clean).or_else(|| EXACT_BOOK_MAP.get(&compact)) {
        return Some(book);
    }
    if clean.len() >= 3 {
        for book in BIBLE_BOOKS {
            if normalize_book_key(book.name).starts_with(&clean)
                || book
                    .aliases
                    .iter()
                    .any(|a| normalize_book_key(a).starts_with(&clean))
            {
                return Some(book);
            }
        }
    }
    None
}

static ORD_FIRST_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)\b(?:first|1st)\s+(samuel|kings|chronicles|corinthians|thessalonians|timothy|peter|john|sam|kgs|chr|cor|thess|tim|pet|jn)\b").unwrap()
});
static ORD_SECOND_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)\b(?:second|2nd)\s+(samuel|kings|chronicles|corinthians|thessalonians|timothy|peter|john|sam|kgs|chr|cor|thess|tim|pet|jn)\b").unwrap()
});
static ORD_THIRD_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)\b(?:third|3rd)\s+(john|jn)\b").unwrap()
});

fn normalize_spoken_ordinals(input: &str) -> String {
    let s1 = ORD_FIRST_RE.replace_all(input, "1 $1");
    let s2 = ORD_SECOND_RE.replace_all(&s1, "2 $1");
    ORD_THIRD_RE.replace_all(&s2, "3 $1").into_owned()
}

static DIRECT_REF_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)^((?:[1-3]|I{1,3})\s*[A-Za-z][A-Za-z\s.]*?|[A-Za-z][A-Za-z\s.]*?)\s+(?:chapter\s+)?(\d+)(?:(?:\s*[:.]\s*|\s+(?:verses?\s+)?|\s+)(\d+)(?:\s*(?:-|–|—|\bto\b|\bthrough\b)\s*(\d+))?)?$").unwrap()
});

static EXTRACT_REF_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)(?:^|[\s(,;])((?:[1-3]|I{1,3})\s*[A-Za-z]+|Song\s+of\s+(?:Solomon|Songs)|Canticle\s+of\s+Canticles|[A-Za-z]{2,})\s+(chapter\s+)?(\d{1,3})(?:\s*(?::|\bverses?\s+|\bvv?\.?\s*)(\d{1,3})(?:\s*(?:-|–|—|\bto\b|\bthrough\b)\s*(\d{1,3}))?)?(?=$|[\s).,;!?])").unwrap()
});

// A word directly before a numbered book ("read 1 peter 5:7") makes EXTRACT_REF_RE
// first match the word plus the number ("read 1") and skip the real book. Drop that
// leading word so the numbered book matches cleanly.
static NUMBERED_BOOK_PREFIX_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)\b[A-Za-z]{2,}\s+((?:[1-3]|I{1,3})\s*(?:samuel|kings|chronicles|corinthians|thessalonians|timothy|peter|john))\b").unwrap()
});

fn build_parsed_ref(
    book: &'static BibleBookMeta,
    raw_chapter: u16,
    start_verse: Option<u16>,
    end_verse: Option<u16>,
) -> ParsedScriptureRef {
    if book.chapters_count == 1 && start_verse.is_none() && raw_chapter > 1 {
        return ParsedScriptureRef {
            book_number: book.book_number,
            book_code: book.code.to_string(),
            book_name: book.name.to_string(),
            testament: book.testament,
            chapter: 1,
            start_verse: Some(raw_chapter),
            end_verse: Some(raw_chapter),
        };
    }
    let chapter = raw_chapter.clamp(1, book.chapters_count);
    let end = match (start_verse, end_verse) {
        (Some(s), Some(e)) => Some(e.max(s)),
        (Some(s), None) => Some(s),
        _ => None,
    };
    ParsedScriptureRef {
        book_number: book.book_number,
        book_code: book.code.to_string(),
        book_name: book.name.to_string(),
        testament: book.testament,
        chapter,
        start_verse,
        end_verse: end,
    }
}

pub fn parse_scripture_reference(input: &str) -> Option<ParsedScriptureRef> {
    let trimmed = normalize_spoken_ordinals(input.trim());
    if trimmed.is_empty() {
        return None;
    }
    if let Some(caps) = DIRECT_REF_RE.captures(&trimmed) {
        let book_part = caps.get(1)?.as_str();
        let book = match_bible_book(book_part)?;
        let raw_chapter = caps.get(2)?.as_str().parse::<u16>().ok()?;
        if raw_chapter == 0 {
            return None;
        }
        let start_v = caps
            .get(3)
            .and_then(|m| m.as_str().parse::<u16>().ok())
            .map(|v| v.max(1));
        let end_v = caps
            .get(4)
            .and_then(|m| m.as_str().parse::<u16>().ok())
            .map(|v| v.max(1));
        return Some(build_parsed_ref(book, raw_chapter, start_v, end_v));
    }
    if trimmed.len() >= 3 {
        if let Some(book) = match_bible_book(&trimmed) {
            return Some(build_parsed_ref(book, 1, None, None));
        }
    }
    None
}

pub fn extract_scripture_references(input: &str) -> Vec<ParsedScriptureRef> {
    let normalized_ord = normalize_spoken_ordinals(input.trim());
    if normalized_ord.is_empty() {
        return Vec::new();
    }
    let normalized = NUMBERED_BOOK_PREFIX_RE.replace_all(&normalized_ord, "$1").into_owned();
    let mut results = Vec::new();
    let mut seen = HashSet::new();

    for caps in EXTRACT_REF_RE.captures_iter(&normalized) {
        let raw_book = match caps.get(1) {
            Some(m) => m.as_str(),
            None => continue,
        };
        let has_chapter_word = caps.get(2).is_some();
        let raw_chapter = match caps.get(3).and_then(|m| m.as_str().parse::<u16>().ok()) {
            Some(c) if c > 0 => c,
            _ => continue,
        };
        let start_v = caps
            .get(4)
            .and_then(|m| m.as_str().parse::<u16>().ok())
            .map(|v| v.max(1));
        let end_v = caps
            .get(5)
            .and_then(|m| m.as_str().parse::<u16>().ok())
            .map(|v| v.max(1));

        // Skip an incomplete spoken cue such as "John chapter 3 verse" (no verse number yet).
        if start_v.is_none() {
            if let Some(m0) = caps.get(0) {
                let rest = normalized[m0.end()..].trim_start();
                if rest
                    .get(..5)
                    .map(|s| s.eq_ignore_ascii_case("verse"))
                    .unwrap_or(false)
                {
                    continue;
                }
            }
        }

        let key = normalize_book_key(raw_book);
        let compact = key.replace(' ', "");
        if start_v.is_none() && !has_chapter_word && AMBIGUOUS_SHORT_KEYS.contains(compact.as_str()) {
            continue;
        }
        let Some(book) = EXACT_BOOK_MAP.get(&key).or_else(|| EXACT_BOOK_MAP.get(&compact)) else {
            continue;
        };
        if !(book.chapters_count == 1 && start_v.is_none() && raw_chapter > 1)
            && raw_chapter > book.chapters_count
        {
            continue;
        }

        let parsed = build_parsed_ref(book, raw_chapter, start_v, end_v);
        let sig = format!(
            "{}:{}:{:?}:{:?}",
            parsed.book_number, parsed.chapter, parsed.start_verse, parsed.end_verse
        );
        if seen.insert(sig) {
            results.push(parsed);
        }
    }

    if results.is_empty() {
        if let Some(direct) = parse_scripture_reference(&normalized) {
            results.push(direct);
        }
    }
    results
}

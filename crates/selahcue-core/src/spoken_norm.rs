use once_cell::sync::Lazy;
use regex::Regex;
use std::collections::{HashMap, HashSet};

use crate::bible_canon::BIBLE_BOOKS;

static PHONETIC_FIXES: Lazy<Vec<(Regex, &'static str)>> = Lazy::new(|| {
    vec![
        (Regex::new(r"(?i)\b(?:salm|salms|som|soms|psalm)\b").unwrap(), "Psalms"),
        (Regex::new(r"(?i)\b(?:philipian|philipians)\b").unwrap(), "Philippians"),
        (Regex::new(r"(?i)\b(?:corinthian|corinthians)\b").unwrap(), "Corinthians"),
        (Regex::new(r"(?i)\b(?:thessalonian|thessalonians)\b").unwrap(), "Thessalonians"),
        (Regex::new(r"(?i)\b(?:colosian|colosians)\b").unwrap(), "Colossians"),
        (Regex::new(r"(?i)\b(?:ephesian|ephesians)\b").unwrap(), "Ephesians"),
        (Regex::new(r"(?i)\b(?:galatian|galatians)\b").unwrap(), "Galatians"),
        (Regex::new(r"(?i)\b(?:ecclesiastes|ecclesiaste)\b").unwrap(), "Ecclesiastes"),
        (Regex::new(r"(?i)\b(?:deuteronomy|deuteronomie)\b").unwrap(), "Deuteronomy"),
        (Regex::new(r"(?i)\b(?:habakuk|habakkuck)\b").unwrap(), "Habakkuk"),
        (Regex::new(r"(?i)\b(?:revelations)\b").unwrap(), "Revelation"),
        (Regex::new(r"(?i)\b(?:genisis|geneses)\b").unwrap(), "Genesis"),
        (Regex::new(r"(?i)\b(?:mathew|matthews)\b").unwrap(), "Matthew"),
        (Regex::new(r"(?i)\b(?:isaia|isiah)\b").unwrap(), "Isaiah"),
        (Regex::new(r"(?i)\b(?:jeremia|jeremya)\b").unwrap(), "Jeremiah"),
    ]
});

static BOOK_ORDINAL_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)\b(first|1st|second|2nd|third|3rd)\s+(samuel|kings|chronicles|corinthians|thessalonians|timothy|peter|john)\b").unwrap()
});

static HUNDRED_TENS_ONES_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)\bone\s+hundred(?:\s+and)?\s+(twenty|thirty|forty|fifty)(?:[\s-]+(one|two|three|four|five|six|seven|eight|nine))?\b").unwrap()
});
static HUNDRED_ONES_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)\bone\s+hundred(?:\s+and)?\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)\b").unwrap()
});
static HUNDRED_EXACT_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)\bone\s+hundred\b").unwrap()
});
static TENS_ONES_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-]+(one|two|three|four|five|six|seven|eight|nine)\b").unwrap()
});
static TENS_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b").unwrap()
});
static ONES_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)\b(eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|ten|nine|eight|seven|six|five|four|three|two|one|zero)\b").unwrap()
});

// Speech models often write number homophones right after "verse" ("verse for" = verse 4).
static VERSE_HOMOPHONE_RE: Lazy<Vec<(Regex, &'static str)>> = Lazy::new(|| {
    vec![
        (Regex::new(r"(?i)\b(verses?)\s+(?:for|fore)\b").unwrap(), "$1 4"),
        (Regex::new(r"(?i)\b(verses?)\s+too\b").unwrap(), "$1 2"),
        (Regex::new(r"(?i)\b(verses?)\s+won\b").unwrap(), "$1 1"),
        (Regex::new(r"(?i)\b(verses?)\s+ate\b").unwrap(), "$1 8"),
    ]
});

// When the verse marker is dropped at the end of a reference, speech models write the
// verse number as a homophone ("first corinthians thirteen for" = 1 Corinthians 13:4).
// Only convert at the end of the text or before punctuation, so a real word like "for"
// in "john 3:16 for god so loved" stays.
static TRAILING_NUMBER_HOMOPHONE_RE: Lazy<Vec<(Regex, &'static str)>> = Lazy::new(|| {
    vec![
        (Regex::new(r"(?i)\b(\d+)\s+(?:for|fore)\b(\s*(?:[.,!?]|$))").unwrap(), "${1} 4${2}"),
        (Regex::new(r"(?i)\b(\d+)\s+too\b(\s*(?:[.,!?]|$))").unwrap(), "${1} 2${2}"),
        (Regex::new(r"(?i)\b(\d+)\s+won\b(\s*(?:[.,!?]|$))").unwrap(), "${1} 1${2}"),
        (Regex::new(r"(?i)\b(\d+)\s+ate\b(\s*(?:[.,!?]|$))").unwrap(), "${1} 8${2}"),
    ]
});

// Vosk hears "through" as "three" (and "to" as "two") between verse numbers
// ("psalm 23 verse one three three" = Psalm 23:1-3). Runs before the words become digits.
static VERSE_RANGE_HOMOPHONE_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)\b(verses?)\s+((?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety))\s+(?:three|two)\s+((?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety))\b").unwrap()
});

// Vosk sometimes hears "verse" as "or", "first" or "for" after a chapter number
// ("chapter 5 or 7" = chapter 5, verse 7). Treat it as the verse marker.
static CHAPTER_OR_VERSE_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)\bchapter\s+(\d+)\s+(?:or|first|for|fore)\s+(\d+)\b").unwrap()
});

// Bible book names and unambiguous aliases, longest first, so "John 3 16" and
// "1 Corinthians 13 4" collapse to "John 3:16" and "1 Corinthians 13:4".
static BOOK_CHAPTER_VERSE_RE: Lazy<Regex> = Lazy::new(|| {
    let mut forms: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    for book in BIBLE_BOOKS.iter() {
        let name = book.name.to_lowercase();
        if seen.insert(name.clone()) {
            forms.push(name);
        }
        for alias in book.aliases.iter() {
            let clean = alias.trim().to_lowercase();
            if (clean.chars().count() >= 4 || clean.starts_with('1') || clean.starts_with('2') || clean.starts_with('3'))
                && seen.insert(clean.clone())
            {
                forms.push(clean);
            }
        }
    }
    forms.sort_by(|a, b| b.len().cmp(&a.len()));
    let alt = forms
        .iter()
        .map(|f| {
            f.split_whitespace()
                .map(regex::escape)
                .collect::<Vec<_>>()
                .join(r"\s+")
        })
        .collect::<Vec<_>>()
        .join("|");
    Regex::new(&format!(
        r"(?i)\b({})\s+(\d{{1,3}})(?:\s*[:,]\s*|\s*verses?\s+|\s+)(\d{{1,3}})(?:\s*(?:to|through|thru|-|–|—)\s*(\d{{1,3}}))?\b",
        alt
    ))
    .unwrap()
});

static CHAPTER_VERSE_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)\bchapter\s+(\d+)\s*(?:,|and)?\s*verses?\s+(\d+)(?:\s*(?:to|through|dash|-)\s*(\d+))?\b").unwrap()
});
static NUM_VERSE_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)(\d+)\s+verses?\s+(\d+)(?:\s*(?:to|through|dash|-)\s*(\d+))?\b").unwrap()
});
static CHAPTER_ONLY_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)\bchapter\s+(\d+)\b").unwrap());
static MULTI_WS_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"\s+").unwrap());

static SPOKEN_ONES: Lazy<HashMap<&'static str, u16>> = Lazy::new(|| {
    [
        ("zero", 0), ("one", 1), ("two", 2), ("three", 3), ("four", 4),
        ("five", 5), ("six", 6), ("seven", 7), ("eight", 8), ("nine", 9),
        ("ten", 10), ("eleven", 11), ("twelve", 12), ("thirteen", 13), ("fourteen", 14),
        ("fifteen", 15), ("sixteen", 16), ("seventeen", 17), ("eighteen", 18), ("nineteen", 19),
    ]
    .into_iter()
    .collect()
});

static SPOKEN_TENS: Lazy<HashMap<&'static str, u16>> = Lazy::new(|| {
    [
        ("twenty", 20), ("thirty", 30), ("forty", 40), ("fifty", 50),
        ("sixty", 60), ("seventy", 70), ("eighty", 80), ("ninety", 90),
    ]
    .into_iter()
    .collect()
});

fn ones_val(s: &str) -> u16 {
    *SPOKEN_ONES.get(s.to_lowercase().as_str()).unwrap_or(&0)
}

fn tens_val(s: &str) -> u16 {
    *SPOKEN_TENS.get(s.to_lowercase().as_str()).unwrap_or(&0)
}

pub fn normalize_spoken_cue(raw: &str) -> String {
    let mut text = raw.trim().to_string();
    if text.is_empty() {
        return text;
    }

    for (re, rep) in PHONETIC_FIXES.iter() {
        text = re.replace_all(&text, *rep).into_owned();
    }

    text = BOOK_ORDINAL_RE
        .replace_all(&text, |caps: &regex::Captures| {
            let lowered = caps[1].to_lowercase();
            let ord = match lowered.as_str() {
                "first" | "1st" => "1",
                "second" | "2nd" => "2",
                "third" | "3rd" => "3",
                other => other,
            };
            format!("{} {}", ord, &caps[2])
        })
        .into_owned();

    for (re, rep) in VERSE_HOMOPHONE_RE.iter() {
        text = re.replace_all(&text, *rep).into_owned();
    }
    text = VERSE_RANGE_HOMOPHONE_RE
        .replace_all(&text, "$1 $2 through $3")
        .into_owned();

    text = HUNDRED_TENS_ONES_RE
        .replace_all(&text, |caps: &regex::Captures| {
            let ten = tens_val(&caps[1]);
            let one = caps.get(2).map(|m| ones_val(m.as_str())).unwrap_or(0);
            (100 + ten + one).to_string()
        })
        .into_owned();
    text = HUNDRED_ONES_RE
        .replace_all(&text, |caps: &regex::Captures| {
            (100 + ones_val(&caps[1])).to_string()
        })
        .into_owned();
    text = HUNDRED_EXACT_RE.replace_all(&text, "100").into_owned();

    text = TENS_ONES_RE
        .replace_all(&text, |caps: &regex::Captures| {
            (tens_val(&caps[1]) + ones_val(&caps[2])).to_string()
        })
        .into_owned();
    text = TENS_RE
        .replace_all(&text, |caps: &regex::Captures| {
            tens_val(&caps[1]).to_string()
        })
        .into_owned();
    text = ONES_RE
        .replace_all(&text, |caps: &regex::Captures| {
            ones_val(&caps[1]).to_string()
        })
        .into_owned();

    for (re, rep) in TRAILING_NUMBER_HOMOPHONE_RE.iter() {
        text = re.replace_all(&text, *rep).into_owned();
    }

    text = CHAPTER_OR_VERSE_RE
        .replace_all(&text, "chapter $1 verse $2")
        .into_owned();

    text = CHAPTER_VERSE_RE
        .replace_all(&text, |caps: &regex::Captures| match caps.get(3) {
            Some(v2) => format!("{}:{}-{}", &caps[1], &caps[2], v2.as_str()),
            None => format!("{}:{}", &caps[1], &caps[2]),
        })
        .into_owned();
    text = NUM_VERSE_RE
        .replace_all(&text, |caps: &regex::Captures| match caps.get(3) {
            Some(v2) => format!("{}:{}-{}", &caps[1], &caps[2], v2.as_str()),
            None => format!("{}:{}", &caps[1], &caps[2]),
        })
        .into_owned();
    text = CHAPTER_ONLY_RE.replace_all(&text, "$1").into_owned();
    text = BOOK_CHAPTER_VERSE_RE
        .replace_all(&text, |caps: &regex::Captures| match caps.get(4) {
            Some(v2) => format!("{} {}:{}-{}", &caps[1], &caps[2], &caps[3], v2.as_str()),
            None => format!("{} {}:{}", &caps[1], &caps[2], &caps[3]),
        })
        .into_owned();
    MULTI_WS_RE.replace_all(text.trim(), " ").into_owned()
}

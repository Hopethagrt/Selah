#![forbid(unsafe_code)]

pub mod bible_canon;
pub mod fast_cue;
pub mod spoken_norm;

pub use bible_canon::{
    extract_scripture_references, get_book_by_number, match_bible_book, parse_scripture_reference,
    BibleBookMeta, ParsedScriptureRef, BIBLE_BOOKS,
};
pub use fast_cue::{CueMatch, CueRecordInput, FastCueEngine};
pub use spoken_norm::normalize_spoken_cue;

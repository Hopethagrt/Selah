use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

static STOP_WORDS: Lazy<HashSet<&'static str>> = Lazy::new(|| {
    [
        "the", "and", "for", "that", "with", "this", "from", "are", "but", "not", "have", "has",
        "had", "you", "your", "our", "will", "was", "were", "been", "let", "turn", "open", "read",
        "book", "into", "unto", "all", "who", "can",
    ]
    .into_iter()
    .collect()
});

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CueRecordInput {
    pub id: String,
    pub source: String,
    pub segment_type: String,
    pub title: String,
    pub subtitle: String,
    pub reason: String,
    pub segment_id: Option<String>,
    pub slide_index: usize,
    pub base_boost: f64,
    pub searchable_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CueMatch {
    pub id: String,
    pub source: String,
    pub segment_type: String,
    pub title: String,
    pub subtitle: String,
    pub reason: String,
    pub segment_id: Option<String>,
    pub slide_index: usize,
    pub confidence: f64,
}

struct StoredEntry {
    input: CueRecordInput,
    haystack: String,
}

#[derive(Default)]
pub struct FastCueEngine {
    entries: Vec<StoredEntry>,
    inverted: HashMap<String, Vec<usize>>,
}

fn tokenize(text: &str) -> Vec<String> {
    text.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|tok| tok.chars().count() >= 3 && !STOP_WORDS.contains(tok))
        .map(String::from)
        .collect()
}

impl FastCueEngine {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn clear(&mut self) {
        self.entries.clear();
        self.inverted.clear();
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    pub fn add_entry(&mut self, input: CueRecordInput) {
        let haystack = input.searchable_text.to_lowercase();
        let unique_tokens: HashSet<String> = tokenize(&haystack).into_iter().collect();
        let idx = self.entries.len();
        self.entries.push(StoredEntry { input, haystack });
        for tok in unique_tokens {
            self.inverted.entry(tok).or_default().push(idx);
        }
    }

    pub fn search(&self, query: &str, limit: usize) -> Vec<CueMatch> {
        let lower = query.trim().to_lowercase();
        if lower.len() < 2 {
            return Vec::new();
        }
        let tokens = tokenize(&lower);
        if tokens.is_empty() {
            return Vec::new();
        }

        let mut hit_counts: HashMap<usize, usize> = HashMap::new();
        for tok in &tokens {
            if let Some(postings) = self.inverted.get(tok) {
                for &entry_idx in postings {
                    *hit_counts.entry(entry_idx).or_insert(0) += 1;
                }
            }
        }
        if hit_counts.is_empty() {
            return Vec::new();
        }

        let min_overlap = tokens.len().min(2);
        let mut matches = Vec::new();
        for (entry_idx, overlap) in hit_counts {
            let entry = &self.entries[entry_idx];
            let phrase_hit = lower.len() >= 5 && entry.haystack.contains(&lower);
            if !phrase_hit && overlap < min_overlap {
                continue;
            }
            let ratio = overlap as f64 / tokens.len() as f64;
            let raw_conf = if phrase_hit {
                (0.85 + entry.input.base_boost).min(0.92)
            } else {
                ((0.50 + ratio * 0.28 + entry.input.base_boost).min(0.84) * 100.0).round() / 100.0
            };
            matches.push(CueMatch {
                id: entry.input.id.clone(),
                source: entry.input.source.clone(),
                segment_type: entry.input.segment_type.clone(),
                title: entry.input.title.clone(),
                subtitle: entry.input.subtitle.clone(),
                reason: entry.input.reason.clone(),
                segment_id: entry.input.segment_id.clone(),
                slide_index: entry.input.slide_index,
                confidence: raw_conf,
            });
        }

        matches.sort_by(|a, b| {
            b.confidence
                .partial_cmp(&a.confidence)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        matches.truncate(limit);
        matches
    }
}

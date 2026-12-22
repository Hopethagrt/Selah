use selahcue_core::{
    extract_scripture_references, normalize_spoken_cue as core_normalize_spoken_cue,
    parse_scripture_reference, CueRecordInput, FastCueEngine,
};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn normalize_spoken_cue(raw: &str) -> String {
    core_normalize_spoken_cue(raw)
}

#[wasm_bindgen]
pub fn parse_scripture_ref(input: &str) -> JsValue {
    match parse_scripture_reference(input) {
        Some(parsed) => serde_wasm_bindgen::to_value(&parsed).unwrap_or(JsValue::NULL),
        None => JsValue::NULL,
    }
}

#[wasm_bindgen]
pub fn extract_scripture_refs(input: &str) -> JsValue {
    let refs = extract_scripture_references(input);
    serde_wasm_bindgen::to_value(&refs).unwrap_or(JsValue::NULL)
}

#[wasm_bindgen]
pub struct WasmCueIndex {
    inner: FastCueEngine,
}

#[wasm_bindgen]
impl WasmCueIndex {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self {
            inner: FastCueEngine::new(),
        }
    }

    pub fn clear(&mut self) {
        self.inner.clear();
    }

    pub fn len(&self) -> usize {
        self.inner.len()
    }

    pub fn add_entries_json(&mut self, entries_json: &str) -> Result<usize, JsValue> {
        let records: Vec<CueRecordInput> = serde_json::from_str(entries_json)
            .map_err(|err| JsValue::from_str(&format!("Invalid cue records JSON: {err}")))?;
        let count = records.len();
        for rec in records {
            self.inner.add_entry(rec);
        }
        Ok(count)
    }

    pub fn search(&self, query: &str, limit: usize) -> JsValue {
        let matches = self.inner.search(query, limit);
        serde_wasm_bindgen::to_value(&matches).unwrap_or(JsValue::NULL)
    }
}

impl Default for WasmCueIndex {
    fn default() -> Self {
        Self::new()
    }
}

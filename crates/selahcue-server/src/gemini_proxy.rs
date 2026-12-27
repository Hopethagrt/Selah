use axum::{http::StatusCode, Json};
use serde::Deserialize;
use serde_json::{json, Value};

fn gemini_api_key() -> String {
    std::env::var("GEMINI_API_KEY")
        .or_else(|_| std::env::var("API_KEY"))
        .unwrap_or_default()
        .trim()
        .to_string()
}

fn http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
}

async fn gemini_generate_json(prompt: &str, response_schema: Option<Value>) -> Result<Value, (StatusCode, Json<Value>)> {
    let key = gemini_api_key();
    if key.is_empty() {
        return Err((
            StatusCode::FORBIDDEN,
            Json(json!({
                "error": "Gemini API key is missing or invalid. Please configure GEMINI_API_KEY."
            })),
        ));
    }

    let client = http_client();
    let mut gen_config = json!({
        "responseMimeType": "application/json",
    });
    if let Some(schema) = response_schema {
        gen_config
            .as_object_mut()
            .unwrap()
            .insert("responseSchema".into(), schema);
    }

    let body = json!({
        "contents": [{ "role": "user", "parts": [{ "text": prompt }] }],
        "generationConfig": gen_config,
    });

    for model in ["gemini-3.5-flash-lite", "gemini-4-hydrogen"] {
        let url = format!(
            "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={key}"
        );
        let Ok(resp) = client
            .post(&url)
            .header("User-Agent", "aistudio-build")
            .json(&body)
            .send()
            .await
        else {
            continue;
        };
        if resp.status().is_success() {
            let Ok(payload) = resp.json::<Value>().await else { continue };
            let text = payload
                .pointer("/candidates/0/content/parts/0/text")
                .and_then(|v| v.as_str())
                .unwrap_or("{}");
            let cleaned = strip_json_fence(text);
            if let Ok(parsed) = serde_json::from_str::<Value>(cleaned) {
                return Ok(parsed);
            }
            return Err((
                StatusCode::BAD_GATEWAY,
                Json(json!({ "error": "AI returned an invalid JSON response. Please try again." })),
            ));
        }
    }

    Err((
        StatusCode::BAD_GATEWAY,
        Json(json!({ "error": "Gemini API request failed. Please retry shortly." })),
    ))
}

pub async fn health() -> Json<Value> {
    Json(json!({
        "ok": true,
        "engine": "rust-axum",
        "hasKey": !gemini_api_key().is_empty(),
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CueRequest {
    transcript_text: Option<String>,
    service_segments: Option<Value>,
    library_items: Option<Value>,
    active_segment_id: Option<String>,
}

pub async fn ai_cue(Json(body): Json<CueRequest>) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let text = body.transcript_text.unwrap_or_default();
    if text.trim().is_empty() {
        return Ok(Json(json!({ "suggestions": [] })));
    }
    let prompt = format!(
        "You are SelahCue AI Auto-Cue for a live church projection booth.
Active segment id: {}
Spoken phrase or manual cue: \"{}\"
Available service segments and library JSON:
{}

Return ONLY valid JSON: {{\"suggestions\": [{{\"source\":\"segment|library|ai_scripture|ai_lyric\",\"type\":\"scripture|lyrics|slide|sermon|announcement\",\"segmentId\":\"\",\"slideIndex\":0,\"title\":\"\",\"subtitle\":\"\",\"reason\":\"\",\"confidence\":0.9,\"slide\":{{\"id\":\"s1\",\"label\":\"\",\"heading\":\"\",\"body\":\"\",\"footer\":\"\"}}}}]}}",
        body.active_segment_id.unwrap_or_default(),
        text,
        json!({
            "segments": body.service_segments.unwrap_or(json!([])),
            "library": body.library_items.unwrap_or(json!([])),
        })
    );
    let parsed = gemini_generate_json(&prompt, None).await?;
    Ok(Json(parsed))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsSearchRequest {
    query: Option<String>,
}

pub async fn lyrics_search(Json(body): Json<LyricsSearchRequest>) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let q = body.query.unwrap_or_default();
    let trimmed = q.trim();
    if trimmed.is_empty() {
        return Ok(Json(json!({
            "lrclibMatches": [],
            "webMatches": [],
            "webSources": [],
            "lrclibError": Value::Null,
            "webError": Value::Null,
        })));
    }

    let client = http_client();
    let url = format!("https://lrclib.net/api/search?q={}", url_encode(trimmed));
    let mut lrclib_matches = Vec::new();
    let mut lrclib_error: Value = Value::Null;

    match client
        .get(&url)
        .header("Accept", "application/json")
        .header("User-Agent", "SelahCue/1.0")
        .send()
        .await
    {
        Ok(resp) if resp.status().is_success() => {
            if let Ok(items) = resp.json::<Vec<Value>>().await {
                for (idx, item) in items.into_iter().enumerate() {
                    if item.get("instrumental").and_then(|v| v.as_bool()) == Some(true) {
                        continue;
                    }
                    let title = item
                        .get("trackName")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim()
                        .to_string();
                    let artist = item
                        .get("artistName")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim()
                        .to_string();
                    let album = item
                        .get("albumName")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim()
                        .to_string();
                    let plain = item
                        .get("plainLyrics")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim()
                        .to_string();
                    let synced = item
                        .get("syncedLyrics")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim()
                        .to_string();
                    let lyrics = if !plain.is_empty() { plain } else { synced };
                    if title.is_empty() || lyrics.is_empty() {
                        continue;
                    }
                    let id_num = item
                        .get("id")
                        .and_then(|v| v.as_i64())
                        .unwrap_or((idx + 1) as i64);
                    lrclib_matches.push(json!({
                        "id": format!("lrclib-{id_num}"),
                        "title": title,
                        "artist": artist,
                        "album": album,
                        "lyrics": lyrics,
                        "source": "lrclib",
                        "sourceUrl": format!("https://lrclib.net/api/get/{id_num}"),
                    }));
                    if lrclib_matches.len() >= 6 {
                        break;
                    }
                }
            }
        }
        Ok(resp) => {
            lrclib_error = json!(format!("Lyrics database returned HTTP {}.", resp.status().as_u16()));
        }
        Err(_) => {
            lrclib_error = json!("Unable to reach the free lyrics database right now.");
        }
    }

    Ok(Json(json!({
        "lrclibMatches": lrclib_matches,
        "webMatches": [],
        "webSources": [],
        "lrclibError": lrclib_error,
        "webError": Value::Null,
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscribeRequest {
    audio_base64: Option<String>,
    mime_type: Option<String>,
}

pub async fn transcribe_audio(
    Json(body): Json<TranscribeRequest>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let audio = body.audio_base64.unwrap_or_default();
    if audio.trim().is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Missing audioBase64 payload." })),
        ));
    }
    let mime = body.mime_type.unwrap_or_else(|| "audio/mp3".to_string());
    let key = gemini_api_key();
    if key.is_empty() {
        return Err((
            StatusCode::FORBIDDEN,
            Json(json!({
                "error": "Gemini API key is missing or invalid. Please check your GEMINI_API_KEY in Settings > Secrets."
            })),
        ));
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(180))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());

    let mut transcript = String::new();
    for model in ["gemini-3.5-transcribe", "gemini-3.5-flash-lite"] {
        let url = format!(
            "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={key}"
        );
        let req_body = json!({
            "contents": [{
                "role": "user",
                "parts": [
                    { "inlineData": { "mimeType": mime, "data": audio } },
                    { "text": "Transcribe this church service or sermon audio accurately with punctuation." }
                ]
            }]
        });
        let Ok(resp) = client
            .post(&url)
            .header("User-Agent", "aistudio-build")
            .json(&req_body)
            .send()
            .await
        else {
            continue;
        };
        if !resp.status().is_success() {
            continue;
        }
        let Ok(payload) = resp.json::<Value>().await else {
            continue;
        };
        let text = payload
            .pointer("/candidates/0/content/parts/0/text")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if !text.is_empty() {
            transcript = text;
            break;
        }
    }

    if transcript.is_empty() {
        return Ok(Json(json!({ "transcript": "", "extractedSlides": [] })));
    }

    let prompt = format!(
        "Extract key projection slides (Scripture verses referenced, worship song moments, or key sermon takeaways) from this transcript:\n\n{transcript}\n\nReturn JSON: {{\"extractedSlides\":[{{\"id\":\"s1\",\"label\":\"...\",\"heading\":\"...\",\"body\":\"...\",\"footer\":\"...\"}}]}}"
    );
    let extracted = match gemini_generate_json(&prompt, None).await {
        Ok(parsed) => parsed
            .get("extractedSlides")
            .cloned()
            .unwrap_or_else(|| json!([])),
        Err(_) => json!([]),
    };

    Ok(Json(json!({
        "transcript": transcript,
        "extractedSlides": extracted,
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PacingRequest {
    service_title: Option<String>,
    remaining_segments: Option<Value>,
    segments: Option<Value>,
    variance_sec: Option<i64>,
    actual_variance_sec: Option<i64>,
    target_end_time: Option<String>,
}

pub async fn ai_pacing(Json(body): Json<PacingRequest>) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let variance = body.variance_sec.or(body.actual_variance_sec).unwrap_or(0);
    let segs = body
        .remaining_segments
        .or(body.segments)
        .unwrap_or_else(|| json!([]));
    let prompt = format!(
        "Analyze church service pacing for \"{}\" (target end {}, variance {}s). Remaining Segments: {}. Return JSON with summary, statusLabel, and adjustments array (each item: segmentId, segmentTitle, currentDurationSec, recommendedDurationSec >= 60, rationale).",
        body.service_title.unwrap_or_else(|| "Service".into()),
        body.target_end_time.unwrap_or_else(|| "11:15 AM".into()),
        variance,
        segs
    );
    let parsed = gemini_generate_json(&prompt, None).await?;
    Ok(Json(parsed))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerateSlidesRequest {
    prompt: Option<String>,
    mode: Option<String>,
    topic: Option<String>,
    segment_type: Option<String>,
    notes: Option<String>,
}

pub async fn ai_generate_slides(
    Json(body): Json<GenerateSlidesRequest>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let req_prompt = body
        .prompt
        .or(body.topic)
        .unwrap_or_default();
    if req_prompt.trim().is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Prompt is required." })),
        ));
    }
    let req_mode = body
        .mode
        .or(body.segment_type)
        .unwrap_or_else(|| "slide".into());
    let prompt = format!(
        "Create projection slides for a church service segment. Mode: \"{}\". Request: \"{}\". Notes: \"{}\". Return JSON: {{\"title\":\"...\",\"subtitle\":\"...\",\"type\":\"scripture|lyrics|slide|sermon|announcement\",\"slides\":[{{\"id\":\"s1\",\"label\":\"Slide 1\",\"heading\":\"...\",\"body\":\"...\",\"footer\":\"...\"}}]}}",
        req_mode,
        req_prompt,
        body.notes.unwrap_or_default()
    );
    let parsed = gemini_generate_json(&prompt, None).await?;
    Ok(Json(parsed))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatRequest {
    message: Option<String>,
    service_context: Option<String>,
}

pub async fn ai_chat(Json(body): Json<ChatRequest>) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let msg = body.message.unwrap_or_default();
    if msg.trim().is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Message is required." })),
        ));
    }
    let key = gemini_api_key();
    if key.is_empty() {
        return Err((
            StatusCode::FORBIDDEN,
            Json(json!({ "error": "Gemini API key is missing or invalid." })),
        ));
    }

    let prompt = format!(
        "You are SelahCue Copilot, an experienced church media director.\nContext:\n{}\n\nOperator request:\n{}",
        body.service_context.unwrap_or_default(),
        msg
    );
    let client = http_client();
    let url = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key={key}"
    );
    let resp = client
        .post(&url)
        .header("User-Agent", "aistudio-build")
        .json(&json!({ "contents": [{ "role": "user", "parts": [{ "text": prompt }] }] }))
        .send()
        .await
        .map_err(|e| (StatusCode::BAD_GATEWAY, Json(json!({ "error": e.to_string() }))))?;

    let payload = resp
        .json::<Value>()
        .await
        .map_err(|e| (StatusCode::BAD_GATEWAY, Json(json!({ "error": e.to_string() }))))?;
    let reply = payload
        .pointer("/candidates/0/content/parts/0/text")
        .and_then(|v| v.as_str())
        .unwrap_or("Unable to generate a response.")
        .trim()
        .to_string();

    Ok(Json(json!({ "reply": reply })))
}

fn strip_json_fence(raw: &str) -> &str {
    let trimmed = raw.trim();
    if let Some(rest) = trimmed.strip_prefix("```") {
        let rest = rest
            .strip_prefix("json")
            .or_else(|| rest.strip_prefix("JSON"))
            .unwrap_or(rest);
        if let Some(inner) = rest.trim_start().strip_suffix("```") {
            return inner.trim();
        }
    }
    trimmed
}

fn url_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.as_bytes() {
        if byte.is_ascii_alphanumeric() || *byte == b'-' || *byte == b'_' || *byte == b'.' {
            out.push(*byte as char);
        } else if *byte == b' ' {
            out.push('+');
        } else {
            out.push_str(&format!("%{:02X}", byte));
        }
    }
    out
}

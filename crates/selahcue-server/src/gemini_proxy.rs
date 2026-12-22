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
            if let Ok(parsed) = serde_json::from_str::<Value>(text) {
                return Ok(parsed);
            }
            return Ok(json!({ "text": text }));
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
        return Ok(Json(json!({ "results": [] })));
    }

    let client = http_client();
    let url = format!("https://lrclib.net/api/search?q={}", url_encode(trimmed));
    if let Ok(resp) = client
        .get(&url)
        .header("User-Agent", "SelahCue/1.0")
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(items) = resp.json::<Vec<Value>>().await {
                let mut results = Vec::new();
                for item in items.into_iter().take(6) {
                    let plain = item.get("plainLyrics").and_then(|v| v.as_str()).unwrap_or("");
                    if plain.trim().is_empty() {
                        continue;
                    }
                    let title = item.get("trackName").and_then(|v| v.as_str()).unwrap_or(trimmed);
                    let artist = item.get("artistName").and_then(|v| v.as_str()).unwrap_or("Worship Song");
                    let stanzas: Vec<Value> = plain
                        .split("\n\n")
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .enumerate()
                        .map(|(i, stanza)| {
                            json!({
                                "id": format!("lrc-{i}"),
                                "label": format!("Stanza {}", i + 1),
                                "heading": title,
                                "body": stanza,
                                "footer": artist,
                            })
                        })
                        .collect();
                    if !stanzas.is_empty() {
                        results.push(json!({
                            "title": title,
                            "artist": artist,
                            "source": "LRCLIB",
                            "slides": stanzas,
                        }));
                    }
                }
                if !results.is_empty() {
                    return Ok(Json(json!({ "results": results })));
                }
            }
        }
    }

    Ok(Json(json!({ "results": [] })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PacingRequest {
    service_title: Option<String>,
    segments: Option<Value>,
    actual_variance_sec: Option<i64>,
    target_end_time: Option<String>,
}

pub async fn ai_pacing(Json(body): Json<PacingRequest>) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let prompt = format!(
        "Analyze church service pacing for \"{}\" (target end {}, variance {}s). Segments: {}. Return JSON with summary, statusLabel, and adjustments array.",
        body.service_title.unwrap_or_else(|| "Service".into()),
        body.target_end_time.unwrap_or_else(|| "11:15 AM".into()),
        body.actual_variance_sec.unwrap_or(0),
        body.segments.unwrap_or(json!([]))
    );
    let parsed = gemini_generate_json(&prompt, None).await?;
    Ok(Json(parsed))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerateSlidesRequest {
    topic: Option<String>,
    segment_type: Option<String>,
    notes: Option<String>,
}

pub async fn ai_generate_slides(
    Json(body): Json<GenerateSlidesRequest>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let prompt = format!(
        "Create projection slides for a church service segment. Topic: \"{}\". Type: \"{}\". Notes: \"{}\". Return JSON: {{\"title\":\"...\",\"subtitle\":\"...\",\"type\":\"scripture|lyrics|slide|sermon|announcement\",\"slides\":[{{\"id\":\"s1\",\"label\":\"Slide 1\",\"heading\":\"...\",\"body\":\"...\",\"footer\":\"...\"}}]}}",
        body.topic.unwrap_or_default(),
        body.segment_type.unwrap_or_else(|| "slide".into()),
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

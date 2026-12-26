use axum::{
    body::Body,
    extract::{Query, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::io::SeekFrom;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};

const VOSK_UPSTREAM_URL: &str =
    "https://ccoreilly.github.io/vosk-browser/models/vosk-model-small-en-us-0.15.tar.gz";
const VOSK_CACHE_FILENAME: &str = "selahcue-vosk-model-small-en-us-0.15.tar.gz";
const VOSK_MIN_BYTES: u64 = 10_000_000;
const VOSK_EXPECTED_BYTES: u64 = 41_184_862;
const VOSK_CHUNK_BYTES: u64 = 4 * 1024 * 1024;

#[derive(Debug, Default)]
struct VoskProgress {
    downloading: bool,
    downloaded_bytes: u64,
    total_bytes: u64,
    last_error: Option<String>,
}

#[derive(Clone)]
pub struct VoskCacheManager {
    cache_path: PathBuf,
    progress: Arc<Mutex<VoskProgress>>,
}

impl VoskCacheManager {
    pub fn new(data_dir: &std::path::Path) -> Self {
        let _ = std::fs::create_dir_all(data_dir);
        let cache_path = data_dir.join(VOSK_CACHE_FILENAME);
        let progress = Arc::new(Mutex::new(VoskProgress {
            downloading: false,
            downloaded_bytes: 0,
            total_bytes: VOSK_EXPECTED_BYTES,
            last_error: None,
        }));
        Self {
            cache_path,
            progress,
        }
    }

    fn cached_size(&self) -> Option<u64> {
        let meta = std::fs::metadata(&self.cache_path).ok()?;
        if meta.is_file() && meta.len() >= VOSK_MIN_BYTES {
            if let Ok(mut p) = self.progress.lock() {
                p.downloading = false;
                p.downloaded_bytes = meta.len();
                p.total_bytes = meta.len();
                p.last_error = None;
            }
            Some(meta.len())
        } else {
            None
        }
    }

    pub fn spawn_warmup(&self) {
        if self.cached_size().is_some() {
            return;
        }
        {
            let Ok(mut p) = self.progress.lock() else {
                return;
            };
            if p.downloading {
                return;
            }
            p.downloading = true;
            p.downloaded_bytes = 0;
            p.last_error = None;
        }

        let cache_path = self.cache_path.clone();
        let progress = self.progress.clone();
        tokio::spawn(async move {
            let result = download_with_retry(&cache_path, &progress).await;
            if let Ok(mut p) = progress.lock() {
                p.downloading = false;
                match result {
                    Ok(written) => {
                        p.downloaded_bytes = written;
                        p.total_bytes = written;
                        p.last_error = None;
                    }
                    Err(err) => {
                        p.last_error = Some(err);
                    }
                }
            }
        });
    }

    async fn ensure_ready(&self) -> Result<u64, String> {
        if let Some(size) = self.cached_size() {
            return Ok(size);
        }
        self.spawn_warmup();
        let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(150);
        loop {
            if let Some(size) = self.cached_size() {
                return Ok(size);
            }
            if let Ok(p) = self.progress.lock() {
                if !p.downloading {
                    if let Some(err) = p.last_error.clone() {
                        return Err(err);
                    }
                }
            }
            if tokio::time::Instant::now() >= deadline {
                return Err("Speech model cache timed out.".to_string());
            }
            tokio::time::sleep(std::time::Duration::from_millis(300)).await;
        }
    }
}

async fn download_once(
    cache_path: &std::path::Path,
    progress: &Arc<Mutex<VoskProgress>>,
) -> Result<u64, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?;

    let mut resp = client
        .get(VOSK_UPSTREAM_URL)
        .header("User-Agent", "SelahCue-Desktop/1.0")
        .send()
        .await
        .map_err(|e| format!("Failed fetching Vosk model: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Upstream Vosk model returned HTTP {}",
            resp.status().as_u16()
        ));
    }

    if let Some(len) = resp.content_length() {
        if len >= VOSK_MIN_BYTES {
            if let Ok(mut p) = progress.lock() {
                p.total_bytes = len;
            }
        }
    }

    let part_path = cache_path.with_extension(format!("tar.gz.{}.part", std::process::id()));
    let mut file = tokio::fs::File::create(&part_path)
        .await
        .map_err(|e| format!("Failed creating cache file: {e}"))?;

    let mut written: u64 = 0;
    loop {
        match resp.chunk().await {
            Ok(Some(chunk)) => {
                if chunk.is_empty() {
                    continue;
                }
                if let Err(e) = file.write_all(&chunk).await {
                    drop(file);
                    let _ = tokio::fs::remove_file(&part_path).await;
                    return Err(format!("Failed writing Vosk cache: {e}"));
                }
                written += chunk.len() as u64;
                if let Ok(mut p) = progress.lock() {
                    p.downloaded_bytes = written;
                }
            }
            Ok(None) => break,
            Err(e) => {
                drop(file);
                let _ = tokio::fs::remove_file(&part_path).await;
                return Err(format!("Interrupted Vosk model download: {e}"));
            }
        }
    }

    if let Err(e) = file.flush().await {
        drop(file);
        let _ = tokio::fs::remove_file(&part_path).await;
        return Err(format!("Failed flushing Vosk cache: {e}"));
    }
    drop(file);

    if written < VOSK_MIN_BYTES {
        let _ = tokio::fs::remove_file(&part_path).await;
        return Err(format!(
            "Downloaded Vosk model was incomplete ({written} bytes)."
        ));
    }

    tokio::fs::rename(&part_path, cache_path)
        .await
        .map_err(|e| format!("Failed finalizing Vosk cache: {e}"))?;

    Ok(written)
}

async fn download_with_retry(
    cache_path: &std::path::Path,
    progress: &Arc<Mutex<VoskProgress>>,
) -> Result<u64, String> {
    let mut last_err = String::from("Unable to fetch Vosk speech model.");
    for attempt in 0..2 {
        match download_once(cache_path, progress).await {
            Ok(written) => return Ok(written),
            Err(err) => {
                last_err = err;
                if attempt == 0 {
                    tokio::time::sleep(std::time::Duration::from_millis(800)).await;
                }
            }
        }
    }
    Err(last_err)
}

pub async fn vosk_status(State(cache): State<VoskCacheManager>) -> Response {
    if let Some(size) = cache.cached_size() {
        return Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, "application/json")
            .header(header::CACHE_CONTROL, "no-store")
            .body(Body::from(
                json!({
                    "ready": true,
                    "downloadedBytes": size,
                    "totalBytes": size,
                    "chunkSize": VOSK_CHUNK_BYTES,
                    "error": Value::Null,
                })
                .to_string(),
            ))
            .unwrap();
    }

    cache.spawn_warmup();
    let (downloaded, total, error) = cache
        .progress
        .lock()
        .map(|p| (p.downloaded_bytes, p.total_bytes, p.last_error.clone()))
        .unwrap_or((0, VOSK_EXPECTED_BYTES, None));

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "application/json")
        .header(header::CACHE_CONTROL, "no-store")
        .body(Body::from(
            json!({
                "ready": false,
                "downloadedBytes": downloaded,
                "totalBytes": total,
                "chunkSize": VOSK_CHUNK_BYTES,
                "error": error,
            })
            .to_string(),
        ))
        .unwrap()
}

#[derive(Deserialize)]
pub struct SliceQuery {
    start: Option<u64>,
    end: Option<u64>,
}

async fn read_file_slice(path: &std::path::Path, start: u64, end: u64) -> Result<Vec<u8>, String> {
    let mut file = tokio::fs::File::open(path)
        .await
        .map_err(|e| format!("Failed opening cached model: {e}"))?;
    file.seek(SeekFrom::Start(start))
        .await
        .map_err(|e| format!("Failed seeking cached model: {e}"))?;
    let len = (end - start + 1) as usize;
    let mut buf = vec![0u8; len];
    file.read_exact(&mut buf)
        .await
        .map_err(|e| format!("Failed reading cached model slice: {e}"))?;
    Ok(buf)
}

fn parse_range_header(raw: &str, total: u64) -> Option<(u64, u64)> {
    let rest = raw.trim().strip_prefix("bytes=")?;
    let (start_s, end_s) = rest.split_once('-')?;
    let start: u64 = if start_s.is_empty() {
        0
    } else {
        start_s.parse().ok()?
    };
    let end: u64 = if end_s.is_empty() {
        total.checked_sub(1)?
    } else {
        end_s.parse::<u64>().ok()?.min(total.checked_sub(1)?)
    };
    if start > end || start >= total {
        return None;
    }
    Some((start, end))
}

pub async fn vosk_model(
    State(cache): State<VoskCacheManager>,
    Query(q): Query<SliceQuery>,
    headers: HeaderMap,
) -> Response {
    let total = match cache.ensure_ready().await {
        Ok(size) => size,
        Err(err) => {
            return (StatusCode::BAD_GATEWAY, Json(json!({ "error": err }))).into_response();
        }
    };

    if let (Some(start), Some(raw_end)) = (q.start, q.end) {
        let end = raw_end.min(total.saturating_sub(1));
        if start > end || start >= total {
            return (
                StatusCode::RANGE_NOT_SATISFIABLE,
                Json(json!({ "error": "Invalid byte slice range." })),
            )
                .into_response();
        }
        return match read_file_slice(&cache.cache_path, start, end).await {
            Ok(bytes) => Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, "application/octet-stream")
                .header(header::CONTENT_LENGTH, bytes.len().to_string())
                .header("X-Total-Bytes", total.to_string())
                .header(header::ACCEPT_RANGES, "bytes")
                .header(header::CACHE_CONTROL, "public, max-age=31536000, immutable")
                .body(Body::from(bytes))
                .unwrap(),
            Err(err) => (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": err })),
            )
                .into_response(),
        };
    }

    if let Some(range_raw) = headers.get(header::RANGE).and_then(|v| v.to_str().ok()) {
        let Some((start, end)) = parse_range_header(range_raw, total) else {
            return Response::builder()
                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                .header(header::CONTENT_RANGE, format!("bytes */{total}"))
                .body(Body::empty())
                .unwrap();
        };
        return match read_file_slice(&cache.cache_path, start, end).await {
            Ok(bytes) => Response::builder()
                .status(StatusCode::PARTIAL_CONTENT)
                .header(header::CONTENT_TYPE, "application/octet-stream")
                .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{total}"))
                .header(header::CONTENT_LENGTH, bytes.len().to_string())
                .header(header::ACCEPT_RANGES, "bytes")
                .header(header::CACHE_CONTROL, "public, max-age=31536000, immutable")
                .body(Body::from(bytes))
                .unwrap(),
            Err(err) => (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": err })),
            )
                .into_response(),
        };
    }

    match tokio::fs::read(&cache.cache_path).await {
        Ok(bytes) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, "application/gzip")
            .header(header::CONTENT_LENGTH, bytes.len().to_string())
            .header(header::ACCEPT_RANGES, "bytes")
            .header(header::CACHE_CONTROL, "public, max-age=31536000, immutable")
            .body(Body::from(bytes))
            .unwrap(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

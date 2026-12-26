pub mod bible_db;
pub mod gemini_proxy;
pub mod local_folders;
pub mod remote_hub;
pub mod vosk_cache;

use axum::{
    body::Body,
    extract::{Path as AxumPath, Query, State},
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    routing::{delete, get, post},
    Json, Router,
};
use bible_db::{BibleDatabase, VerseTupleInput};
use local_folders::LocalFolderManager;
use remote_hub::RemoteControlHub;
use serde::Deserialize;
use serde_json::{json, Value};
use std::net::SocketAddr;
use std::path::PathBuf;
use tower_http::cors::{Any, CorsLayer};
use tower_http::services::{ServeDir, ServeFile};
use vosk_cache::VoskCacheManager;

#[derive(Clone)]
pub struct AppState {
    pub bible: BibleDatabase,
    pub folders: LocalFolderManager,
    pub remote_hub: RemoteControlHub,
    pub vosk_cache: VoskCacheManager,
}

#[derive(Debug, Clone)]
pub struct ServerConfig {
    pub port: u16,
    pub dist_dir: PathBuf,
    pub data_dir: PathBuf,
    pub bibles_dir: PathBuf,
}

async fn bible_init(State(state): State<AppState>) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let db = state.bible.clone();
    tokio::task::spawn_blocking(move || {
        let translations = db.list_translations()?;
        let annotations = db.get_annotations()?;
        Ok::<Value, String>(json!({
            "translations": translations,
            "annotations": annotations,
        }))
    })
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))))?
    .map(Json)
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e }))))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChapterQuery {
    translation_id: String,
    book_number: u16,
    chapter_number: u16,
}

async fn bible_chapter(
    State(state): State<AppState>,
    Query(q): Query<ChapterQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let db = state.bible.clone();
    tokio::task::spawn_blocking(move || {
        let verses = db.get_chapter(&q.translation_id, q.book_number, q.chapter_number)?;
        Ok::<Value, String>(json!(verses))
    })
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))))?
    .map(Json)
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e }))))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BibleSearchBody {
    query: String,
    translation_id: String,
    testament_scope: Option<String>,
    book_number: Option<u16>,
    limit: Option<usize>,
    spoken_match: Option<bool>,
}

async fn bible_search(
    State(state): State<AppState>,
    Json(body): Json<BibleSearchBody>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let db = state.bible.clone();
    tokio::task::spawn_blocking(move || {
        let hits = db.search(
            &body.query,
            &body.translation_id,
            body.testament_scope.as_deref().unwrap_or("ALL"),
            body.book_number,
            body.limit.unwrap_or(60),
            body.spoken_match.unwrap_or(false),
        )?;
        Ok::<Value, String>(json!(hits))
    })
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))))?
    .map(Json)
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e }))))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct InstallBundledBody {
    code: String,
    is_default: Option<bool>,
}

async fn bible_install(
    State(state): State<AppState>,
    Json(body): Json<InstallBundledBody>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let db = state.bible.clone();
    tokio::task::spawn_blocking(move || {
        let installed = db.install_bundled(&body.code, body.is_default.unwrap_or(false))?;
        let translations = db.list_translations()?;
        Ok::<Value, String>(json!({
            "installed": installed,
            "translations": translations,
        }))
    })
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))))?
    .map(Json)
    .map_err(|e| (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImportCustomBody {
    code: String,
    name: String,
    language: Option<String>,
    license_note: Option<String>,
    is_default: Option<bool>,
    verse_tuples: Vec<VerseTupleInput>,
}

async fn bible_import(
    State(state): State<AppState>,
    Json(body): Json<ImportCustomBody>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let db = state.bible.clone();
    tokio::task::spawn_blocking(move || {
        let installed = db.insert_translation(
            &body.code,
            &body.name,
            body.language.as_deref().unwrap_or("en"),
            "licensed-import",
            body.license_note
                .as_deref()
                .unwrap_or("Imported authorized local file"),
            body.is_default.unwrap_or(false),
            &body.verse_tuples,
        )?;
        let translations = db.list_translations()?;
        Ok::<Value, String>(json!({
            "installed": installed,
            "translations": translations,
        }))
    })
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))))?
    .map(Json)
    .map_err(|e| (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CodeBody {
    code: String,
}

async fn bible_set_default(
    State(state): State<AppState>,
    Json(body): Json<CodeBody>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let db = state.bible.clone();
    tokio::task::spawn_blocking(move || {
        let translations = db.set_default(&body.code)?;
        Ok::<Value, String>(json!(translations))
    })
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))))?
    .map(Json)
    .map_err(|e| (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))))
}

async fn bible_remove(
    State(state): State<AppState>,
    Json(body): Json<CodeBody>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let db = state.bible.clone();
    tokio::task::spawn_blocking(move || {
        let translations = db.remove_translation(&body.code)?;
        Ok::<Value, String>(json!(translations))
    })
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))))?
    .map(Json)
    .map_err(|e| (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BookmarkBody {
    translation_id: String,
    book_number: u16,
    chapter_number: u16,
    verse_number: u16,
    ref_key: String,
    label: Option<String>,
}

async fn bible_bookmark(
    State(state): State<AppState>,
    Json(body): Json<BookmarkBody>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let db = state.bible.clone();
    tokio::task::spawn_blocking(move || {
        let annotations = db.toggle_bookmark(
            &body.translation_id,
            body.book_number,
            body.chapter_number,
            body.verse_number,
            &body.ref_key,
            body.label.as_deref(),
        )?;
        Ok::<Value, String>(json!(annotations))
    })
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))))?
    .map(Json)
    .map_err(|e| (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct HighlightBody {
    translation_id: String,
    book_number: u16,
    chapter_number: u16,
    verse_number: u16,
    color: Option<String>,
}

async fn bible_highlight(
    State(state): State<AppState>,
    Json(body): Json<HighlightBody>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let db = state.bible.clone();
    tokio::task::spawn_blocking(move || {
        let annotations = db.set_highlight(
            &body.translation_id,
            body.book_number,
            body.chapter_number,
            body.verse_number,
            body.color.as_deref(),
        )?;
        Ok::<Value, String>(json!(annotations))
    })
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))))?
    .map(Json)
    .map_err(|e| (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))))
}

async fn list_local_folders(State(state): State<AppState>) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    state
        .folders
        .snapshot()
        .map(|s| Json(json!(s)))
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e }))))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AddFolderBody {
    path: String,
    label: Option<String>,
}

async fn add_local_folder(
    State(state): State<AppState>,
    Json(body): Json<AddFolderBody>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    state
        .folders
        .mount_folder(&body.path, body.label.as_deref(), None)
        .map(|s| Json(json!(s)))
        .map_err(|e| (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))))
}

async fn remove_local_folder(
    State(state): State<AppState>,
    AxumPath(folder_id): AxumPath<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    state
        .folders
        .unmount_folder(&folder_id)
        .map(|s| Json(json!(s)))
        .map_err(|e| (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))))
}

async fn scan_local_folders(State(state): State<AppState>) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    state
        .folders
        .rescan()
        .map(|s| Json(json!(s)))
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e }))))
}

async fn serve_local_media(
    State(state): State<AppState>,
    AxumPath((folder_id, rel_path)): AxumPath<(String, String)>,
) -> impl IntoResponse {
    let Ok(file_path) = state.folders.resolve_confined_file(&folder_id, &rel_path) else {
        return (StatusCode::NOT_FOUND, "Local media file not found").into_response();
    };
    let Ok(bytes) = tokio::fs::read(&file_path).await else {
        return (StatusCode::NOT_FOUND, "Unable to read local file").into_response();
    };
    let ext = file_path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_lowercase())
        .unwrap_or_default();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        "pdf" => "application/pdf",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "json" => "application/json",
        _ => "application/octet-stream",
    };

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime)
        .header(header::CACHE_CONTROL, "public, max-age=3600")
        .body(Body::from(bytes))
        .unwrap()
}

pub fn build_router(state: AppState, dist_dir: &std::path::Path) -> Router {
    let remote_routes = Router::new()
        .route("/api/remote/network-info", get(remote_hub::network_info))
        .route("/api/remote/host/bootstrap", post(remote_hub::host_bootstrap))
        .route("/api/remote/host/rotate", post(remote_hub::host_rotate))
        .route("/api/remote/host/settings", post(remote_hub::host_settings))
        .route("/api/remote/host/approve", post(remote_hub::host_approve))
        .route("/api/remote/host/reject", post(remote_hub::host_reject))
        .route("/api/remote/host/permission", post(remote_hub::host_permission))
        .route("/api/remote/host/disconnect", post(remote_hub::host_disconnect))
        .route("/api/remote/host/revoke-all", post(remote_hub::host_revoke_all))
        .route("/api/remote/pair", post(remote_hub::remote_pair))
        .route("/api/remote/device/status", get(remote_hub::device_status))
        .route("/ws/remote", get(remote_hub::ws_remote_handler))
        .with_state(state.remote_hub.clone());

    let api_routes = Router::new()
        .route("/api/health", get(gemini_proxy::health))
        .route("/api/cue", post(gemini_proxy::ai_cue))
        .route("/api/lyrics/search", post(gemini_proxy::lyrics_search))
        .route("/api/pacing", post(gemini_proxy::ai_pacing))
        .route("/api/generate-slides", post(gemini_proxy::ai_generate_slides))
        .route("/api/chat", post(gemini_proxy::ai_chat))
        .route("/api/transcribe", post(gemini_proxy::transcribe_audio))
        .route("/api/bible/init", get(bible_init))
        .route("/api/bible/chapter", get(bible_chapter))
        .route("/api/bible/search", post(bible_search))
        .route("/api/bible/install", post(bible_install))
        .route("/api/bible/import", post(bible_import))
        .route("/api/bible/default", post(bible_set_default))
        .route("/api/bible/remove", post(bible_remove))
        .route("/api/bible/bookmark", post(bible_bookmark))
        .route("/api/bible/highlight", post(bible_highlight))
        .route("/api/local-folders", get(list_local_folders).post(add_local_folder))
        .route("/api/local-folders/:id", delete(remove_local_folder))
        .route("/api/local-folders/scan", post(scan_local_folders))
        .route("/api/local-media/:folder_id/*path", get(serve_local_media))
        .with_state(state.clone());

    let vosk_routes = Router::new()
        .route("/api/vosk-model/status", get(vosk_cache::vosk_status))
        .route("/api/vosk-model", get(vosk_cache::vosk_model))
        .with_state(state.vosk_cache.clone());

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let mut router = Router::new()
        .merge(remote_routes)
        .merge(vosk_routes)
        .merge(api_routes)
        .layer(cors);

    if dist_dir.exists() {
        let index_html = dist_dir.join("index.html");
        let serve = ServeDir::new(dist_dir).not_found_service(ServeFile::new(index_html));
        router = router.fallback_service(serve);
    }

    router
}

pub async fn start_server(
    config: ServerConfig,
) -> Result<(SocketAddr, tokio::task::JoinHandle<()>), String> {
    let db_path = config.data_dir.join("selahcue_bible.sqlite3");
    let folders_path = config.data_dir.join("local_folders.json");

    let bible = BibleDatabase::open(&db_path, &config.bibles_dir)?;
    let folders = LocalFolderManager::open(&folders_path);
    let remote_hub = RemoteControlHub::new(config.port);
    let vosk_cache = VoskCacheManager::new(&config.data_dir);

    let state = AppState {
        bible,
        folders,
        remote_hub: remote_hub.clone(),
        vosk_cache: vosk_cache.clone(),
    };

    let bind_addr = SocketAddr::from(([0, 0, 0, 0], config.port));
    let listener = tokio::net::TcpListener::bind(bind_addr)
        .await
        .map_err(|e| format!("Failed binding port {}: {e}", config.port))?;
    let local_addr = listener.local_addr().map_err(|e| e.to_string())?;
    remote_hub.set_port(local_addr.port());

    let app = build_router(state, &config.dist_dir);
    let handle = tokio::spawn(async move {
        let _ = axum::serve(
            listener,
            app.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .await;
    });

    // Warm the offline Vosk speech model cache in the background on desktop startup
    tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(1500)).await;
        vosk_cache.spawn_warmup();
    });

    Ok((local_addr, handle))
}

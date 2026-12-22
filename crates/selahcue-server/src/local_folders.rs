use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MountedFolder {
    pub id: String,
    pub label: String,
    pub root_path: String,
    pub added_at: i64,
    pub item_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalFolderAsset {
    pub id: String,
    pub folder_id: String,
    pub folder_label: String,
    pub name: String,
    pub relative_path: String,
    pub kind: String, // image | video | pdf | audio | bible | other
    pub mime_type: String,
    pub size_bytes: u64,
    pub stream_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalFoldersSnapshot {
    pub revision: u64,
    pub folders: Vec<MountedFolder>,
    pub assets: Vec<LocalFolderAsset>,
}

struct WatcherSlot {
    _watcher: RecommendedWatcher,
}

struct InnerState {
    folders: HashMap<String, MountedFolder>,
    canonical_roots: HashMap<String, PathBuf>,
    assets: Vec<LocalFolderAsset>,
    watchers: HashMap<String, WatcherSlot>,
}

#[derive(Clone)]
pub struct LocalFolderManager {
    inner: Arc<Mutex<InnerState>>,
    revision: Arc<AtomicU64>,
    state_file: PathBuf,
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn classify_extension(ext: &str) -> (&'static str, &'static str) {
    match ext {
        "png" => ("image", "image/png"),
        "jpg" | "jpeg" => ("image", "image/jpeg"),
        "webp" => ("image", "image/webp"),
        "gif" => ("image", "image/gif"),
        "svg" => ("image", "image/svg+xml"),
        "avif" => ("image", "image/avif"),
        "bmp" => ("image", "image/bmp"),
        "mp4" | "m4v" => ("video", "video/mp4"),
        "webm" => ("video", "video/webm"),
        "mov" => ("video", "video/quicktime"),
        "mkv" => ("video", "video/x-matroska"),
        "pdf" => ("pdf", "application/pdf"),
        "mp3" => ("audio", "audio/mpeg"),
        "wav" => ("audio", "audio/wav"),
        "ogg" | "opus" => ("audio", "audio/ogg"),
        "m4a" => ("audio", "audio/mp4"),
        "flac" => ("audio", "audio/flac"),
        "json" | "xml" | "osis" | "usfx" => ("bible", "application/json"),
        _ => ("other", "application/octet-stream"),
    }
}

fn scan_dir_recursive(
    root: &Path,
    current: &Path,
    folder_id: &str,
    folder_label: &str,
    out: &mut Vec<LocalFolderAsset>,
    depth: usize,
) {
    if depth > 5 || out.len() >= 1500 {
        return;
    }
    let Ok(entries) = std::fs::read_dir(current) else {
        return;
    };
    for entry in entries.flatten() {
        if out.len() >= 1500 {
            break;
        }
        let path = entry.path();
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if meta.is_dir() {
            if let Some(name) = path.file_name().and_then(|s| s.to_str()) {
                if name.starts_with('.') || name == "node_modules" || name == "target" {
                    continue;
                }
            }
            scan_dir_recursive(root, &path, folder_id, folder_label, out, depth + 1);
            continue;
        }
        if !meta.is_file() || meta.len() == 0 {
            continue;
        }
        let ext = path
            .extension()
            .and_then(|s| s.to_str())
            .map(|s| s.to_lowercase())
            .unwrap_or_default();
        let (kind, mime) = classify_extension(&ext);
        if kind == "other" {
            continue;
        }
        let Ok(rel) = path.strip_prefix(root) else {
            continue;
        };
        let rel_unix = rel.to_string_lossy().replace('\\', "/");
        let name = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Untitled")
            .to_string();
        let encoded_rel = rel_unix
            .split('/')
            .map(url_encode_segment)
            .collect::<Vec<_>>()
            .join("/");
        out.push(LocalFolderAsset {
            id: format!("lf-{}-{}", folder_id, out.len()),
            folder_id: folder_id.to_string(),
            folder_label: folder_label.to_string(),
            name,
            relative_path: rel_unix.clone(),
            kind: kind.to_string(),
            mime_type: mime.to_string(),
            size_bytes: meta.len(),
            stream_url: format!("/api/local-media/{}/{}", folder_id, encoded_rel),
        });
    }
}

fn url_encode_segment(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.as_bytes() {
        if byte.is_ascii_alphanumeric() || *byte == b'-' || *byte == b'_' || *byte == b'.' {
            out.push(*byte as char);
        } else {
            out.push_str(&format!("%{:02X}", byte));
        }
    }
    out
}

impl LocalFolderManager {
    pub fn open(state_file: &Path) -> Self {
        let mut initial_folders: Vec<MountedFolder> = Vec::new();
        if let Ok(raw) = std::fs::read_to_string(state_file) {
            if let Ok(list) = serde_json::from_str::<Vec<MountedFolder>>(&raw) {
                initial_folders = list;
            }
        }
        let mgr = Self {
            inner: Arc::new(Mutex::new(InnerState {
                folders: HashMap::new(),
                canonical_roots: HashMap::new(),
                assets: Vec::new(),
                watchers: HashMap::new(),
            })),
            revision: Arc::new(AtomicU64::new(1)),
            state_file: state_file.to_path_buf(),
        };
        for folder in initial_folders {
            let _ = mgr.mount_folder(&folder.root_path, Some(&folder.label), Some(&folder.id));
        }
        mgr
    }

    fn persist_folders(&self, folders: &[MountedFolder]) {
        if let Some(parent) = self.state_file.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string_pretty(folders) {
            let _ = std::fs::write(&self.state_file, json);
        }
    }

    pub fn mount_folder(
        &self,
        raw_path: &str,
        label_override: Option<&str>,
        id_override: Option<&str>,
    ) -> Result<LocalFoldersSnapshot, String> {
        let canonical = std::fs::canonicalize(raw_path.trim())
            .map_err(|e| format!("Cannot access local folder: {e}"))?;
        if !canonical.is_dir() {
            return Err("Selected path is not a folder.".into());
        }
        let canonical_str = canonical.to_string_lossy().to_string();
        let label = label_override
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| {
                canonical
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("Local Folder")
                    .to_string()
            });

        let id = id_override
            .map(String::from)
            .unwrap_or_else(|| format!("fld-{:x}", rand::random::<u32>()));

        let revision_handle = Arc::clone(&self.revision);
        let watcher_res = notify::recommended_watcher(move |res: Result<notify::Event, _>| {
            if res.is_ok() {
                revision_handle.fetch_add(1, Ordering::Relaxed);
            }
        });

        {
            let mut guard = self.inner.lock().map_err(|_| "Folder state lock poisoned")?;
            if let Some(existing) = guard
                .canonical_roots
                .iter()
                .find(|(_, p)| *p == &canonical)
                .map(|(k, _)| k.clone())
            {
                guard.folders.entry(existing).and_modify(|f| {
                    f.label = label.clone();
                });
            } else {
                guard.canonical_roots.insert(id.clone(), canonical.clone());
                guard.folders.insert(
                    id.clone(),
                    MountedFolder {
                        id: id.clone(),
                        label,
                        root_path: canonical_str,
                        added_at: now_ms(),
                        item_count: 0,
                    },
                );
                if let Ok(mut w) = watcher_res {
                    if w.watch(&canonical, RecursiveMode::Recursive).is_ok() {
                        guard.watchers.insert(id, WatcherSlot { _watcher: w });
                    }
                }
            }
        }

        self.rescan()
    }

    pub fn unmount_folder(&self, folder_id: &str) -> Result<LocalFoldersSnapshot, String> {
        {
            let mut guard = self.inner.lock().map_err(|_| "Folder state lock poisoned")?;
            guard.folders.remove(folder_id);
            guard.canonical_roots.remove(folder_id);
            guard.watchers.remove(folder_id);
        }
        self.rescan()
    }

    pub fn rescan(&self) -> Result<LocalFoldersSnapshot, String> {
        let mut guard = self.inner.lock().map_err(|_| "Folder state lock poisoned")?;
        let mut new_assets = Vec::new();
        let keys: Vec<String> = guard.folders.keys().cloned().collect();
        for fid in keys {
            let Some(root) = guard.canonical_roots.get(&fid).cloned() else {
                continue;
            };
            let label = guard
                .folders
                .get(&fid)
                .map(|f| f.label.clone())
                .unwrap_or_default();
            let before = new_assets.len();
            scan_dir_recursive(&root, &root, &fid, &label, &mut new_assets, 0);
            let added = new_assets.len() - before;
            if let Some(meta) = guard.folders.get_mut(&fid) {
                meta.item_count = added;
            }
        }
        guard.assets = new_assets;
        let mut folders_vec: Vec<MountedFolder> = guard.folders.values().cloned().collect();
        folders_vec.sort_by_key(|f| f.added_at);
        let snapshot = LocalFoldersSnapshot {
            revision: self.revision.fetch_add(1, Ordering::Relaxed) + 1,
            folders: folders_vec.clone(),
            assets: guard.assets.clone(),
        };
        drop(guard);
        self.persist_folders(&folders_vec);
        Ok(snapshot)
    }

    pub fn snapshot(&self) -> Result<LocalFoldersSnapshot, String> {
        let guard = self.inner.lock().map_err(|_| "Folder state lock poisoned")?;
        let mut folders_vec: Vec<MountedFolder> = guard.folders.values().cloned().collect();
        folders_vec.sort_by_key(|f| f.added_at);
        Ok(LocalFoldersSnapshot {
            revision: self.revision.load(Ordering::Relaxed),
            folders: folders_vec,
            assets: guard.assets.clone(),
        })
    }

    /// Strict canonical confinement: prevents path traversal or symlink escape outside mounted folder.
    pub fn resolve_confined_file(&self, folder_id: &str, rel_path: &str) -> Result<PathBuf, String> {
        let guard = self.inner.lock().map_err(|_| "Folder state lock poisoned")?;
        let root = guard
            .canonical_roots
            .get(folder_id)
            .cloned()
            .ok_or_else(|| "Folder not mounted".to_string())?;
        drop(guard);

        let cleaned_rel = rel_path.trim_start_matches('/').replace('\\', "/");
        if cleaned_rel.is_empty() || cleaned_rel.contains("..") {
            return Err("Invalid relative path".into());
        }
        let candidate = root.join(cleaned_rel);
        let canonical_file = std::fs::canonicalize(&candidate)
            .map_err(|_| "Media file not found".to_string())?;
        if !canonical_file.starts_with(&root) || !canonical_file.is_file() {
            return Err("Access outside mounted folder denied".into());
        }
        Ok(canonical_file)
    }
}

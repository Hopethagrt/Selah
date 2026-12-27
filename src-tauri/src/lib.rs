#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod windows_display;

use serde::Serialize;
use std::sync::Mutex;
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl,
    WebviewWindowBuilder,
};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use windows_display::{
    collect_displays, open_system_settings, start_display_watcher, DesktopMonitorInfo,
    DisplayTopologyPayload,
};

struct DesktopServerState {
    base_url: Mutex<String>,
    server_port: Mutex<u16>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopInfoPayload {
    pub desktop: bool,
    pub platform: &'static str,
    pub server_url: String,
    pub server_port: u16,
    pub topology: String,
    pub monitors: Vec<DesktopMonitorInfo>,
}

fn open_or_place_display_window(
    app: &AppHandle,
    label: &str,
    title: &str,
    route: &str,
    monitor: Option<&DesktopMonitorInfo>,
    fullscreen: bool,
) -> Result<(), String> {
    // Always load projection windows from the bundled app (http://tauri.localhost on Windows),
    // never from the local HTTP server URL. Load index.html directly (which always exists
    // in the bundle) and inject the window role before page scripts run, so the projection
    // view does not depend on URL route fallback. This keeps every window on one origin so
    // BroadcastChannel / localStorage projection sync works and Tauri commands stay allowed.
    let _ = route;
    let is_stage = label == "stage";
    let init_script = format!(
        "window.__SELAHCUE_WINDOW_ROLE__ = '{}';",
        if is_stage { "stage" } else { "audience" }
    );

    if let Some(existing) = app.get_webview_window(label) {
        if let Some(mon) = monitor {
            let _ = existing.set_fullscreen(false);
            let _ = existing.set_position(PhysicalPosition::new(mon.x, mon.y));
            let _ = existing.set_size(PhysicalSize::new(mon.width, mon.height));
            let _ = existing.set_decorations(!fullscreen);
            if fullscreen {
                let _ = existing.set_fullscreen(true);
            }
        } else if fullscreen {
            let _ = existing.set_fullscreen(true);
        }
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(());
    }

    let mut builder = WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html".into()))
        .title(title)
        .initialization_script(init_script)
        .resizable(true);

    if let Some(mon) = monitor {
        if fullscreen {
            builder = builder
                .position(f64::from(mon.x), f64::from(mon.y))
                .inner_size(f64::from(mon.width), f64::from(mon.height))
                .decorations(false)
                .fullscreen(true);
        } else {
            let w = (f64::from(mon.width) * 0.72).max(900.0);
            let h = (f64::from(mon.height) * 0.72).max(560.0);
            builder = builder
                .position(f64::from(mon.x) + 48.0, f64::from(mon.y) + 48.0)
                .inner_size(w, h);
        }
    } else {
        builder = builder.inner_size(1280.0, 720.0);
    }

    builder.build().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn get_desktop_info(
    app: AppHandle,
    state: State<'_, DesktopServerState>,
) -> DesktopInfoPayload {
    let server_url = state.base_url.lock().map(|g| g.clone()).unwrap_or_default();
    let server_port = state.server_port.lock().map(|g| *g).unwrap_or(3000);
    let payload = collect_displays(&app);
    DesktopInfoPayload {
        desktop: true,
        platform: std::env::consts::OS,
        server_url,
        server_port,
        topology: payload.topology,
        monitors: payload.monitors,
    }
}

#[tauri::command]
fn list_monitors(app: AppHandle) -> Vec<DesktopMonitorInfo> {
    collect_displays(&app).monitors
}

#[tauri::command]
fn get_display_topology(app: AppHandle) -> DisplayTopologyPayload {
    collect_displays(&app)
}

// Window creation must NEVER run on the main thread on Windows. Tauri documents a
// known WebView2 deadlock when WebviewWindowBuilder runs in a synchronous command
// or event handler: the window opens but stays blank white. The async command
// wrapper and the tray thread below both call this helper off the main thread.
fn open_projection_displays_impl(
    app: AppHandle,
    target: String,
    display_id: Option<String>,
    fullscreen: Option<bool>,
) -> Result<DisplayTopologyPayload, String> {
    let payload = collect_displays(&app);
    let monitors = &payload.monitors;

    let externals: Vec<&DesktopMonitorInfo> =
        monitors.iter().filter(|m| !m.is_primary).collect();
    let primary = monitors.iter().find(|m| m.is_primary).or_else(|| monitors.first());

    let selected = display_id
        .as_deref()
        .and_then(|id| monitors.iter().find(|m| m.id == id || m.name == id));

    let audience_mon = selected.or_else(|| externals.first().copied()).or(primary);
    let stage_mon = if target == "stage" && selected.is_some() {
        selected
    } else {
        externals
            .get(1)
            .copied()
            .or_else(|| externals.first().copied())
            .or(primary)
    };

    let aud_fullscreen = fullscreen.unwrap_or_else(|| {
        audience_mon.map(|m| !m.is_primary).unwrap_or(false)
    });
    let stage_fullscreen = fullscreen.unwrap_or(externals.len() >= 2 && target == "both");

    match target.as_str() {
        "audience" => {
            open_or_place_display_window(
                &app,
                "audience",
                &format!("SelahCue — Audience Display (v{})", env!("CARGO_PKG_VERSION")),
                "/audience",
                audience_mon,
                aud_fullscreen,
            )?;
        }
        "stage" => {
            open_or_place_display_window(
                &app,
                "stage",
                &format!("SelahCue — Stage Monitor (v{})", env!("CARGO_PKG_VERSION")),
                "/stage",
                stage_mon,
                stage_fullscreen,
            )?;
        }
        _ => {
            open_or_place_display_window(
                &app,
                "audience",
                &format!("SelahCue — Audience Display (v{})", env!("CARGO_PKG_VERSION")),
                "/audience",
                audience_mon,
                aud_fullscreen,
            )?;
            open_or_place_display_window(
                &app,
                "stage",
                &format!("SelahCue — Stage Monitor (v{})", env!("CARGO_PKG_VERSION")),
                "/stage",
                stage_mon,
                externals.len() >= 2,
            )?;
        }
    }

    Ok(payload)
}

#[tauri::command]
async fn open_projection_displays(
    app: AppHandle,
    target: String,
    display_id: Option<String>,
    fullscreen: Option<bool>,
) -> Result<DisplayTopologyPayload, String> {
    open_projection_displays_impl(app, target, display_id, fullscreen)
}

#[tauri::command]
fn set_projection_window_fullscreen(
    app: AppHandle,
    label: String,
    fullscreen: bool,
) -> Result<bool, String> {
    let target_label = if label == "stage" { "stage" } else { "audience" };
    if let Some(win) = app.get_webview_window(target_label) {
        let _ = win.set_decorations(!fullscreen);
        win.set_fullscreen(fullscreen).map_err(|e| e.to_string())?;
        Ok(true)
    } else {
        Ok(false)
    }
}

#[tauri::command]
fn close_projection_display(app: AppHandle, target: String) -> Result<bool, String> {
    let labels: Vec<&str> = match target.as_str() {
        "audience" => vec!["audience"],
        "stage" => vec!["stage"],
        _ => vec!["audience", "stage"],
    };
    let mut closed = false;
    for label in labels {
        if let Some(win) = app.get_webview_window(label) {
            let _ = win.set_fullscreen(false);
            win.close().map_err(|e| e.to_string())?;
            closed = true;
        }
    }
    Ok(closed)
}

#[tauri::command]
fn open_windows_settings(section: String) -> Result<(), String> {
    open_system_settings(&section)
}

#[tauri::command]
async fn pick_local_folder(app: AppHandle) -> Result<Option<String>, String> {
    let picked = tokio::task::spawn_blocking(move || {
        app.dialog().file().blocking_pick_folder()
    })
    .await
    .map_err(|e| e.to_string())?;

    Ok(picked.map(|p| p.to_string()))
}

#[tauri::command]
fn register_global_hotkeys(
    app: AppHandle,
    bindings: Vec<(String, String)>,
) -> Result<usize, String> {
    let mgr = app.global_shortcut();
    let _ = mgr.unregister_all();
    let mut registered = 0usize;

    for (combo, action_id) in bindings {
        let action_clone = action_id.clone();
        let app_handle = app.clone();
        if mgr
            .on_shortcut(combo.as_str(), move |_app, _shortcut, event| {
                if event.state() == ShortcutState::Pressed {
                    let _ = app_handle.emit(
                        "selahcue://shortcut",
                        serde_json::json!({ "action": action_clone }),
                    );
                }
            })
            .is_ok()
        {
            registered += 1;
        }
    }
    Ok(registered)
}

fn setup_default_global_hotkeys(app: &AppHandle) {
    let defaults = [
        ("CommandOrControl+Shift+Right", "nav.nextSlide"),
        ("CommandOrControl+Shift+Left", "nav.prevSlide"),
        ("CommandOrControl+Shift+L", "output.lock"),
        ("CommandOrControl+Shift+X", "output.clearAll"),
    ];
    let mgr = app.global_shortcut();
    for (combo, action_id) in defaults {
        let action_clone = action_id.to_string();
        let app_handle = app.clone();
        let _ = mgr.on_shortcut(combo, move |_app, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                let _ = app_handle.emit(
                    "selahcue://shortcut",
                    serde_json::json!({ "action": action_clone }),
                );
            }
        });
    }
}

fn setup_system_tray(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let show_i = MenuItem::with_id(app, "show_booth", "Show Booth Window", true, None::<&str>)?;
    let displays_i = MenuItem::with_id(
        app,
        "auto_displays",
        "Auto-Place Audience & Stage",
        true,
        None::<&str>,
    )?;
    let next_i = MenuItem::with_id(app, "next_slide", "Next Slide", true, None::<&str>)?;
    let clear_i = MenuItem::with_id(app, "clear_output", "Clear Output", true, None::<&str>)?;
    let quit_i = MenuItem::with_id(app, "quit", "Quit SelahCue", true, None::<&str>)?;

    let menu = Menu::with_items(app, &[&show_i, &displays_i, &next_i, &clear_i, &quit_i])?;
    let mut tray_builder = TrayIconBuilder::with_id("selahcue-tray")
        .menu(&menu)
        .tooltip("SelahCue — Sanctuary Cueing & Projection");

    if let Some(icon) = app.default_window_icon() {
        tray_builder = tray_builder.icon(icon.clone());
    }

    tray_builder
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show_booth" => {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.set_focus();
                }
            }
            "auto_displays" => {
                // Tray menu events run on the main thread; create windows off it.
                let handle = app.clone();
                std::thread::spawn(move || {
                    let _ = open_projection_displays_impl(
                        handle,
                        "both".to_string(),
                        None,
                        None,
                    );
                });
            }
            "next_slide" => {
                let _ = app.emit(
                    "selahcue://shortcut",
                    serde_json::json!({ "action": "nav.nextSlide" }),
                );
            }
            "clear_output" => {
                let _ = app.emit(
                    "selahcue://shortcut",
                    serde_json::json!({ "action": "output.clearAll" }),
                );
            }
            "quit" => {
                app.exit(0);
            }
            _ => {}
        })
        .build(app)?;

    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(DesktopServerState {
            base_url: Mutex::new(String::new()),
            server_port: Mutex::new(3000),
        })
        .setup(|app| {
            let handle = app.handle().clone();
            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("selahcue"));

            // Resolve bundled dist & bibles directories across dev and packaged builds
            let resource_dir = app
                .path()
                .resource_dir()
                .unwrap_or_else(|_| std::env::current_dir().unwrap_or_default());
            let dist_candidates = [
                resource_dir.join("_up_").join("dist"),
                resource_dir.join("dist"),
                resource_dir.join("../dist"),
                std::path::PathBuf::from("dist"),
                std::path::PathBuf::from("../dist"),
            ];
            let dist_dir = dist_candidates
                .into_iter()
                .find(|p| p.exists())
                .unwrap_or_else(|| resource_dir.join("_up_").join("dist"));

            let bibles_candidates = [
                dist_dir.join("bibles"),
                resource_dir.join("bibles"),
                std::path::PathBuf::from("public/bibles"),
            ];
            let bibles_dir = bibles_candidates
                .into_iter()
                .find(|p| p.exists())
                .unwrap_or_else(|| dist_dir.join("bibles"));

            if !cfg!(debug_assertions) {
                let rt = tokio::runtime::Runtime::new().expect("tokio runtime");
                let preferred_port = 4173u16;
                let server_res = rt.block_on(async {
                    match selahcue_server::start_server(selahcue_server::ServerConfig {
                        port: preferred_port,
                        dist_dir: dist_dir.clone(),
                        data_dir: app_data_dir.clone(),
                        bibles_dir: bibles_dir.clone(),
                    })
                    .await
                    {
                        Ok(ok) => Ok(ok),
                        Err(_) => {
                            selahcue_server::start_server(selahcue_server::ServerConfig {
                                port: 0,
                                dist_dir: dist_dir.clone(),
                                data_dir: app_data_dir.clone(),
                                bibles_dir: bibles_dir.clone(),
                            })
                            .await
                        }
                    }
                });

                if let Ok((addr, _server_handle)) = server_res {
                    let url = format!("http://127.0.0.1:{}", addr.port());
                    if let Ok(mut g) = handle.state::<DesktopServerState>().base_url.lock() {
                        *g = url.clone();
                    }
                    if let Ok(mut g) = handle.state::<DesktopServerState>().server_port.lock() {
                        *g = addr.port();
                    }
                    // The booth window stays on the bundled app origin; the frontend
                    // reaches this server through the resolved API base URL.
                    std::thread::spawn(move || {
                        rt.block_on(std::future::pending::<()>());
                    });
                }
            }

            setup_default_global_hotkeys(&handle);
            start_display_watcher(handle.clone());
            let _ = setup_system_tray(&handle);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_desktop_info,
            list_monitors,
            get_display_topology,
            open_projection_displays,
            set_projection_window_fullscreen,
            close_projection_display,
            open_windows_settings,
            pick_local_folder,
            register_global_hotkeys,
        ])
        .run(tauri::generate_context!())
        .expect("error while running SelahCue desktop application");
}

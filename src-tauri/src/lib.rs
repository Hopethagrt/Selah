#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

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

struct DesktopServerState {
    base_url: Mutex<String>,
    server_port: Mutex<u16>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopMonitorInfo {
    pub index: usize,
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub scale_factor: f64,
    pub is_primary: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopInfoPayload {
    pub desktop: bool,
    pub platform: &'static str,
    pub server_url: String,
    pub server_port: u16,
    pub monitors: Vec<DesktopMonitorInfo>,
}

fn collect_monitors(app: &AppHandle) -> Vec<DesktopMonitorInfo> {
    let primary_pos = app
        .primary_monitor()
        .ok()
        .flatten()
        .map(|m| *m.position());
    let Ok(list) = app.available_monitors() else {
        return Vec::new();
    };
    list.into_iter()
        .enumerate()
        .map(|(index, m)| {
            let pos = *m.position();
            let size = *m.size();
            let is_primary = primary_pos
                .map(|p| p.x == pos.x && p.y == pos.y)
                .unwrap_or(index == 0);
            DesktopMonitorInfo {
                index,
                name: m
                    .name()
                    .map(|n| n.to_string())
                    .unwrap_or_else(|| format!("Display {}", index + 1)),
                x: pos.x,
                y: pos.y,
                width: size.width,
                height: size.height,
                scale_factor: m.scale_factor(),
                is_primary,
            }
        })
        .collect()
}

fn open_or_place_display_window(
    app: &AppHandle,
    label: &str,
    title: &str,
    route: &str,
    base_url: &str,
    monitor: Option<&DesktopMonitorInfo>,
    fullscreen_if_external: bool,
) -> Result<(), String> {
    let full_url = format!("{}{}", base_url.trim_end_matches('/'), route);
    let parsed_url: tauri::Url = full_url.parse().map_err(|e| format!("Invalid URL: {e}"))?;

    if let Some(existing) = app.get_webview_window(label) {
        if let Some(mon) = monitor {
            let _ = existing.set_fullscreen(false);
            let _ = existing.set_position(PhysicalPosition::new(mon.x, mon.y));
            let _ = existing.set_size(PhysicalSize::new(mon.width, mon.height));
            if fullscreen_if_external && !mon.is_primary {
                let _ = existing.set_fullscreen(true);
            }
        }
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(());
    }

    let mut builder = WebviewWindowBuilder::new(app, label, WebviewUrl::External(parsed_url))
        .title(title)
        .resizable(true);

    if let Some(mon) = monitor {
        if fullscreen_if_external && !mon.is_primary {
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
    DesktopInfoPayload {
        desktop: true,
        platform: std::env::consts::OS,
        server_url,
        server_port,
        monitors: collect_monitors(&app),
    }
}

#[tauri::command]
fn list_monitors(app: AppHandle) -> Vec<DesktopMonitorInfo> {
    collect_monitors(&app)
}

#[tauri::command]
fn open_projection_displays(
    app: AppHandle,
    state: State<'_, DesktopServerState>,
    target: String,
) -> Result<Vec<DesktopMonitorInfo>, String> {
    let base_url = state.base_url.lock().map(|g| g.clone()).unwrap_or_default();
    let monitors = collect_monitors(&app);

    let externals: Vec<&DesktopMonitorInfo> =
        monitors.iter().filter(|m| !m.is_primary).collect();
    let primary = monitors.iter().find(|m| m.is_primary).or_else(|| monitors.first());

    let audience_mon = externals.first().copied().or(primary);
    let stage_mon = externals.get(1).copied().or(externals.first().copied()).or(primary);

    match target.as_str() {
        "audience" => {
            open_or_place_display_window(
                &app,
                "audience",
                "SelahCue — Audience Display",
                "/audience",
                &base_url,
                audience_mon,
                true,
            )?;
        }
        "stage" => {
            open_or_place_display_window(
                &app,
                "stage",
                "SelahCue — Stage Monitor",
                "/stage",
                &base_url,
                stage_mon,
                externals.len() >= 2,
            )?;
        }
        _ => {
            open_or_place_display_window(
                &app,
                "audience",
                "SelahCue — Audience Display",
                "/audience",
                &base_url,
                audience_mon,
                true,
            )?;
            open_or_place_display_window(
                &app,
                "stage",
                "SelahCue — Stage Monitor",
                "/stage",
                &base_url,
                stage_mon,
                externals.len() >= 2,
            )?;
        }
    }

    Ok(monitors)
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
                let state = app.state::<DesktopServerState>();
                let _ = open_projection_displays(app.clone(), state, "both".to_string());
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
        .manage(DesktopServerState {
            base_url: Mutex::new("http://localhost:3000".to_string()),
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
                    if let Some(main_win) = handle.get_webview_window("main") {
                        if let Ok(parsed) = url.parse::<tauri::Url>() {
                            let _ = main_win.navigate(parsed);
                        }
                    }
                    // Keep tokio runtime alive in background thread
                    std::thread::spawn(move || {
                        rt.block_on(std::future::pending::<()>());
                    });
                }
            }

            setup_default_global_hotkeys(&handle);
            let _ = setup_system_tray(&handle);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_desktop_info,
            list_monitors,
            open_projection_displays,
            pick_local_folder,
            register_global_hotkeys,
        ])
        .run(tauri::generate_context!())
        .expect("error while running SelahCue desktop application");
}

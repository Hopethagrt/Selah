use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayModeInfo {
    pub width: u32,
    pub height: u32,
    pub refresh_rate_hz: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopMonitorInfo {
    pub id: String,
    pub index: usize,
    pub name: String,
    pub friendly_name: String,
    pub connector_type: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub refresh_rate_hz: u32,
    pub scale_factor: f64,
    pub orientation: String,
    pub aspect_ratio_label: String,
    pub is_primary: bool,
    pub is_mirrored: bool,
    pub available_modes: Vec<DisplayModeInfo>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayTopologyPayload {
    pub topology: String,
    pub monitors: Vec<DesktopMonitorInfo>,
}

pub fn compute_aspect_ratio_label(width: u32, height: u32) -> String {
    if width == 0 || height == 0 {
        return "—".to_string();
    }
    let ratio = f64::from(width) / f64::from(height);
    if (ratio - 16.0 / 9.0).abs() < 0.06 {
        "16:9".to_string()
    } else if (ratio - 16.0 / 10.0).abs() < 0.05 {
        "16:10".to_string()
    } else if (ratio - 4.0 / 3.0).abs() < 0.05 {
        "4:3".to_string()
    } else if (ratio - 5.0 / 4.0).abs() < 0.04 {
        "5:4".to_string()
    } else if (ratio - 21.0 / 9.0).abs() < 0.08 {
        "21:9".to_string()
    } else if (ratio - 32.0 / 9.0).abs() < 0.1 {
        "32:9".to_string()
    } else if (ratio - 3.0 / 2.0).abs() < 0.05 {
        "3:2".to_string()
    } else if (ratio - 9.0 / 16.0).abs() < 0.05 {
        "9:16".to_string()
    } else {
        fn gcd(a: u32, b: u32) -> u32 {
            if b == 0 {
                a
            } else {
                gcd(b, a % b)
            }
        }
        let d = gcd(width, height).max(1);
        let rw = width / d;
        let rh = height / d;
        if rw <= 32 && rh <= 32 {
            format!("{rw}:{rh}")
        } else {
            format!("{ratio:.2}:1")
        }
    }
}

pub fn infer_topology_from_monitors(monitors: &[DesktopMonitorInfo]) -> String {
    if monitors.len() <= 1 {
        return "single".to_string();
    }
    if monitors.iter().any(|m| m.is_mirrored) {
        return "mirrored".to_string();
    }
    "extended".to_string()
}

pub fn collect_fallback_monitors(app: &tauri::AppHandle) -> DisplayTopologyPayload {
    let primary_pos = app
        .primary_monitor()
        .ok()
        .flatten()
        .map(|m| *m.position());
    let Ok(list) = app.available_monitors() else {
        return DisplayTopologyPayload {
            topology: "single".to_string(),
            monitors: Vec::new(),
        };
    };

    let mut monitors: Vec<DesktopMonitorInfo> = list
        .into_iter()
        .enumerate()
        .map(|(index, m)| {
            let pos = *m.position();
            let size = *m.size();
            let is_primary = primary_pos
                .map(|p| p.x == pos.x && p.y == pos.y)
                .unwrap_or(index == 0);
            let raw_name = m
                .name()
                .map(|n| n.to_string())
                .unwrap_or_else(|| format!("Display {}", index + 1));
            let orientation = if size.height > size.width {
                "portrait".to_string()
            } else {
                "landscape".to_string()
            };
            DesktopMonitorInfo {
                id: format!("display-{}-{}-{}", index, pos.x, pos.y),
                index,
                name: raw_name.clone(),
                friendly_name: raw_name,
                connector_type: if is_primary {
                    "internal".to_string()
                } else {
                    "unknown".to_string()
                },
                x: pos.x,
                y: pos.y,
                width: size.width,
                height: size.height,
                refresh_rate_hz: 60,
                scale_factor: m.scale_factor(),
                orientation,
                aspect_ratio_label: compute_aspect_ratio_label(size.width, size.height),
                is_primary,
                is_mirrored: false,
                available_modes: vec![DisplayModeInfo {
                    width: size.width,
                    height: size.height,
                    refresh_rate_hz: 60,
                }],
            }
        })
        .collect();

    // Detect mirroring if distinct monitors share identical coordinates
    for i in 0..monitors.len() {
        for j in (i + 1)..monitors.len() {
            if monitors[i].x == monitors[j].x && monitors[i].y == monitors[j].y {
                monitors[i].is_mirrored = true;
                monitors[j].is_mirrored = true;
            }
        }
    }

    let topology = infer_topology_from_monitors(&monitors);
    DisplayTopologyPayload { topology, monitors }
}

#[cfg(target_os = "windows")]
mod win32 {
    use super::*;
    use std::collections::{BTreeSet, HashMap};
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::sync::OnceLock;
    use tauri::{AppHandle, Emitter};
    use windows_sys::Win32::Devices::Display::{
        DisplayConfigGetDeviceInfo, GetDisplayConfigBufferSizes, QueryDisplayConfig,
        DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME, DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME,
        DISPLAYCONFIG_DEVICE_INFO_HEADER, DISPLAYCONFIG_MODE_INFO,
        DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DISPLAYPORT_EMBEDDED,
        DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DISPLAYPORT_EXTERNAL,
        DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DVI, DISPLAYCONFIG_OUTPUT_TECHNOLOGY_HD15,
        DISPLAYCONFIG_OUTPUT_TECHNOLOGY_HDMI, DISPLAYCONFIG_OUTPUT_TECHNOLOGY_INTERNAL,
        DISPLAYCONFIG_OUTPUT_TECHNOLOGY_MIRACAST, DISPLAYCONFIG_OUTPUT_TECHNOLOGY_UDI_EXTERNAL,
        DISPLAYCONFIG_PATH_INFO, DISPLAYCONFIG_SOURCE_DEVICE_NAME,
        DISPLAYCONFIG_TARGET_DEVICE_NAME, DISPLAYCONFIG_TOPOLOGY_CLONE,
        DISPLAYCONFIG_TOPOLOGY_EXTEND, DISPLAYCONFIG_TOPOLOGY_ID, QDC_DATABASE_CURRENT,
        QDC_ONLY_ACTIVE_PATHS,
    };
    use windows_sys::Win32::Foundation::{BOOL, ERROR_SUCCESS, HWND, LPARAM, LRESULT, RECT, WPARAM};
    use windows_sys::Win32::Graphics::Gdi::{
        EnumDisplayMonitors, EnumDisplaySettingsW, GetMonitorInfoW, DEVMODEW, DMDO_180, DMDO_270,
        DMDO_90, ENUM_CURRENT_SETTINGS, HDC, HMONITOR, MONITORINFOEXW,
    };
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, RegisterClassW,
        TranslateMessage, HWND_MESSAGE, MSG, SW_SHOWNORMAL, WM_DISPLAYCHANGE, WNDCLASSW,
    };

    const MONITORINFOF_PRIMARY: u32 = 1;
    static WATCH_APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();

    fn utf16_slice_to_string(buf: &[u16]) -> String {
        let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        String::from_utf16_lossy(&buf[..len]).trim().to_string()
    }

    fn to_wide_null(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    }

    fn map_connector_type(tech: i32, device_path: &str) -> String {
        let lower_path = device_path.to_lowercase();
        if tech == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_HDMI {
            "hdmi".to_string()
        } else if tech == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DISPLAYPORT_EXTERNAL
            || tech == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DISPLAYPORT_EMBEDDED
            || tech == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_UDI_EXTERNAL
        {
            if lower_path.contains("usb") || lower_path.contains("typec") {
                "usbc".to_string()
            } else {
                "displayport".to_string()
            }
        } else if tech == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_HD15 {
            "vga".to_string()
        } else if tech == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DVI {
            "dvi".to_string()
        } else if tech == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_INTERNAL {
            "internal".to_string()
        } else if tech == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_MIRACAST {
            "wireless".to_string()
        } else if lower_path.contains("miracast") || lower_path.contains("wireless") {
            "wireless".to_string()
        } else {
            "unknown".to_string()
        }
    }

    struct PathMeta {
        friendly_name: String,
        connector_type: String,
        target_id: String,
    }

    fn query_ccd_metadata() -> (HashMap<String, Vec<PathMeta>>, Option<String>) {
        let mut by_gdi: HashMap<String, Vec<PathMeta>> = HashMap::new();
        let mut topology_label: Option<String> = None;

        unsafe {
            // 1. Read database topology (Clone / Extend) without modifying anything
            let mut db_paths = 0u32;
            let mut db_modes = 0u32;
            if GetDisplayConfigBufferSizes(QDC_DATABASE_CURRENT, &mut db_paths, &mut db_modes)
                == ERROR_SUCCESS
            {
                let mut paths = vec![std::mem::zeroed::<DISPLAYCONFIG_PATH_INFO>(); db_paths as usize];
                let mut modes = vec![std::mem::zeroed::<DISPLAYCONFIG_MODE_INFO>(); db_modes as usize];
                let mut topo_id: DISPLAYCONFIG_TOPOLOGY_ID = 0;
                if QueryDisplayConfig(
                    QDC_DATABASE_CURRENT,
                    &mut db_paths,
                    paths.as_mut_ptr(),
                    &mut db_modes,
                    modes.as_mut_ptr(),
                    &mut topo_id,
                ) == ERROR_SUCCESS
                {
                    if topo_id == DISPLAYCONFIG_TOPOLOGY_CLONE {
                        topology_label = Some("mirrored".to_string());
                    } else if topo_id == DISPLAYCONFIG_TOPOLOGY_EXTEND {
                        topology_label = Some("extended".to_string());
                    }
                }
            }

            // 2. Read active display paths for connector type & friendly monitor name
            let mut path_count = 0u32;
            let mut mode_count = 0u32;
            if GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &mut path_count, &mut mode_count)
                != ERROR_SUCCESS
            {
                return (by_gdi, topology_label);
            }
            let mut paths = vec![std::mem::zeroed::<DISPLAYCONFIG_PATH_INFO>(); path_count as usize];
            let mut modes = vec![std::mem::zeroed::<DISPLAYCONFIG_MODE_INFO>(); mode_count as usize];
            if QueryDisplayConfig(
                QDC_ONLY_ACTIVE_PATHS,
                &mut path_count,
                paths.as_mut_ptr(),
                &mut mode_count,
                modes.as_mut_ptr(),
                std::ptr::null_mut(),
            ) != ERROR_SUCCESS
            {
                return (by_gdi, topology_label);
            }

            for path in paths.iter().take(path_count as usize) {
                let mut src_name = DISPLAYCONFIG_SOURCE_DEVICE_NAME {
                    header: DISPLAYCONFIG_DEVICE_INFO_HEADER {
                        r#type: DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME,
                        size: std::mem::size_of::<DISPLAYCONFIG_SOURCE_DEVICE_NAME>() as u32,
                        adapterId: path.sourceInfo.adapterId,
                        id: path.sourceInfo.id,
                    },
                    viewGdiDeviceName: [0; 32],
                };
                if DisplayConfigGetDeviceInfo(&mut src_name.header) != ERROR_SUCCESS as i32 {
                    continue;
                }
                let gdi_name = utf16_slice_to_string(&src_name.viewGdiDeviceName);
                if gdi_name.is_empty() {
                    continue;
                }

                let mut tgt_name = DISPLAYCONFIG_TARGET_DEVICE_NAME {
                    header: DISPLAYCONFIG_DEVICE_INFO_HEADER {
                        r#type: DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME,
                        size: std::mem::size_of::<DISPLAYCONFIG_TARGET_DEVICE_NAME>() as u32,
                        adapterId: path.targetInfo.adapterId,
                        id: path.targetInfo.id,
                    },
                    flags: std::mem::zeroed(),
                    outputTechnology: 0,
                    edidManufactureId: 0,
                    edidProductCodeId: 0,
                    connectorInstance: 0,
                    monitorFriendlyDeviceName: [0; 64],
                    monitorDevicePath: [0; 128],
                };

                let (friendly, connector, target_id) =
                    if DisplayConfigGetDeviceInfo(&mut tgt_name.header) == ERROR_SUCCESS as i32 {
                        let friendly_str = utf16_slice_to_string(&tgt_name.monitorFriendlyDeviceName);
                        let path_str = utf16_slice_to_string(&tgt_name.monitorDevicePath);
                        let tech = if tgt_name.outputTechnology != 0 {
                            tgt_name.outputTechnology
                        } else {
                            path.targetInfo.outputTechnology
                        };
                        (
                            friendly_str,
                            map_connector_type(tech, &path_str),
                            if path_str.is_empty() {
                                format!("{gdi_name}-{}", path.targetInfo.id)
                            } else {
                                path_str
                            },
                        )
                    } else {
                        (
                            String::new(),
                            map_connector_type(path.targetInfo.outputTechnology, ""),
                            format!("{gdi_name}-{}", path.targetInfo.id),
                        )
                    };

                by_gdi.entry(gdi_name).or_default().push(PathMeta {
                    friendly_name: friendly,
                    connector_type: connector,
                    target_id,
                });
            }
        }

        (by_gdi, topology_label)
    }

    fn query_devmode_and_modes(device_name_w: &[u16]) -> (u32, u32, u32, String, Vec<DisplayModeInfo>) {
        let mut width = 0u32;
        let mut height = 0u32;
        let mut hz = 60u32;
        let mut orientation = "landscape".to_string();
        let mut seen = BTreeSet::new();
        let mut modes = Vec::new();

        unsafe {
            let mut dm: DEVMODEW = std::mem::zeroed();
            dm.dmSize = std::mem::size_of::<DEVMODEW>() as u16;
            if EnumDisplaySettingsW(device_name_w.as_ptr(), ENUM_CURRENT_SETTINGS, &mut dm) != 0 {
                width = dm.dmPelsWidth;
                height = dm.dmPelsHeight;
                if dm.dmDisplayFrequency > 0 {
                    hz = dm.dmDisplayFrequency;
                }
                let raw_orient = dm.Anonymous1.Anonymous2.dmDisplayOrientation;
                orientation = match raw_orient {
                    DMDO_90 => "portrait".to_string(),
                    DMDO_180 => "landscape-flipped".to_string(),
                    DMDO_270 => "portrait-flipped".to_string(),
                    _ => {
                        if height > width {
                            "portrait".to_string()
                        } else {
                            "landscape".to_string()
                        }
                    }
                };
            }

            // Collect deduplicated supported modes (prioritise standard presentation resolutions)
            let mut idx = 0u32;
            while idx < 512 {
                let mut m: DEVMODEW = std::mem::zeroed();
                m.dmSize = std::mem::size_of::<DEVMODEW>() as u16;
                if EnumDisplaySettingsW(device_name_w.as_ptr(), idx, &mut m) == 0 {
                    break;
                }
                idx += 1;
                if m.dmPelsWidth >= 800 && m.dmPelsHeight >= 600 {
                    let rate = if m.dmDisplayFrequency > 0 {
                        m.dmDisplayFrequency
                    } else {
                        60
                    };
                    if seen.insert((m.dmPelsWidth, m.dmPelsHeight, rate)) {
                        modes.push(DisplayModeInfo {
                            width: m.dmPelsWidth,
                            height: m.dmPelsHeight,
                            refresh_rate_hz: rate,
                        });
                    }
                }
            }
        }

        modes.sort_by(|a, b| {
            (b.width * b.height, b.refresh_rate_hz).cmp(&(a.width * a.height, a.refresh_rate_hz))
        });
        modes.truncate(16);

        (width, height, hz, orientation, modes)
    }

    unsafe extern "system" fn enum_monitor_cb(
        hmon: HMONITOR,
        _hdc: HDC,
        _rect: *mut RECT,
        data: LPARAM,
    ) -> BOOL {
        let out = &mut *(data as *mut Vec<(HMONITOR, MONITORINFOEXW)>);
        let mut info: MONITORINFOEXW = std::mem::zeroed();
        info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
        if GetMonitorInfoW(hmon, &mut info.monitorInfo) != 0 {
            out.push((hmon, info));
        }
        1
    }

    pub fn collect_windows_displays() -> DisplayTopologyPayload {
        let (ccd_map, db_topology) = query_ccd_metadata();
        let mut raw_monitors: Vec<(HMONITOR, MONITORINFOEXW)> = Vec::new();
        unsafe {
            EnumDisplayMonitors(
                std::ptr::null_mut(),
                std::ptr::null(),
                Some(enum_monitor_cb),
                &mut raw_monitors as *mut _ as LPARAM,
            );
        }

        let mut monitors = Vec::with_capacity(raw_monitors.len());
        for (index, (hmon, info)) in raw_monitors.into_iter().enumerate() {
            let gdi_name = utf16_slice_to_string(&info.szDevice);
            let gdi_wide = to_wide_null(&gdi_name);
            let rc = info.monitorInfo.rcMonitor;
            let bounds_w = (rc.right - rc.left).max(0) as u32;
            let bounds_h = (rc.bottom - rc.top).max(0) as u32;
            let is_primary = (info.monitorInfo.dwFlags & MONITORINFOF_PRIMARY) != 0;

            let (mode_w, mode_h, hz, orientation, available_modes) =
                query_devmode_and_modes(&gdi_wide);
            let width = if mode_w > 0 { mode_w } else { bounds_w };
            let height = if mode_h > 0 { mode_h } else { bounds_h };

            let mut dpi_x = 96u32;
            let mut dpi_y = 96u32;
            unsafe {
                let _ = GetDpiForMonitor(hmon, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y);
            }
            let scale_factor = (f64::from(dpi_x.max(72)) / 96.0 * 100.0).round() / 100.0;

            let metas = ccd_map.get(&gdi_name);
            let is_mirrored_gdi = metas.map(|v| v.len() > 1).unwrap_or(false)
                || db_topology.as_deref() == Some("mirrored");
            let primary_meta = metas.and_then(|v| v.first());

            let connector_type = primary_meta
                .map(|m| m.connector_type.clone())
                .unwrap_or_else(|| {
                    if is_primary {
                        "internal".to_string()
                    } else {
                        "unknown".to_string()
                    }
                });

            let friendly_name = primary_meta
                .map(|m| m.friendly_name.clone())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| {
                    if is_primary {
                        format!("Primary Display ({})", index + 1)
                    } else {
                        format!("External Display {}", index + 1)
                    }
                });

            let id = primary_meta
                .map(|m| m.target_id.clone())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| gdi_name.clone());

            monitors.push(DesktopMonitorInfo {
                id,
                index,
                name: if gdi_name.is_empty() {
                    format!("Display {}", index + 1)
                } else {
                    gdi_name
                },
                friendly_name,
                connector_type,
                x: rc.left,
                y: rc.top,
                width,
                height,
                refresh_rate_hz: hz,
                scale_factor,
                orientation,
                aspect_ratio_label: compute_aspect_ratio_label(width, height),
                is_primary,
                is_mirrored: is_mirrored_gdi,
                available_modes,
            });
        }

        let topology = if monitors.len() <= 1 {
            "single".to_string()
        } else if let Some(t) = db_topology {
            t
        } else {
            infer_topology_from_monitors(&monitors)
        };

        DisplayTopologyPayload { topology, monitors }
    }

    unsafe extern "system" fn wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if msg == WM_DISPLAYCHANGE {
            if let Some(app) = WATCH_APP_HANDLE.get() {
                let payload = collect_windows_displays();
                let _ = app.emit("selahcue://displays-changed", payload);
            }
            return 0;
        }
        DefWindowProcW(hwnd, msg, wparam, lparam)
    }

    pub fn start_display_change_listener(app: AppHandle) {
        let _ = WATCH_APP_HANDLE.set(app);
        std::thread::spawn(|| unsafe {
            let class_name = to_wide_null("SelahCueDisplayWatcherClass");
            let hinstance = GetModuleHandleW(std::ptr::null());
            let wc = WNDCLASSW {
                style: 0,
                lpfnWndProc: Some(wnd_proc),
                cbClsExtra: 0,
                cbWndExtra: 0,
                hInstance: hinstance,
                hIcon: std::ptr::null_mut(),
                hCursor: std::ptr::null_mut(),
                hbrBackground: std::ptr::null_mut(),
                lpszMenuName: std::ptr::null(),
                lpszClassName: class_name.as_ptr(),
            };
            RegisterClassW(&wc);
            let hwnd = CreateWindowExW(
                0,
                class_name.as_ptr(),
                class_name.as_ptr(),
                0,
                0,
                0,
                0,
                0,
                HWND_MESSAGE,
                std::ptr::null_mut(),
                hinstance,
                std::ptr::null(),
            );
            if hwnd.is_null() {
                return;
            }
            let mut msg: MSG = std::mem::zeroed();
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        });
    }

    pub fn open_ms_settings(uri: &str) -> Result<(), String> {
        let verb = to_wide_null("open");
        let target = to_wide_null(uri);
        let res = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                verb.as_ptr(),
                target.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL,
            )
        };
        if (res as isize) <= 32 {
            Err(format!("Unable to open Windows settings ({uri})."))
        } else {
            Ok(())
        }
    }
}

pub fn collect_displays(app: &tauri::AppHandle) -> DisplayTopologyPayload {
    #[cfg(target_os = "windows")]
    {
        let payload = win32::collect_windows_displays();
        if !payload.monitors.is_empty() {
            return payload;
        }
    }
    collect_fallback_monitors(app)
}

pub fn start_display_watcher(app: tauri::AppHandle) {
    #[cfg(target_os = "windows")]
    {
        win32::start_display_change_listener(app.clone());
    }
    #[cfg(not(target_os = "windows"))]
    {
        use tauri::Emitter;
        std::thread::spawn(move || {
            let mut last_sig = String::new();
            loop {
                std::thread::sleep(std::time::Duration::from_secs(3));
                let payload = collect_displays(&app);
                let sig = serde_json::to_string(&payload.monitors).unwrap_or_default();
                if !last_sig.is_empty() && sig != last_sig {
                    let _ = app.emit("selahcue://displays-changed", &payload);
                }
                last_sig = sig;
            }
        });
    }
}

pub fn open_system_settings(section: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let uri = match section {
            "cast" | "wireless" => "ms-settings:connecteddevices",
            _ => "ms-settings:display",
        };
        return win32::open_ms_settings(uri);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = section;
        Err("System display settings launcher is only available on Windows desktop.".to_string())
    }
}

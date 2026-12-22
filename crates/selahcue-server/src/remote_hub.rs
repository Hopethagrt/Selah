use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        ConnectInfo, Query, State,
    },
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};
use rand::Rng;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use subtle::ConstantTimeEq;
use tokio::sync::mpsc;

const PIN_ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const DEFAULT_PAIR_TTL_MS: i64 = 30 * 60 * 1000;

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn generate_pair_pin() -> String {
    let mut rng = rand::thread_rng();
    (0..6)
        .map(|_| PIN_ALPHABET[rng.gen_range(0..PIN_ALPHABET.len())] as char)
        .collect()
}

fn generate_secure_token(bytes_len: usize) -> String {
    let mut rng = rand::thread_rng();
    let mut out = String::with_capacity(bytes_len * 2);
    for _ in 0..bytes_len {
        let b: u8 = rng.gen();
        out.push_str(&format!("{:02x}", b));
    }
    out
}

fn constant_time_eq_str(a: &str, b: &str) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.as_bytes().ct_eq(b.as_bytes()).into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteNetworkAddress {
    pub interface_name: String,
    pub address: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteNetworkInfo {
    pub port: u16,
    pub preferred_origin: String,
    pub lan_addresses: Vec<RemoteNetworkAddress>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteDeviceRecord {
    pub id: String,
    pub name: String,
    pub device_type: String,
    pub user_agent: String,
    pub ip_address: String,
    pub status: String,
    pub permission: String,
    pub online: bool,
    pub paired_at: i64,
    pub last_seen_at: i64,
}

struct InternalDevice {
    record: RemoteDeviceRecord,
    token: String,
    tx: Option<mpsc::UnboundedSender<String>>,
}

struct RemoteHostSession {
    host_id: String,
    host_token: String,
    pair_token: String,
    pair_pin: String,
    pair_expires_at: i64,
    require_approval: bool,
    default_permission: String,
    host_tx: Option<mpsc::UnboundedSender<String>>,
    host_online: bool,
    latest_state: Option<Value>,
    devices: HashMap<String, InternalDevice>,
    device_token_index: HashMap<String, String>,
}

struct HubInner {
    hosts: HashMap<String, RemoteHostSession>,
    primary_host_id: Option<String>,
    limited_restricted: HashSet<String>,
    port: u16,
}

#[derive(Clone)]
pub struct RemoteControlHub {
    inner: Arc<Mutex<HubInner>>,
}

impl RemoteControlHub {
    pub fn new(port: u16) -> Self {
        let limited_restricted = [
            "output:mode",
            "output:toggle_hide",
            "service:play",
            "service:pause",
            "service:end",
            "queue:reorder",
            "queue:remove",
        ]
        .into_iter()
        .map(String::from)
        .collect();

        Self {
            inner: Arc::new(Mutex::new(HubInner {
                hosts: HashMap::new(),
                primary_host_id: None,
                limited_restricted,
                port,
            })),
        }
    }

    pub fn set_port(&self, port: u16) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.port = port;
        }
    }
}

fn snapshot_host(session: &RemoteHostSession) -> Value {
    let mut devices: Vec<RemoteDeviceRecord> = session
        .devices
        .values()
        .map(|d| d.record.clone())
        .collect();
    devices.sort_by(|a, b| b.paired_at.cmp(&a.paired_at));
    json!({
        "hostId": session.host_id,
        "pairToken": session.pair_token,
        "pairPin": session.pair_pin,
        "pairExpiresAt": session.pair_expires_at,
        "requireApproval": session.require_approval,
        "defaultPermission": session.default_permission,
        "hostOnline": session.host_online,
        "devices": devices,
    })
}

fn send_json(tx: &Option<mpsc::UnboundedSender<String>>, val: &Value) {
    if let Some(sender) = tx {
        let _ = sender.send(val.to_string());
    }
}

fn notify_host_devices(session: &RemoteHostSession) {
    let mut payload = snapshot_host(session);
    if let Some(obj) = payload.as_object_mut() {
        obj.insert("type".to_string(), json!("host:devices"));
    }
    send_json(&session.host_tx, &payload);
}

fn extract_bearer(headers: &HeaderMap) -> Option<String> {
    let raw = headers.get("authorization")?.to_str().ok()?;
    raw.strip_prefix("Bearer ").map(|s| s.trim().to_string())
}

fn detect_device_kind(ua: &str, requested: Option<&str>) -> String {
    if let Some(r) = requested {
        if matches!(r, "iphone" | "android" | "tablet" | "browser") {
            return r.to_string();
        }
    }
    let lower = ua.to_lowercase();
    if lower.contains("ipad")
        || (lower.contains("android") && !lower.contains("mobile"))
        || lower.contains("tablet")
    {
        "tablet".into()
    } else if lower.contains("iphone") || lower.contains("ipod") {
        "iphone".into()
    } else if lower.contains("android") {
        "android".into()
    } else {
        "browser".into()
    }
}

fn sanitize_device_name(raw: Option<&str>, kind: &str) -> String {
    let cleaned = raw
        .map(|s| s.split_whitespace().collect::<Vec<_>>().join(" "))
        .unwrap_or_default();
    if !cleaned.is_empty() {
        return cleaned.chars().take(48).collect();
    }
    match kind {
        "iphone" => "iPhone Remote".into(),
        "android" => "Android Remote".into(),
        "tablet" => "Tablet Remote".into(),
        _ => "Mobile Browser".into(),
    }
}

fn is_private_lan_ipv4(ip: &str) -> bool {
    if ip.starts_with("192.168.") || ip.starts_with("10.") {
        return true;
    }
    if let Some(rest) = ip.strip_prefix("172.") {
        if let Some(second) = rest.split('.').next().and_then(|s| s.parse::<u8>().ok()) {
            return (16..=31).contains(&second);
        }
    }
    false
}

pub async fn network_info(
    State(hub): State<RemoteControlHub>,
    headers: HeaderMap,
) -> Json<RemoteNetworkInfo> {
    let port = hub.inner.lock().map(|g| g.port).unwrap_or(3000);
    let mut lan_addresses: Vec<RemoteNetworkAddress> = Vec::new();
    if let Ok(ifaces) = local_ip_address::list_afinet_netifas() {
        for (name, ip) in ifaces {
            if let std::net::IpAddr::V4(v4) = ip {
                let s = v4.to_string();
                if !v4.is_loopback() && !s.starts_with("169.254.") {
                    lan_addresses.push(RemoteNetworkAddress {
                        interface_name: name,
                        address: s.clone(),
                        url: format!("http://{s}:{port}"),
                    });
                }
            }
        }
    }
    lan_addresses.sort_by_key(|a| {
        let lan_rank = if is_private_lan_ipv4(&a.address) { 0 } else { 1 };
        let pref_rank = if a.address.starts_with("192.168.") {
            0
        } else if a.address.starts_with("10.") {
            1
        } else {
            2
        };
        (lan_rank, pref_rank)
    });

    let host_header = headers
        .get("host")
        .and_then(|v| v.to_str().ok())
        .map(String::from)
        .unwrap_or_else(|| format!("localhost:{port}"));
    let proto = headers
        .get("x-forwarded-proto")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("http");

    Json(RemoteNetworkInfo {
        port,
        preferred_origin: format!("{proto}://{host_header}"),
        lan_addresses,
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapBody {
    host_id: Option<String>,
    host_token: Option<String>,
}

pub async fn host_bootstrap(
    State(hub): State<RemoteControlHub>,
    Json(body): Json<BootstrapBody>,
) -> Json<Value> {
    let mut guard = hub.inner.lock().unwrap();
    if let (Some(req_id), Some(req_tok)) = (
        body.host_id.as_deref().map(str::trim),
        body.host_token.as_deref().map(str::trim),
    ) {
        if let Some(existing) = guard.hosts.get_mut(req_id) {
            if !req_tok.is_empty() && constant_time_eq_str(&existing.host_token, req_tok) {
                if existing.pair_expires_at < now_ms() {
                    existing.pair_token = generate_secure_token(16);
                    existing.pair_pin = generate_pair_pin();
                    existing.pair_expires_at = now_ms() + DEFAULT_PAIR_TTL_MS;
                }
                let mut snap = snapshot_host(existing);
                let host_tok = existing.host_token.clone();
                let host_id = existing.host_id.clone();
                guard.primary_host_id = Some(host_id);
                snap.as_object_mut()
                    .unwrap()
                    .insert("hostToken".into(), json!(host_tok));
                return Json(snap);
            }
        }
    }

    let host_id = format!("booth-{}", generate_secure_token(4));
    let host_token = generate_secure_token(24);
    let session = RemoteHostSession {
        host_id: host_id.clone(),
        host_token: host_token.clone(),
        pair_token: generate_secure_token(16),
        pair_pin: generate_pair_pin(),
        pair_expires_at: now_ms() + DEFAULT_PAIR_TTL_MS,
        require_approval: true,
        default_permission: "full".into(),
        host_tx: None,
        host_online: false,
        latest_state: None,
        devices: HashMap::new(),
        device_token_index: HashMap::new(),
    };
    let mut snap = snapshot_host(&session);
    snap.as_object_mut()
        .unwrap()
        .insert("hostToken".into(), json!(host_token));
    guard.hosts.insert(host_id.clone(), session);
    guard.primary_host_id = Some(host_id);
    Json(snap)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostActionBody {
    host_id: Option<String>,
    require_approval: Option<bool>,
    default_permission: Option<String>,
    device_id: Option<String>,
    permission: Option<String>,
}

fn with_authed_host<F>(
    hub: &RemoteControlHub,
    headers: &HeaderMap,
    host_id: Option<&str>,
    f: F,
) -> Result<Value, (StatusCode, Json<Value>)>
where
    F: FnOnce(&mut RemoteHostSession) -> Result<Value, (StatusCode, Json<Value>)>,
{
    let bearer = extract_bearer(headers).ok_or_else(|| {
        (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Unauthorized desktop booth session." })),
        )
    })?;
    let hid = host_id.unwrap_or("").trim();
    let mut guard = hub.inner.lock().unwrap();
    let Some(session) = guard.hosts.get_mut(hid) else {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Unauthorized desktop booth session." })),
        ));
    };
    if !constant_time_eq_str(&session.host_token, &bearer) {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Unauthorized desktop booth session." })),
        ));
    }
    f(session)
}

pub async fn host_rotate(
    State(hub): State<RemoteControlHub>,
    headers: HeaderMap,
    Json(body): Json<HostActionBody>,
) -> impl IntoResponse {
    with_authed_host(&hub, &headers, body.host_id.as_deref(), |session| {
        session.pair_token = generate_secure_token(16);
        session.pair_pin = generate_pair_pin();
        session.pair_expires_at = now_ms() + DEFAULT_PAIR_TTL_MS;
        notify_host_devices(session);
        Ok(snapshot_host(session))
    })
    .map(Json)
}

pub async fn host_settings(
    State(hub): State<RemoteControlHub>,
    headers: HeaderMap,
    Json(body): Json<HostActionBody>,
) -> impl IntoResponse {
    with_authed_host(&hub, &headers, body.host_id.as_deref(), |session| {
        if let Some(req_app) = body.require_approval {
            session.require_approval = req_app;
        }
        if let Some(def_perm) = body.default_permission.as_deref() {
            if def_perm == "full" || def_perm == "limited" {
                session.default_permission = def_perm.to_string();
            }
        }
        notify_host_devices(session);
        Ok(snapshot_host(session))
    })
    .map(Json)
}

pub async fn host_approve(
    State(hub): State<RemoteControlHub>,
    headers: HeaderMap,
    Json(body): Json<HostActionBody>,
) -> impl IntoResponse {
    with_authed_host(&hub, &headers, body.host_id.as_deref(), |session| {
        let dev_id = body.device_id.clone().unwrap_or_default();
        let default_perm = session.default_permission.clone();
        let host_online = session.host_online;
        let latest_state = session.latest_state.clone();
        let Some(dev) = session.devices.get_mut(&dev_id) else {
            return Err((
                StatusCode::NOT_FOUND,
                Json(json!({ "error": "Device request not found." })),
            ));
        };
        let perm = match body.permission.as_deref() {
            Some("limited") => "limited".to_string(),
            Some("full") => "full".to_string(),
            _ => default_perm,
        };
        dev.record.status = "approved".into();
        dev.record.permission = perm.clone();
        dev.record.last_seen_at = now_ms();
        send_json(
            &dev.tx,
            &json!({
                "type": "auth:status",
                "status": "approved",
                "permission": perm,
                "deviceId": dev.record.id,
                "deviceName": dev.record.name,
                "hostOnline": host_online,
            }),
        );
        if let Some(state) = latest_state {
            send_json(&dev.tx, &json!({ "type": "state:sync", "state": state }));
        }
        notify_host_devices(session);
        Ok(snapshot_host(session))
    })
    .map(Json)
}

pub async fn host_reject(
    State(hub): State<RemoteControlHub>,
    headers: HeaderMap,
    Json(body): Json<HostActionBody>,
) -> impl IntoResponse {
    with_authed_host(&hub, &headers, body.host_id.as_deref(), |session| {
        let dev_id = body.device_id.clone().unwrap_or_default();
        let Some(dev) = session.devices.remove(&dev_id) else {
            return Err((
                StatusCode::NOT_FOUND,
                Json(json!({ "error": "Device not found." })),
            ));
        };
        session.device_token_index.remove(&dev.token);
        send_json(
            &dev.tx,
            &json!({
                "type": "auth:status",
                "status": "rejected",
                "reason": "Connection request was declined by the Desktop Booth operator."
            }),
        );
        notify_host_devices(session);
        Ok(snapshot_host(session))
    })
    .map(Json)
}

pub async fn host_permission(
    State(hub): State<RemoteControlHub>,
    headers: HeaderMap,
    Json(body): Json<HostActionBody>,
) -> impl IntoResponse {
    with_authed_host(&hub, &headers, body.host_id.as_deref(), |session| {
        let dev_id = body.device_id.clone().unwrap_or_default();
        let host_online = session.host_online;
        let perm = if body.permission.as_deref() == Some("limited") {
            "limited".to_string()
        } else {
            "full".to_string()
        };
        let Some(dev) = session.devices.get_mut(&dev_id) else {
            return Err((
                StatusCode::NOT_FOUND,
                Json(json!({ "error": "Device not found." })),
            ));
        };
        dev.record.permission = perm.clone();
        send_json(
            &dev.tx,
            &json!({
                "type": "auth:status",
                "status": dev.record.status,
                "permission": perm,
                "deviceId": dev.record.id,
                "deviceName": dev.record.name,
                "hostOnline": host_online,
            }),
        );
        notify_host_devices(session);
        Ok(snapshot_host(session))
    })
    .map(Json)
}

pub async fn host_disconnect(
    State(hub): State<RemoteControlHub>,
    headers: HeaderMap,
    Json(body): Json<HostActionBody>,
) -> impl IntoResponse {
    with_authed_host(&hub, &headers, body.host_id.as_deref(), |session| {
        let dev_id = body.device_id.clone().unwrap_or_default();
        let Some(dev) = session.devices.remove(&dev_id) else {
            return Err((
                StatusCode::NOT_FOUND,
                Json(json!({ "error": "Device not found." })),
            ));
        };
        session.device_token_index.remove(&dev.token);
        send_json(
            &dev.tx,
            &json!({
                "type": "auth:status",
                "status": "disconnected",
                "reason": "Disconnected by Desktop Booth operator."
            }),
        );
        notify_host_devices(session);
        Ok(snapshot_host(session))
    })
    .map(Json)
}

pub async fn host_revoke_all(
    State(hub): State<RemoteControlHub>,
    headers: HeaderMap,
    Json(body): Json<HostActionBody>,
) -> impl IntoResponse {
    with_authed_host(&hub, &headers, body.host_id.as_deref(), |session| {
        for dev in session.devices.values() {
            send_json(
                &dev.tx,
                &json!({
                    "type": "auth:status",
                    "status": "disconnected",
                    "reason": "All remote sessions were revoked by the Desktop Booth operator."
                }),
            );
        }
        session.devices.clear();
        session.device_token_index.clear();
        session.pair_token = generate_secure_token(16);
        session.pair_pin = generate_pair_pin();
        session.pair_expires_at = now_ms() + DEFAULT_PAIR_TTL_MS;
        notify_host_devices(session);
        Ok(snapshot_host(session))
    })
    .map(Json)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairBody {
    pair_token: Option<String>,
    pin: Option<String>,
    device_name: Option<String>,
    device_type: Option<String>,
}

pub async fn remote_pair(
    State(hub): State<RemoteControlHub>,
    headers: HeaderMap,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Json(body): Json<PairBody>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let credential = body
        .pair_token
        .as_deref()
        .or(body.pin.as_deref())
        .unwrap_or("")
        .trim()
        .to_string();
    if credential.is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Pairing code or QR token is required." })),
        ));
    }

    let now = now_ms();
    let mut guard = hub.inner.lock().unwrap();
    let target_host_id = guard
        .hosts
        .values()
        .find(|s| {
            s.pair_expires_at >= now
                && (constant_time_eq_str(&s.pair_token, &credential)
                    || constant_time_eq_str(&s.pair_pin, &credential.to_uppercase()))
        })
        .map(|s| s.host_id.clone());

    let Some(hid) = target_host_id else {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(json!({
                "error": "Invalid or expired pairing code. Scan the current QR code on the Desktop Booth."
            })),
        ));
    };

    let ua = headers
        .get("user-agent")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let kind = detect_device_kind(&ua, body.device_type.as_deref());
    let name = sanitize_device_name(body.device_name.as_deref(), &kind);
    let device_id = format!("dev-{}", generate_secure_token(5));
    let device_token = generate_secure_token(24);
    let session = guard.hosts.get_mut(&hid).unwrap();
    let status = if session.require_approval {
        "pending".to_string()
    } else {
        "approved".to_string()
    };

    let record = RemoteDeviceRecord {
        id: device_id.clone(),
        name: name.clone(),
        device_type: kind,
        user_agent: ua.chars().take(120).collect(),
        ip_address: addr.ip().to_string(),
        status: status.clone(),
        permission: session.default_permission.clone(),
        online: false,
        paired_at: now,
        last_seen_at: now,
    };

    session.devices.insert(
        device_id.clone(),
        InternalDevice {
            record: record.clone(),
            token: device_token.clone(),
            tx: None,
        },
    );
    session
        .device_token_index
        .insert(device_token.clone(), device_id.clone());
    notify_host_devices(session);

    Ok(Json(json!({
        "hostId": session.host_id,
        "deviceId": record.id,
        "deviceName": record.name,
        "deviceToken": device_token,
        "status": record.status,
        "permission": record.permission,
        "hostOnline": session.host_online,
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceStatusQuery {
    host_id: Option<String>,
}

pub async fn device_status(
    State(hub): State<RemoteControlHub>,
    headers: HeaderMap,
    Query(query): Query<DeviceStatusQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let token = extract_bearer(&headers).unwrap_or_default();
    let guard = hub.inner.lock().unwrap();
    let hid = query
        .host_id
        .as_deref()
        .filter(|s| !s.is_empty())
        .or(guard.primary_host_id.as_deref())
        .unwrap_or("");
    let Some(session) = guard.hosts.get(hid) else {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Unauthorized or expired remote session." })),
        ));
    };
    let Some(dev_id) = session.device_token_index.get(&token) else {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Unauthorized or expired remote session." })),
        ));
    };
    let Some(dev) = session.devices.get(dev_id) else {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Session is no longer active." })),
        ));
    };
    if dev.record.status == "rejected" || dev.record.status == "disconnected" {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Session is no longer active." })),
        ));
    }
    Ok(Json(json!({
        "hostId": session.host_id,
        "deviceId": dev.record.id,
        "deviceName": dev.record.name,
        "status": dev.record.status,
        "permission": dev.record.permission,
        "hostOnline": session.host_online,
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WsRemoteQuery {
    role: Option<String>,
    host_id: Option<String>,
    token: Option<String>,
}

pub async fn ws_remote_handler(
    ws: WebSocketUpgrade,
    State(hub): State<RemoteControlHub>,
    Query(q): Query<WsRemoteQuery>,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_ws_connection(socket, hub, q))
}

async fn handle_ws_connection(mut socket: WebSocket, hub: RemoteControlHub, q: WsRemoteQuery) {
    let role = q.role.unwrap_or_default();
    let host_id = q.host_id.unwrap_or_default();
    let token = q.token.unwrap_or_default();

    let (tx, mut rx) = mpsc::unbounded_channel::<String>();
    let mut connected_device_id: Option<String> = None;

    if role == "host" {
        let authorized = {
            let mut guard = hub.inner.lock().unwrap();
            if let Some(session) = guard.hosts.get_mut(&host_id) {
                if !token.is_empty() && constant_time_eq_str(&session.host_token, &token) {
                    session.host_tx = Some(tx.clone());
                    session.host_online = true;
                    let mut ready = snapshot_host(session);
                    ready
                        .as_object_mut()
                        .unwrap()
                        .insert("type".into(), json!("host:ready"));
                    let _ = tx.send(ready.to_string());
                    for dev in session.devices.values() {
                        if dev.record.status == "approved" {
                            send_json(&dev.tx, &json!({ "type": "host:status", "online": true }));
                        }
                    }
                    true
                } else {
                    false
                }
            } else {
                false
            }
        };
        if !authorized {
            let _ = socket
                .send(Message::Text(
                    json!({ "type": "error", "error": "Unauthorized host token." }).to_string(),
                ))
                .await;
            return;
        }
    } else if role == "mobile" {
        let authorized = {
            let mut guard = hub.inner.lock().unwrap();
            if let Some(session) = guard.hosts.get_mut(&host_id) {
                if let Some(dev_id) = session.device_token_index.get(&token).cloned() {
                    let host_online = session.host_online;
                    let latest_state = session.latest_state.clone();
                    if let Some(dev) = session.devices.get_mut(&dev_id) {
                        if dev.record.status != "rejected" && dev.record.status != "disconnected" {
                            dev.tx = Some(tx.clone());
                            dev.record.online = true;
                            dev.record.last_seen_at = now_ms();
                            let _ = tx.send(
                                json!({
                                    "type": "auth:status",
                                    "status": dev.record.status,
                                    "permission": dev.record.permission,
                                    "deviceId": dev.record.id,
                                    "deviceName": dev.record.name,
                                    "hostOnline": host_online,
                                })
                                .to_string(),
                            );
                            if dev.record.status == "approved" {
                                if let Some(state) = latest_state {
                                    let _ = tx.send(
                                        json!({ "type": "state:sync", "state": state }).to_string(),
                                    );
                                }
                            }
                            connected_device_id = Some(dev_id);
                            notify_host_devices(session);
                            true
                        } else {
                            false
                        }
                    } else {
                        false
                    }
                } else {
                    false
                }
            } else {
                false
            }
        };
        if !authorized {
            let _ = socket
                .send(Message::Text(
                    json!({
                        "type": "auth:status",
                        "status": "disconnected",
                        "reason": "Unauthorized or expired token."
                    })
                    .to_string(),
                ))
                .await;
            return;
        }
    } else {
        return;
    }

    loop {
        tokio::select! {
            Some(outgoing) = rx.recv() => {
                if socket.send(Message::Text(outgoing)).await.is_err() {
                    break;
                }
            }
            incoming = socket.recv() => {
                match incoming {
                    Some(Ok(Message::Text(text))) => {
                        let Ok(msg) = serde_json::from_str::<Value>(&text) else { continue };
                        let msg_type = msg.get("type").and_then(|v| v.as_str()).unwrap_or("");
                        if role == "host" {
                            let mut guard = hub.inner.lock().unwrap();
                            let Some(session) = guard.hosts.get_mut(&host_id) else { break };
                            match msg_type {
                                "state:sync" => {
                                    if let Some(state) = msg.get("state") {
                                        if state.is_object() {
                                            session.latest_state = Some(state.clone());
                                            let frame = json!({ "type": "state:sync", "state": state });
                                            for dev in session.devices.values() {
                                                if dev.record.status == "approved" {
                                                    send_json(&dev.tx, &frame);
                                                }
                                            }
                                        }
                                    }
                                }
                                "scripture:response" => {
                                    if let Some(tid) = msg.get("targetDeviceId").and_then(|v| v.as_str()) {
                                        if let Some(dev) = session.devices.get(tid) {
                                            if dev.record.status == "approved" {
                                                send_json(&dev.tx, &json!({
                                                    "type": "scripture:response",
                                                    "requestId": msg.get("requestId"),
                                                    "data": msg.get("data"),
                                                    "error": msg.get("error"),
                                                }));
                                            }
                                        }
                                    }
                                }
                                "ping" => {
                                    let _ = tx.send(json!({ "type": "pong", "ts": now_ms() }).to_string());
                                }
                                _ => {}
                            }
                        } else if let Some(ref dev_id) = connected_device_id {
                            let mut guard = hub.inner.lock().unwrap();
                            let limited_restricted = guard.limited_restricted.clone();
                            let Some(session) = guard.hosts.get_mut(&host_id) else { break };
                            let host_online = session.host_online;
                            let host_tx = session.host_tx.clone();
                            let latest_state = session.latest_state.clone();
                            let Some(dev) = session.devices.get_mut(dev_id) else { break };
                            dev.record.last_seen_at = now_ms();

                            if msg_type == "ping" {
                                let _ = tx.send(json!({ "type": "pong", "ts": now_ms() }).to_string());
                                continue;
                            }
                            if dev.record.status != "approved" {
                                let _ = tx.send(json!({
                                    "type": "command:rejected",
                                    "reason": "Waiting for Desktop Booth approval before controlling presentation."
                                }).to_string());
                                continue;
                            }
                            match msg_type {
                                "state:request" => {
                                    if let Some(state) = latest_state {
                                        let _ = tx.send(json!({ "type": "state:sync", "state": state }).to_string());
                                    }
                                }
                                "scripture:request" => {
                                    if !host_online || host_tx.is_none() {
                                        let _ = tx.send(json!({
                                            "type": "scripture:response",
                                            "requestId": msg.get("requestId"),
                                            "error": "Desktop Booth is offline."
                                        }).to_string());
                                    } else {
                                        send_json(&host_tx, &json!({
                                            "type": "scripture:request",
                                            "requestId": msg.get("requestId"),
                                            "targetDeviceId": dev.record.id,
                                            "action": msg.get("action"),
                                            "payload": msg.get("payload"),
                                        }));
                                    }
                                }
                                "command" => {
                                    let action = msg.get("action").and_then(|v| v.as_str()).unwrap_or("");
                                    if dev.record.permission == "limited" && limited_restricted.contains(action) {
                                        let _ = tx.send(json!({
                                            "type": "command:rejected",
                                            "action": action,
                                            "reason": "Limited Control mode: this action requires Full Control from the Desktop Booth."
                                        }).to_string());
                                        continue;
                                    }
                                    if !host_online || host_tx.is_none() {
                                        let _ = tx.send(json!({
                                            "type": "command:rejected",
                                            "action": action,
                                            "reason": "Desktop Booth is disconnected."
                                        }).to_string());
                                        continue;
                                    }
                                    send_json(&host_tx, &json!({
                                        "type": "remote:command",
                                        "deviceId": dev.record.id,
                                        "deviceName": dev.record.name,
                                        "action": action,
                                        "payload": msg.get("payload").cloned().unwrap_or_else(|| json!({})),
                                    }));
                                }
                                _ => {}
                            }
                        }
                    }
                    Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                    _ => {}
                }
            }
        }
    }

    // Cleanup on disconnect
    let mut guard = hub.inner.lock().unwrap();
    if let Some(session) = guard.hosts.get_mut(&host_id) {
        if role == "host" {
            session.host_tx = None;
            session.host_online = false;
            for dev in session.devices.values() {
                send_json(&dev.tx, &json!({ "type": "host:status", "online": false }));
            }
        } else if let Some(ref dev_id) = connected_device_id {
            if let Some(dev) = session.devices.get_mut(dev_id) {
                dev.tx = None;
                dev.record.online = false;
                dev.record.last_seen_at = now_ms();
            }
            notify_host_devices(session);
        }
    }
}

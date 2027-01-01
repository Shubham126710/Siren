use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::Deserialize;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{async_runtime, AppHandle, Emitter, Manager, State};

mod adapters;
mod profiles;
mod transport;
mod volume;

use adapters::mock::MockSoundcoreAdapter;
use adapters::{AdapterError, AncMode, DeviceInfo, HeadphoneAdapter, EQ_BAND_COUNT};
use profiles::{
    get_last_seen, load_profiles, now_iso8601_utc, record_usage_event, save_profiles,
    upsert_last_seen, DeviceLastSeenRecord, DeviceLocationBreadcrumb, OfflineProfileStore,
};
use transport::{
    all_driver_descriptors, detect_host_dsp_status, diagnose_rfcomm_contention, normalize_anc_mode,
    probe_bluetooth_device_readonly, HeadsetTelemetry, HostDspStatus, LocateResult,
    Opov1ProbeReport, PairedAudioDevice, PassiveTraceSnapshot, RfcommContentionReport,
    SecondaryDeviceStatus, SoundcoreState, TouchBindingEntry, VendorDriverDescriptor,
};

pub struct AppState {
    adapter: Arc<Mutex<Box<dyn HeadphoneAdapter + Send>>>,
}

impl AppState {
    fn new(adapter: impl HeadphoneAdapter + 'static) -> Self {
        Self {
            adapter: Arc::new(Mutex::new(Box::new(adapter))),
        }
    }
}

async fn with_adapter<T, F>(state: State<'_, AppState>, op: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce(&mut dyn HeadphoneAdapter) -> Result<T, AdapterError> + Send + 'static,
{
    let adapter = Arc::clone(&state.adapter);
    async_runtime::spawn_blocking(move || {
        let mut guard = adapter
            .lock()
            .map_err(|_| "Adapter state lock poisoned".to_string())?;
        op(guard.as_mut()).map_err(|err| err.to_string())
    })
    .await
    .map_err(|err| format!("Background task failed: {err}"))?
}

fn parse_anc_mode(mode: &str) -> Result<AncMode, String> {
    match normalize_anc_mode(mode)? {
        "noiseCanceling" => Ok(AncMode::NoiseCanceling),
        "transparency" => Ok(AncMode::Transparency),
        _ => Ok(AncMode::Normal),
    }
}

// ── Phase 1 mock adapter commands (preserved for backwards compatibility) ──

#[tauri::command]
async fn get_device_info(state: State<'_, AppState>) -> Result<DeviceInfo, String> {
    with_adapter(state, |adapter| adapter.get_device_info()).await
}

#[tauri::command]
async fn get_anc_mode(state: State<'_, AppState>) -> Result<AncMode, String> {
    with_adapter(state, |adapter| adapter.get_anc_mode()).await
}

#[tauri::command]
async fn get_eq(state: State<'_, AppState>) -> Result<Vec<i8>, String> {
    with_adapter(state, |adapter| adapter.get_eq()).await
}

#[tauri::command]
async fn set_eq(bands: Vec<i8>, state: State<'_, AppState>) -> Result<(), String> {
    with_adapter(state, move |adapter| adapter.set_eq(bands)).await
}

#[tauri::command]
async fn toggle_connection(state: State<'_, AppState>) -> Result<bool, String> {
    with_adapter(state, |adapter| adapter.toggle_connection()).await
}

#[tauri::command]
async fn select_device(device_id: String, state: State<'_, AppState>) -> Result<DeviceInfo, String> {
    with_adapter(state, move |adapter| adapter.select_device(&device_id)).await
}

// ── Phase 2 HeadsetTransport commands (live macOS IOBluetooth RFCOMM) ──

async fn with_transport<T, F>(soundcore: State<'_, SoundcoreState>, op: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce(&mut dyn transport::HeadsetTransport) -> Result<T, String> + Send + 'static,
{
    let transport = Arc::clone(&soundcore.transport);
    async_runtime::spawn_blocking(move || {
        let mut guard = transport
            .lock()
            .map_err(|_| "Soundcore transport lock poisoned".to_string())?;
        op(guard.as_mut())
    })
    .await
    .map_err(|err| format!("Bluetooth worker failed: {err}"))?
}

#[tauri::command]
async fn list_paired_audio_devices(
    soundcore: State<'_, SoundcoreState>,
) -> Result<Vec<PairedAudioDevice>, String> {
    with_transport(soundcore, |t| t.list_paired_audio_devices()).await
}

fn host_os_label() -> String {
    std::env::consts::OS.to_string()
}

fn rssi_or_link_from_devices(
    devices: &[PairedAudioDevice],
    address: &str,
    connected: bool,
) -> Option<i16> {
    let norm = transport::normalize_mac_address(address);
    if let Some(dev) = devices
        .iter()
        .find(|d| transport::normalize_mac_address(&d.address) == norm)
    {
        if dev.rssi < 0 && dev.rssi > -120 {
            return Some(dev.rssi);
        }
        return if dev.is_connected { Some(100) } else { None };
    }
    if connected { Some(100) } else { None }
}

#[tauri::command]
async fn connect_headset(
    app: AppHandle,
    address: String,
    soundcore: State<'_, SoundcoreState>,
) -> Result<HeadsetTelemetry, String> {
    let addr_for_connect = address.clone();
    let (tel, transport_name, rfcomm_channel, rssi_pct) =
        with_transport(soundcore, move |t| {
            let tel = t.connect_headset(&addr_for_connect)?;
            let (tr, ch) = t.active_transport_meta();
            let devices = t.list_paired_audio_devices().unwrap_or_default();
            let rssi_pct = rssi_or_link_from_devices(
                &devices,
                &addr_for_connect,
                tel.link_state == "connected",
            );
            Ok((tel, tr.to_string(), ch, rssi_pct))
        })
        .await?;

    let rec = DeviceLastSeenRecord {
        device_id: address,
        timestamp: now_iso8601_utc(),
        connection_state: tel.link_state.clone(),
        transport: transport_name,
        rfcomm_channel,
        rssi_or_link_pct: rssi_pct,
        host_os: host_os_label(),
        source: "connect".to_string(),
        location: None,
    };
    let app_usage = app.clone();
    let usage_batt = if tel.battery_reported {
        Some((tel.battery, tel.charging))
    } else {
        None
    };
    let is_conn = tel.link_state == "connected";
    let _ = async_runtime::spawn_blocking(move || {
        let _ = upsert_last_seen(&app, rec, false);
        if is_conn {
            let _ = record_usage_event(&app_usage, Some(true), 0, usage_batt);
        }
    })
    .await;
    Ok(tel)
}

#[tauri::command]
async fn disconnect_headset(
    app: AppHandle,
    soundcore: State<'_, SoundcoreState>,
) -> Result<(), String> {
    let (prev_addr, transport_name, rfcomm_channel) = with_transport(soundcore, |t| {
        let (tr, ch) = t.active_transport_meta();
        let model = t
            .get_headset_telemetry()
            .ok()
            .map(|tel| tel.device_model)
            .unwrap_or_default();
        let matched_addr = t
            .list_paired_audio_devices()
            .ok()
            .and_then(|list| {
                list.into_iter()
                    .find(|d| d.is_connected || (!model.is_empty() && d.model == model))
                    .map(|d| d.address)
            });
        t.disconnect_headset()?;
        Ok((matched_addr, tr.to_string(), ch))
    })
    .await?;

    if let Some(device_id) = prev_addr {
        let rec = DeviceLastSeenRecord {
            device_id,
            timestamp: now_iso8601_utc(),
            connection_state: "disconnected".to_string(),
            transport: transport_name,
            rfcomm_channel,
            rssi_or_link_pct: None,
            host_os: host_os_label(),
            source: "disconnect".to_string(),
            location: None,
        };
        let app_usage = app.clone();
        let _ = async_runtime::spawn_blocking(move || {
            let _ = upsert_last_seen(&app, rec, false);
            let _ = record_usage_event(&app_usage, Some(false), 0, None);
        })
        .await;
    }
    Ok(())
}

#[tauri::command]
async fn get_device_last_seen(
    app: AppHandle,
    device_id: String,
) -> Result<Option<DeviceLastSeenRecord>, String> {
    async_runtime::spawn_blocking(move || get_last_seen(&app, &device_id))
        .await
        .map_err(|err| format!("Last-seen lookup failed: {err}"))?
}

#[tauri::command]
async fn record_device_breadcrumb(
    app: AppHandle,
    soundcore: State<'_, SoundcoreState>,
    device_id: String,
    source: String,
    location: Option<DeviceLocationBreadcrumb>,
) -> Result<Option<DeviceLastSeenRecord>, String> {
    let valid_source = match source.trim().to_ascii_lowercase().as_str() {
        "connect" => "connect",
        "poll" => "poll",
        "disconnect" => "disconnect",
        "manual" => "manual",
        _ => "manual",
    }
    .to_string();

    let id_for_bt = device_id.clone();
    let (connection_state, transport_name, rfcomm_channel, rssi_pct) =
        with_transport(soundcore, move |t| {
            let (tr, ch) = t.active_transport_meta();
            let tel = t.get_headset_telemetry().ok();
            let devices = t.list_paired_audio_devices().unwrap_or_default();
            let connected = tel
                .as_ref()
                .map(|s| s.link_state == "connected")
                .unwrap_or(false);
            let rssi_pct = rssi_or_link_from_devices(&devices, &id_for_bt, connected);
            let state = if connected {
                "connected".to_string()
            } else {
                "disconnected".to_string()
            };
            Ok((state, tr.to_string(), ch, rssi_pct))
        })
        .await?;

    let rec = DeviceLastSeenRecord {
        device_id,
        timestamp: now_iso8601_utc(),
        connection_state,
        transport: transport_name,
        rfcomm_channel,
        rssi_or_link_pct: rssi_pct,
        host_os: host_os_label(),
        source: valid_source,
        location,
    };
    let allow_if_disabled = rec.source == "manual";
    async_runtime::spawn_blocking(move || upsert_last_seen(&app, rec, allow_if_disabled))
        .await
        .map_err(|err| format!("Breadcrumb save failed: {err}"))?
}

#[tauri::command]
async fn trigger_find_my_device(
    device_id: String,
    target: String,
    soundcore: State<'_, SoundcoreState>,
) -> Result<LocateResult, String> {
    let _ = device_id;
    with_transport(soundcore, move |t| t.trigger_find_my_device(&target)).await
}

#[tauri::command]
async fn get_headset_telemetry(
    soundcore: State<'_, SoundcoreState>,
) -> Result<HeadsetTelemetry, String> {
    with_transport(soundcore, |t| {
        t.ensure_live_session();
        t.get_headset_telemetry()
    })
    .await
}

/// Accepts string mode names (`noiseCanceling`, `transparency`, `normal`, `anc`, `off`)
/// and forwards over the active RFCOMM transport (updating mock state on success).
#[tauri::command]
async fn set_anc_mode(
    mode: String,
    state: State<'_, AppState>,
    soundcore: State<'_, SoundcoreState>,
) -> Result<(), String> {
    let parsed = parse_anc_mode(&mode)?;
    let mode_for_bt = mode.clone();
    with_transport(soundcore, move |t| t.set_anc_mode(&mode_for_bt)).await?;
    with_adapter(state, move |adapter| adapter.set_anc_mode(parsed)).await
}

#[tauri::command]
async fn set_eq_bands(
    bands: [i8; EQ_BAND_COUNT],
    state: State<'_, AppState>,
    soundcore: State<'_, SoundcoreState>,
) -> Result<(), String> {
    with_transport(soundcore, move |t| t.set_eq_bands(bands)).await?;
    with_adapter(state, move |adapter| adapter.set_eq(bands.to_vec())).await
}

#[tauri::command]
async fn set_dual_connections(
    enabled: bool,
    soundcore: State<'_, SoundcoreState>,
) -> Result<(), String> {
    with_transport(soundcore, move |t| t.set_dual_connections(enabled)).await
}

#[tauri::command]
async fn refresh_multipoint(
    soundcore: State<'_, SoundcoreState>,
) -> Result<SecondaryDeviceStatus, String> {
    with_transport(soundcore, |t| t.refresh_multipoint()).await
}

#[tauri::command]
async fn get_passive_trace_status(
    soundcore: State<'_, SoundcoreState>,
) -> Result<PassiveTraceSnapshot, String> {
    with_transport(soundcore, |t| Ok(t.get_passive_trace_status())).await
}

#[tauri::command]
async fn set_passive_trace_enabled(
    enabled: bool,
    soundcore: State<'_, SoundcoreState>,
) -> Result<PassiveTraceSnapshot, String> {
    with_transport(soundcore, move |t| Ok(t.set_passive_trace_enabled(enabled))).await
}

#[tauri::command]
async fn set_experimental_writes(
    enabled: bool,
    soundcore: State<'_, SoundcoreState>,
) -> Result<bool, String> {
    with_transport(soundcore, move |t| Ok(t.set_experimental_writes(enabled))).await
}

#[tauri::command]
async fn probe_realme_ch6(
    soundcore: State<'_, SoundcoreState>,
) -> Result<Opov1ProbeReport, String> {
    with_transport(soundcore, |t| t.probe_ch6_readonly()).await
}

#[tauri::command]
async fn force_realme_resdp_reopen(
    soundcore: State<'_, SoundcoreState>,
) -> Result<HeadsetTelemetry, String> {
    with_transport(soundcore, |t| t.force_resdp_reopen()).await
}

#[tauri::command]
async fn check_rfcomm_contention(
    address: Option<String>,
    soundcore: State<'_, SoundcoreState>,
) -> Result<RfcommContentionReport, String> {
    let last_err = with_transport(soundcore, |t| {
        Ok(t.get_headset_telemetry()
            .ok()
            .and_then(|tel| tel.last_opov1_error))
    })
    .await?;
    async_runtime::spawn_blocking(move || {
        diagnose_rfcomm_contention(address.as_deref(), last_err)
    })
    .await
    .map_err(|err| format!("Contention check failed: {err}"))
}

#[tauri::command]
async fn query_realme_touch_bindings(
    soundcore: State<'_, SoundcoreState>,
) -> Result<Vec<TouchBindingEntry>, String> {
    with_transport(soundcore, |t| t.query_touch_bindings()).await
}

#[tauri::command]
async fn set_realme_touch_binding(
    side: String,
    gesture: String,
    action_code: u8,
    soundcore: State<'_, SoundcoreState>,
) -> Result<(), String> {
    with_transport(soundcore, move |t| {
        t.set_touch_binding(&side, &gesture, action_code)
    })
    .await
}

#[tauri::command]
async fn set_realme_switch(
    switch_id: u8,
    enabled: bool,
    soundcore: State<'_, SoundcoreState>,
) -> Result<(), String> {
    with_transport(soundcore, move |t| t.set_realme_switch(switch_id, enabled)).await
}

#[tauri::command]
async fn set_realme_anc_strength(
    mode_byte: u8,
    soundcore: State<'_, SoundcoreState>,
) -> Result<(), String> {
    with_transport(soundcore, move |t| t.set_realme_anc_strength(mode_byte)).await
}

#[tauri::command]
async fn set_realme_eq_preset(
    preset_id: u8,
    soundcore: State<'_, SoundcoreState>,
) -> Result<(), String> {
    with_transport(soundcore, move |t| t.set_realme_eq_preset(preset_id)).await
}

#[tauri::command]
async fn set_realme_vol_enhancer(
    enabled: bool,
    soundcore: State<'_, SoundcoreState>,
) -> Result<(), String> {
    with_transport(soundcore, move |t| t.set_realme_vol_enhancer(enabled)).await
}

#[tauri::command]
async fn set_realme_dual_device_action(
    host_name: String,
    connect: bool,
    soundcore: State<'_, SoundcoreState>,
) -> Result<(), String> {
    with_transport(soundcore, move |t| {
        t.set_realme_dual_device_action(&host_name, connect)
    })
    .await
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ApoWriteResult {
    written: bool,
    path: Option<String>,
    timestamp: String,
    include_line: String,
    reason: Option<String>,
}

/// Writes `siren_realme_eq.txt` directly into the Windows Equalizer APO config folder
/// when available and writable; returns `written: false` cleanly so the UI falls back
/// to Save-As download without throwing hard errors.
#[tauri::command]
fn write_equalizer_apo_config(
    content: String,
    filename: Option<String>,
) -> Result<ApoWriteResult, String> {
    let raw_name = filename.unwrap_or_else(|| "siren_realme_eq.txt".to_string());
    let safe_name: String = raw_name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-' || *c == '.')
        .collect();
    let final_name = if safe_name.is_empty() || !safe_name.ends_with(".txt") || safe_name.contains("..") {
        "siren_realme_eq.txt".to_string()
    } else {
        safe_name
    };
    let include_line = format!("Include: {final_name}");
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs().to_string())
        .unwrap_or_else(|_| "0".to_string());

    #[cfg(target_os = "windows")]
    {
        let dir = std::path::Path::new(r"C:\Program Files\EqualizerAPO\config");
        if !dir.exists() {
            return Ok(ApoWriteResult {
                written: false,
                path: None,
                timestamp,
                include_line,
                reason: Some("Equalizer APO config directory not found.".to_string()),
            });
        }
        let target = dir.join(&final_name);
        match std::fs::write(&target, content) {
            Ok(()) => Ok(ApoWriteResult {
                written: true,
                path: Some(target.to_string_lossy().to_string()),
                timestamp,
                include_line,
                reason: None,
            }),
            Err(err) => Ok(ApoWriteResult {
                written: false,
                path: None,
                timestamp,
                include_line,
                reason: Some(format!("Permission or write error: {err}")),
            }),
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = content;
        Ok(ApoWriteResult {
            written: false,
            path: None,
            timestamp,
            include_line,
            reason: Some("Direct Equalizer APO write is Windows-only — downloaded file instead.".to_string()),
        })
    }
}

#[tauri::command]
fn get_host_dsp_status() -> HostDspStatus {
    detect_host_dsp_status()
}

#[tauri::command]
fn list_vendor_drivers() -> Vec<VendorDriverDescriptor> {
    all_driver_descriptors()
}

/// Read-only SDP + passive BLE GATT probe (defaults to `realme Buds T310`).
/// Never opens an RFCOMM channel or performs mutating writes.
#[tauri::command]
async fn probe_bluetooth_device(address: Option<String>) -> Result<serde_json::Value, String> {
    async_runtime::spawn_blocking(move || probe_bluetooth_device_readonly(address.as_deref()))
        .await
        .map_err(|err| format!("Bluetooth probe task failed: {err}"))?
}

// ── Offline JSON profile persistence scoped strictly to app_data_dir() ──

#[tauri::command]
async fn load_offline_profiles(app: AppHandle) -> Result<OfflineProfileStore, String> {
    async_runtime::spawn_blocking(move || load_profiles(&app))
        .await
        .map_err(|err| format!("Profile load task failed: {err}"))?
}

#[tauri::command]
async fn save_offline_profiles(
    app: AppHandle,
    store: OfflineProfileStore,
) -> Result<(), String> {
    async_runtime::spawn_blocking(move || save_profiles(&app, &store))
        .await
        .map_err(|err| format!("Profile save task failed: {err}"))?
}

#[cfg(target_os = "macos")]
extern "C" {
    fn siren_haptic_perform_diag(pattern: u64) -> i32;
}

/// Immediate main-thread macOS Taptic Engine trigger (no-op on Windows/Linux).
/// Returns a concise diagnostic readout describing timing and AppKit active/key state.
#[tauri::command]
fn trigger_haptic_now(pattern: u64) -> Result<String, String> {
    let label = match pattern {
        0 => "Alignment",
        1 => "LevelChange",
        2 => "Generic",
        _ => return Err(format!("Unknown haptic pattern: {pattern}")),
    };
    #[cfg(target_os = "macos")]
    {
        let flags = unsafe { siren_haptic_perform_diag(pattern) };
        let app_active = (flags & 1) != 0;
        let has_key = (flags & 2) != 0;
        Ok(format!(
            "ok · {label} · Now (active={app_active}, keyWindow={has_key})"
        ))
    }
    #[cfg(not(target_os = "macos"))]
    {
        Ok(format!("no-op · {label} (non-macOS)"))
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct OAuthLoopbackInfo {
    callback_url: String,
    state: String,
}

/// Starts a short-lived, one-shot `127.0.0.1:0` HTTP callback server so desktop
/// Google Sign-In works seamlessly in BOTH `tauri dev` and packaged `.app`/`.exe`
/// builds without relying on OS URL-scheme registration.
#[tauri::command]
fn start_oauth_loopback(app: AppHandle) -> Result<OAuthLoopbackInfo, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|err| format!("Failed to start local OAuth callback server: {err}"))?;
    let port = listener
        .local_addr()
        .map_err(|err| format!("Failed to read local OAuth port: {err}"))?
        .port();
    listener
        .set_nonblocking(true)
        .map_err(|err| format!("Failed to configure OAuth socket: {err}"))?;

    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let state = format!("{:x}{:x}", nonce, port);
    let callback_url = format!("http://127.0.0.1:{port}/callback");
    let full_prefix = format!("http://127.0.0.1:{port}");

    std::thread::spawn(move || {
        let deadline = Instant::now() + Duration::from_secs(180);
        while Instant::now() < deadline {
            match listener.accept() {
                Ok((mut stream, _)) => {
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                    let mut buf = [0u8; 8192];
                    let n = match stream.read(&mut buf) {
                        Ok(n) if n > 0 => n,
                        _ => continue,
                    };
                    let req = String::from_utf8_lossy(&buf[..n]);
                    let first_line = req.lines().next().unwrap_or("");
                    let path = first_line.split_whitespace().nth(1).unwrap_or("/");

                    // Ignore favicon / preflight requests and keep listening.
                    if !path.starts_with("/callback") {
                        let resp = "HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n";
                        let _ = stream.write_all(resp.as_bytes());
                        let _ = stream.flush();
                        continue;
                    }

                    let html = "<!doctype html><html lang='en'><head><meta charset='utf-8'/><title>Siren — Signed In</title><style>html,body{margin:0;height:100%;background:#000;color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,Inter,sans-serif;display:flex;align-items:center;justify-content:center}.box{border:1px solid #1c1c1f;padding:28px 32px;max-width:360px;text-align:center}.k{font-family:ui-monospace,monospace;font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:#71717a;margin-bottom:10px}h1{font-size:18px;font-weight:500;margin:0 0 8px}p{font-size:12.5px;color:#a1a1aa;margin:0;line-height:1.5}</style></head><body><div class='box'><div class='k'>Siren · Auth Complete</div><h1>Signed in</h1><p>Returning to Siren now — you can close this browser tab.</p></div><script>setTimeout(()=>window.close(),1200)</script></body></html>";
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",
                        html.len(),
                        html
                    );
                    let _ = stream.write_all(resp.as_bytes());
                    let _ = stream.flush();

                    let received_url = format!("{full_prefix}{path}");
                    let _ = app.emit("siren:oauth-callback", received_url);
                    break;
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(80));
                }
                Err(_) => break,
            }
        }
    });

    Ok(OAuthLoopbackInfo {
        callback_url,
        state,
    })
}

#[tauri::command]
async fn get_system_volume() -> volume::SystemVolumeState {
    async_runtime::spawn_blocking(volume::get_volume)
        .await
        .unwrap_or(volume::SystemVolumeState {
            volume: 0,
            muted: false,
            available: false,
        })
}

#[tauri::command]
async fn set_system_volume(percent: i32) -> Result<volume::SystemVolumeState, String> {
    async_runtime::spawn_blocking(move || volume::set_volume(percent))
        .await
        .map_err(|err| format!("Volume worker failed: {err}"))?
}

#[tauri::command]
async fn toggle_system_mute() -> Result<volume::SystemVolumeState, String> {
    async_runtime::spawn_blocking(volume::toggle_mute)
        .await
        .map_err(|err| format!("Mute worker failed: {err}"))?
}

#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    app.exit(0);
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuDeviceEntry {
    pub id: String,
    pub name: String,
    pub model: String,
    #[serde(default)]
    pub is_active: bool,
    #[serde(default)]
    pub is_connected: bool,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MenuStateUpdate {
    #[serde(default)]
    pub devices: Vec<MenuDeviceEntry>,
    #[serde(default)]
    pub is_connected: bool,
    #[serde(default)]
    pub can_anc: bool,
    #[serde(default)]
    pub can_eq: bool,
    #[serde(default)]
    pub eq_bypassed: bool,
    #[serde(default)]
    pub active_device_name: Option<String>,
}

fn is_audio_paired_device(d: &PairedAudioDevice) -> bool {
    let hay = format!("{} {}", d.name, d.model).to_lowercase();
    d.is_soundcore
        || matches!(
            d.vendor,
            transport::VendorKind::Soundcore | transport::VendorKind::Realme
        )
        || hay.contains("realme")
        || hay.contains("soundcore")
        || hay.contains("buds")
        || hay.contains("q20")
        || hay.contains("q30")
        || hay.contains("q45")
        || hay.contains("t310")
        || hay.contains("headphone")
        || hay.contains("airpods")
        || hay.contains("wh-")
        || hay.contains("wf-")
        || hay.contains("bose")
        || hay.contains("jbl")
}

fn build_siren_menu<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    state: &MenuStateUpdate,
) -> tauri::Result<Menu<R>> {
    // Siren (Application Menu)
    let app_about = PredefinedMenuItem::about(app, Some("About Siren"), None)?;
    let app_prefs = MenuItem::with_id(app, "siren:prefs", "Preferences…", true, Some("CmdOrCtrl+,"))?;
    let app_onboarding = MenuItem::with_id(app, "siren:onboarding", "Onboarding / Setup…", true, None::<&str>)?;
    let app_quit = PredefinedMenuItem::quit(app, Some("Quit Siren"))?;
    let siren_menu = Submenu::with_items(
        app,
        "Siren",
        true,
        &[
            &app_about,
            &PredefinedMenuItem::separator(app)?,
            &app_prefs,
            &app_onboarding,
            &PredefinedMenuItem::separator(app)?,
            &app_quit,
        ],
    )?;

    // Audio Menu (dynamic Switch Device — zero hardcoded device arrays)
    let connect_label = if state.is_connected {
        if let Some(name) = state.active_device_name.as_deref() {
            format!("Disconnect {name}")
        } else {
            "Disconnect Headphone".to_string()
        }
    } else {
        "Connect Headphone".to_string()
    };
    let audio_connect =
        MenuItem::with_id(app, "audio:connect", connect_label, true, Some("CmdOrCtrl+N"))?;

    let switch_device = Submenu::new(app, "Switch Device", true)?;
    if state.devices.is_empty() {
        let empty_item = MenuItem::with_id(
            app,
            "audio:device:none",
            "No Paired Devices",
            false,
            None::<&str>,
        )?;
        switch_device.append(&empty_item)?;
    } else {
        for dev in &state.devices {
            let status_suffix = if dev.is_connected {
                "Connected"
            } else {
                "Offline"
            };
            let label = if dev.model.trim().is_empty() || dev.model == "—" {
                format!("{} · {status_suffix}", dev.name)
            } else {
                format!("{} ({}) · {status_suffix}", dev.name, dev.model)
            };
            let item = CheckMenuItem::with_id(
                app,
                format!("audio:device:{}", dev.id),
                label,
                true,
                dev.is_active,
                None::<&str>,
            )?;
            switch_device.append(&item)?;
        }
    }
    switch_device.append(&PredefinedMenuItem::separator(app)?)?;
    let discover_item = MenuItem::with_id(
        app,
        "audio:device:discover",
        "Discover / Pair in Hub…",
        true,
        None::<&str>,
    )?;
    switch_device.append(&discover_item)?;

    let anc_enabled = state.is_connected && state.can_anc;
    let anc_label = if anc_enabled {
        "Cycle ANC / Transparency / Normal"
    } else {
        "Cycle ANC (Unavailable)"
    };
    let audio_anc = MenuItem::with_id(
        app,
        "audio:cycle-anc",
        anc_label,
        anc_enabled,
        Some("CmdOrCtrl+Shift+A"),
    )?;

    let eq_enabled = state.is_connected && state.can_eq;
    let bypass_label = if eq_enabled {
        "Bypass EQ"
    } else {
        "Bypass EQ (Unsupported)"
    };
    let audio_bypass = CheckMenuItem::with_id(
        app,
        "audio:bypass-eq",
        bypass_label,
        eq_enabled,
        eq_enabled && state.eq_bypassed,
        Some("CmdOrCtrl+B"),
    )?;

    let audio_find_my_label = match state.active_device_name.as_deref() {
        Some(name) if !name.trim().is_empty() => format!("Find My {name}"),
        _ => "Find My Device".to_string(),
    };
    let audio_find_my = MenuItem::with_id(
        app,
        "audio:find-my",
        audio_find_my_label,
        state.active_device_name.is_some() || !state.devices.is_empty(),
        None::<&str>,
    )?;

    let audio_sample_rate =
        MenuItem::with_id(app, "audio:sample-rate", "Sample Rate & Output Info", true, None::<&str>)?;
    let audio_codec =
        MenuItem::with_id(app, "audio:codec-info", "Codec & Transport Info", true, None::<&str>)?;
    let audio_menu = Submenu::with_items(
        app,
        "Audio",
        true,
        &[
            &audio_connect,
            &switch_device,
            &audio_find_my,
            &PredefinedMenuItem::separator(app)?,
            &audio_anc,
            &audio_bypass,
            &PredefinedMenuItem::separator(app)?,
            &audio_sample_rate,
            &audio_codec,
        ],
    )?;

    // Profiles Menu
    let prof_save = MenuItem::with_id(app, "profiles:save", "Save EQ Preset", true, Some("CmdOrCtrl+S"))?;
    let prof_export = MenuItem::with_id(app, "profiles:export", "Export Profile JSON…", true, None::<&str>)?;
    let reset_label = if eq_enabled {
        "Reset EQ to Flat"
    } else {
        "Reset EQ to Flat (Unsupported)"
    };
    let prof_reset =
        MenuItem::with_id(app, "profiles:reset-flat", reset_label, eq_enabled, Some("CmdOrCtrl+0"))?;
    let prof_sync = MenuItem::with_id(app, "profiles:sync", "Sync via Active Transport", true, None::<&str>)?;
    let profiles_menu = Submenu::with_items(
        app,
        "Profiles",
        true,
        &[
            &prof_save,
            &prof_export,
            &PredefinedMenuItem::separator(app)?,
            &prof_reset,
            &prof_sync,
        ],
    )?;

    // Stage Menu
    let agent_cycle = MenuItem::with_id(app, "agent:cycle-state", "Cycle Acoustic Stage", true, None::<&str>)?;
    let agent_toggle_stage = MenuItem::with_id(app, "agent:toggle-stage", "Toggle Particle Stage", true, Some("CmdOrCtrl+P"))?;
    let agent_pause = MenuItem::with_id(app, "agent:pause-webgl", "Pause WebGL (Reduced Motion)", true, None::<&str>)?;
    let agent_menu = Submenu::with_items(
        app,
        "Stage",
        true,
        &[
            &agent_cycle,
            &agent_toggle_stage,
            &PredefinedMenuItem::separator(app)?,
            &agent_pause,
        ],
    )?;

    // Window Menu (CmdOrCtrl+M is reserved for System Volume Mute)
    let win_mini = MenuItem::with_id(app, "window:mini", "Compact Mini-Player", true, None::<&str>)?;
    let win_focus = MenuItem::with_id(app, "window:focus-stage", "Focus Stage", true, Some("CmdOrCtrl+Ctrl+F"))?;
    let win_dash = MenuItem::with_id(app, "window:dashboard", "Dashboard View", true, Some("CmdOrCtrl+D"))?;
    let win_palette = MenuItem::with_id(app, "window:command", "Quick Command…", true, Some("CmdOrCtrl+K"))?;
    let window_menu = Submenu::with_items(
        app,
        "Window",
        true,
        &[
            &win_palette,
            &PredefinedMenuItem::separator(app)?,
            &win_mini,
            &win_focus,
            &win_dash,
        ],
    )?;

    // Docs Menu
    let docs_ref = MenuItem::with_id(app, "docs:acoustic", "Acoustic Reference", true, None::<&str>)?;
    let docs_shortcuts = MenuItem::with_id(app, "docs:shortcuts", "Keyboard Shortcuts", true, Some("CmdOrCtrl+/"))?;
    let docs_diag = MenuItem::with_id(app, "docs:diagnostics", "Adapter Diagnostics", true, None::<&str>)?;
    let docs_menu = Submenu::with_items(
        app,
        "Docs",
        true,
        &[
            &docs_ref,
            &docs_shortcuts,
            &PredefinedMenuItem::separator(app)?,
            &docs_diag,
        ],
    )?;

    Menu::with_items(
        app,
        &[
            &siren_menu,
            &audio_menu,
            &profiles_menu,
            &agent_menu,
            &window_menu,
            &docs_menu,
        ],
    )
}

#[tauri::command]
fn rebuild_device_menu(app: AppHandle, state: MenuStateUpdate) -> Result<(), String> {
    let menu = build_siren_menu(&app, &state).map_err(|err| err.to_string())?;
    app.set_menu(menu).map_err(|err| err.to_string())?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app_state = AppState::new(MockSoundcoreAdapter::new());
    let soundcore_state = SoundcoreState::new();
    let poll_transport = Arc::clone(&soundcore_state.transport);
    let exit_transport = Arc::clone(&soundcore_state.transport);

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_macos_haptics::init())
        .manage(app_state)
        .manage(soundcore_state)
        .setup(move |app| {
            // Seed initial Switch Device menu dynamically from live OS-paired audio devices.
            let initial_devices = poll_transport
                .lock()
                .ok()
                .and_then(|g| g.list_paired_audio_devices().ok())
                .unwrap_or_default()
                .into_iter()
                .filter(is_audio_paired_device)
                .map(|d| MenuDeviceEntry {
                    id: d.address,
                    name: d.name,
                    model: d.model,
                    is_active: d.is_connected,
                    is_connected: d.is_connected,
                })
                .collect::<Vec<_>>();
            let initial_state = MenuStateUpdate {
                is_connected: initial_devices.iter().any(|d| d.is_connected),
                active_device_name: initial_devices
                    .iter()
                    .find(|d| d.is_connected)
                    .map(|d| d.name.clone()),
                devices: initial_devices,
                ..MenuStateUpdate::default()
            };
            let menu = build_siren_menu(app.handle(), &initial_state)?;
            app.set_menu(menu)?;

            // Register custom `siren://` URL scheme for OAuth PKCE callbacks on Windows/Linux.
            // macOS handles scheme association via Info.plist / app bundle metadata.
            #[cfg(any(windows, target_os = "linux"))]
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                if let Err(err) = app.deep_link().register_all() {
                    eprintln!("[siren-deep-link] failed to register schemes: {err}");
                }
            }

            // Lightweight 15s background emitter for live OS battery / connection
            // transitions and opt-in `SIREN_BT_TRACE=1` passive RX frames.
            let handle = app.handle().clone();
            let transport_arc = Arc::clone(&poll_transport);
            std::thread::spawn(move || {
                let mut last_telemetry: Option<HeadsetTelemetry> = None;
                let mut last_trace_len: usize = 0;
                loop {
                    std::thread::sleep(std::time::Duration::from_secs(15));
                    // Use try_lock so background polls never pile up behind user actions
                    // (Retry ch.6, Read Live 0x0108, ANC toggle, or DROP).
                    let (tel_opt, trace_opt) = match transport_arc.try_lock() {
                        Ok(mut guard) => {
                            guard.ensure_live_session();
                            let tel = guard.get_headset_telemetry().ok();
                            let tr = guard.get_passive_trace_status();
                            (tel, if tr.enabled { Some(tr) } else { None })
                        }
                        Err(_) => continue,
                    };
                    if let Some(tel) = tel_opt {
                        let changed = last_telemetry
                            .as_ref()
                            .map(|prev| prev != &tel)
                            .unwrap_or(true);
                        if changed {
                            let _ = handle.emit("siren:telemetry", &tel);
                            last_telemetry = Some(tel);
                        }
                    }
                    if let Some(tr) = trace_opt {
                        if tr.events.len() != last_trace_len {
                            last_trace_len = tr.events.len();
                            let _ = handle.emit("siren:bt-trace", &tr);
                        }
                    }
                }
            });

            Ok(())
        })
        .on_menu_event(|app, event| {
            // Unminimize/focus the main window so actions fired while unfocused execute cleanly.
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
            let _ = app.emit("siren:menu", event.id().0.clone());
        })
        .invoke_handler(tauri::generate_handler![
            get_device_info,
            get_anc_mode,
            get_eq,
            set_eq,
            toggle_connection,
            select_device,
            list_paired_audio_devices,
            connect_headset,
            disconnect_headset,
            get_device_last_seen,
            record_device_breadcrumb,
            trigger_find_my_device,
            get_headset_telemetry,
            set_anc_mode,
            set_eq_bands,
            set_dual_connections,
            refresh_multipoint,
            get_passive_trace_status,
            set_passive_trace_enabled,
            set_experimental_writes,
            probe_realme_ch6,
            force_realme_resdp_reopen,
            check_rfcomm_contention,
            query_realme_touch_bindings,
            set_realme_touch_binding,
            set_realme_switch,
            set_realme_anc_strength,
            set_realme_eq_preset,
            set_realme_vol_enhancer,
            set_realme_dual_device_action,
            get_host_dsp_status,
            write_equalizer_apo_config,
            list_vendor_drivers,
            probe_bluetooth_device,
            load_offline_profiles,
            save_offline_profiles,
            trigger_haptic_now,
            start_oauth_loopback,
            rebuild_device_menu,
            get_system_volume,
            set_system_volume,
            toggle_system_mute,
            quit_app,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Siren application");

    app.run(move |_app_handle, event| {
        if matches!(event, tauri::RunEvent::Exit) {
            if let Ok(mut guard) = exit_transport.lock() {
                let _ = guard.disconnect_headset();
            }
        }
    });
}

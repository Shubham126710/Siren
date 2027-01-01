//! Read-only vendor driver for realme audio hardware (`realme Buds T310`).
//!
//! Intentionally refuses mutating EQ, ANC, and Dual Connections writes until
//! real `realme Buds T310` SDP/RFCOMM or BLE GATT characteristics are captured
//! via the read-only `probe_bluetooth_device` / `SIREN_BT_TRACE=1` tools and
//! verified with unit tests.

use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::adapters::EQ_BAND_COUNT;

use super::{
    format_hex, HeadsetTelemetry, HeadsetTransport, PairedAudioDevice, SecondaryDeviceStatus,
};

/// Canonical UI hardware image for `realme Buds T310`.
pub const DEFAULT_IMAGE_PATH: &str = "/devices/realme-t310.png";

/// Observed `realme Buds T310` Google Fast Pair RFCOMM Message Stream channel.
pub const FAST_PAIR_RFCOMM_CHANNEL: u8 = 5;
pub const FAST_PAIR_UUID: &str = "df21fe2c-2515-4fdb-8886-f12c4d67927c";

/// Observed `realme Buds T310` vendor control SPP channel (kept unopened / write-gated).
pub const VENDOR_RFCOMM_CHANNEL: u8 = 6;
pub const VENDOR_SPP_UUID: &str = "0000079a-d102-11e1-9b23-00025b00a5a5";
pub const VENDOR_SPP_UUID_NO_DASH: &str = "0000079ad10211e19b2300025b00a5a5";

/// Lightweight host/process contention report surfaced in `06 / DIAGNOSTICS`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RfcommContentionReport {
    pub checked_at_ms: u64,
    pub target_address: Option<String>,
    pub lingering_processes: Vec<String>,
    pub bluetooth_link_summary: String,
    pub last_error: Option<String>,
    pub recovery_hint: String,
}

pub fn recovery_hint_for_error(err: Option<&str>) -> String {
    let lower = err.unwrap_or("").to_lowercase();
    if lower.contains("0xe00002bc") || lower.contains("0xe00002d5") || lower.contains("busy") {
        "ch.6 is held busy by macOS or a multipoint peer (e.g. realme GT 6T / Shyama's F36). Disconnect peer app/audio, drop buds in case for 2s, or toggle Disconnect → Connect in macOS Bluetooth Settings.".to_string()
    } else if lower.contains("0xe00002d6") || lower.contains("timeout") {
        "ch.6 timed out waiting for RFCOMM open ACK. Try Force Re-SDP / Reopen below, cycle buds in the case for 2s, or forget & re-pair in macOS Bluetooth Settings if SDP cached a stale channel.".to_string()
    } else if lower.contains("0xe00002cd") || lower.contains("offline") {
        "Headset link is not open on macOS Bluetooth. Reconnect realme Buds T310 first, then retry ch.6.".to_string()
    } else {
        "Check lingering Siren/probe PIDs below, confirm no phone app holds SPP on multipoint, or run Force Re-SDP / Reopen.".to_string()
    }
}

pub fn diagnose_rfcomm_contention(
    address: Option<&str>,
    last_error: Option<String>,
) -> RfcommContentionReport {
    let mut lingering_processes = Vec::new();
    #[cfg(target_os = "macos")]
    {
        let my_pid = std::process::id().to_string();
        if let Ok(output) = std::process::Command::new("pgrep")
            .args(["-lf", "siren|opov1|t310_probe|ch_check"])
            .output()
        {
            let text = String::from_utf8_lossy(&output.stdout);
            for line in text.lines() {
                let trimmed = line.trim();
                if trimmed.is_empty() || trimmed.contains("pgrep") {
                    continue;
                }
                let pid = trimmed.split_whitespace().next().unwrap_or("");
                if pid == my_pid {
                    lingering_processes.push(format!("{trimmed} (this app)"));
                } else {
                    lingering_processes.push(trimmed.to_string());
                }
            }
        }
    }

    let mut bluetooth_link_summary = "Not checked".to_string();
    #[cfg(target_os = "macos")]
    {
        if let Ok(output) = std::process::Command::new("system_profiler")
            .args(["SPBluetoothDataType"])
            .output()
        {
            if output.status.success() {
                let text = String::from_utf8_lossy(&output.stdout);
                let needle = address
                    .map(|a| a.to_lowercase().replace('-', ":"))
                    .unwrap_or_else(|| "98:47:44:e9:22:a2".to_string());
                let mut found = false;
                let mut section = "Unknown";
                let mut services = String::new();
                for line in text.lines() {
                    let t = line.trim();
                    if t == "Connected:" {
                        section = "Connected";
                    } else if t == "Not Connected:" {
                        section = "Not Connected";
                    }
                    if t.to_lowercase().contains(&needle) {
                        found = true;
                    } else if found && t.starts_with("Services:") {
                        services = t.to_string();
                        break;
                    } else if found && t.ends_with(':') {
                        break;
                    }
                }
                bluetooth_link_summary = if found {
                    if services.is_empty() {
                        format!("{section} · {needle}")
                    } else {
                        format!("{section} · {needle} · {services}")
                    }
                } else {
                    format!("Address {needle} not found in system_profiler")
                };
            }
        }
    }

    let recovery_hint = recovery_hint_for_error(last_error.as_deref());
    RfcommContentionReport {
        checked_at_ms: now_epoch_ms(),
        target_address: address.map(|s| s.to_string()),
        lingering_processes,
        bluetooth_link_summary,
        last_error,
        recovery_hint,
    }
}

const MAX_TRACE_EVENTS: usize = 40;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PassiveTraceEvent {
    pub timestamp_ms: u64,
    pub channel: u8,
    pub uuid: String,
    pub direction: String,
    pub summary: String,
    pub hex: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PassiveTraceSnapshot {
    pub enabled: bool,
    pub device_address: Option<String>,
    pub fast_pair_channel: u8,
    pub fast_pair_uuid: String,
    pub fast_pair_status: String,
    pub vendor_channel: u8,
    pub vendor_uuid: String,
    pub vendor_status: String,
    pub events: Vec<PassiveTraceEvent>,
}

impl Default for PassiveTraceSnapshot {
    fn default() -> Self {
        Self {
            enabled: false,
            device_address: None,
            fast_pair_channel: FAST_PAIR_RFCOMM_CHANNEL,
            fast_pair_uuid: FAST_PAIR_UUID.to_string(),
            fast_pair_status: "Disabled (set SIREN_BT_TRACE=1)".to_string(),
            vendor_channel: VENDOR_RFCOMM_CHANNEL,
            vendor_uuid: VENDOR_SPP_UUID.to_string(),
            vendor_status: "Write-gated (not opened)".to_string(),
            events: Vec::new(),
        }
    }
}

pub fn parse_trace_env_flag(val: Option<&str>) -> bool {
    val.map(|v| matches!(v.trim(), "1" | "true" | "TRUE" | "yes" | "YES"))
        .unwrap_or(false)
}

pub fn bt_trace_enabled() -> bool {
    parse_trace_env_flag(std::env::var("SIREN_BT_TRACE").ok().as_deref())
}

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Observed Google Fast Pair Message Stream battery update (`group=0x03, code=0x03`).
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FastPairBatteryComponent {
    pub percent: Option<u8>,
    pub charging: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FastPairBatteryUpdate {
    pub left: FastPairBatteryComponent,
    pub right: FastPairBatteryComponent,
    pub case: FastPairBatteryComponent,
}

fn decode_fast_pair_battery_byte(byte: u8) -> FastPairBatteryComponent {
    let charging = (byte & 0x80) != 0;
    let level = byte & 0x7f;
    let percent = if level <= 100 { Some(level) } else { None };
    FastPairBatteryComponent { percent, charging }
}

/// Pure read-only parser for Google Fast Pair Message Stream battery notifications:
///   `[group=0x03, code=0x03, len_hi, len_lo, left, right, case]`
/// where `len` is the big-endian payload length (`>= 3`), bit 7 of each byte is
/// the charging flag, and bits 0..=6 hold `0..=100` (`0x7f` = unknown).
#[allow(dead_code)]
pub fn parse_fast_pair_battery_message(bytes: &[u8]) -> Option<FastPairBatteryUpdate> {
    if bytes.len() < 7 || bytes[0] != 0x03 || bytes[1] != 0x03 {
        return None;
    }
    let payload_len = u16::from_be_bytes([bytes[2], bytes[3]]) as usize;
    if payload_len < 3 || bytes.len() < 4 + payload_len {
        return None;
    }
    Some(FastPairBatteryUpdate {
        left: decode_fast_pair_battery_byte(bytes[4]),
        right: decode_fast_pair_battery_byte(bytes[5]),
        case: decode_fast_pair_battery_byte(bytes[6]),
    })
}

fn format_component(comp: FastPairBatteryComponent) -> String {
    match comp.percent {
        Some(pct) if comp.charging => format!("{pct}%+"),
        Some(pct) => format!("{pct}%"),
        None => "—".to_string(),
    }
}

pub fn format_trace_rx_event(channel: u8, uuid: &str, bytes: &[u8]) -> PassiveTraceEvent {
    let summary = if channel == FAST_PAIR_RFCOMM_CHANNEL {
        if let Some(batt) = parse_fast_pair_battery_message(bytes) {
            format!(
                "Fast Pair battery L:{} R:{} C:{} ({}B)",
                format_component(batt.left),
                format_component(batt.right),
                format_component(batt.case),
                bytes.len()
            )
        } else {
            format!("{} bytes received (read-only)", bytes.len())
        }
    } else {
        format!("{} bytes received (read-only)", bytes.len())
    };
    PassiveTraceEvent {
        timestamp_ms: now_epoch_ms(),
        channel,
        uuid: uuid.to_string(),
        direction: "RX".to_string(),
        summary,
        hex: format_hex(bytes),
    }
}

/// Host-side system EQ availability (separate from headset RFCOMM EQ writes).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HostDspStatus {
    pub available: bool,
    pub backend: String,
    pub status: String,
    pub active: bool,
    #[serde(default)]
    pub config_path: Option<String>,
    #[serde(default)]
    pub blackhole_detected: bool,
    #[serde(default)]
    pub au_lab_detected: bool,
}

pub fn detect_host_dsp_status() -> HostDspStatus {
    #[cfg(target_os = "windows")]
    {
        let apo_dir = std::path::Path::new(r"C:\Program Files\EqualizerAPO\config");
        let apo_cfg = apo_dir.join("config.txt");
        let detected = apo_dir.exists();
        return HostDspStatus {
            available: detected,
            backend: "Equalizer APO".to_string(),
            status: if apo_cfg.exists() {
                "Equalizer APO detected — ready to write live siren_realme_eq.txt".to_string()
            } else if detected {
                "Equalizer APO config folder detected — export siren_realme_eq.txt".to_string()
            } else {
                "Equalizer APO not detected — Save-As fallback available".to_string()
            },
            active: false,
            config_path: if detected {
                Some(apo_dir.to_string_lossy().to_string())
            } else {
                None
            },
            blackhole_detected: false,
            au_lab_detected: false,
        };
    }
    #[cfg(target_os = "macos")]
    {
        let hal_dir = std::path::Path::new("/Library/Audio/Plug-Ins/HAL");
        let blackhole_detected = std::fs::read_dir(hal_dir)
            .ok()
            .map(|entries| {
                entries
                    .flatten()
                    .any(|e| e.file_name().to_string_lossy().to_lowercase().contains("blackhole"))
            })
            .unwrap_or(false);
        let au_lab_detected = std::path::Path::new("/Applications/AU Lab.app").exists()
            || std::path::Path::new("/System/Applications/Utilities/Audio MIDI Setup.app").exists();
        let status = if blackhole_detected {
            "BlackHole driver detected — route output through AU Lab (AUNBandEQ)".to_string()
        } else {
            "Host DSP unavailable — install BlackHole 2ch + AU Lab or eqMac/SoundSource".to_string()
        };
        return HostDspStatus {
            available: blackhole_detected,
            backend: "CoreAudio".to_string(),
            status,
            active: false,
            config_path: if blackhole_detected {
                Some(hal_dir.to_string_lossy().to_string())
            } else {
                None
            },
            blackhole_detected,
            au_lab_detected,
        };
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        HostDspStatus {
            available: false,
            backend: "System Audio".to_string(),
            status: "Host DSP unavailable on this platform".to_string(),
            active: false,
            config_path: None,
            blackhole_detected: false,
            au_lab_detected: false,
        }
    }
}

/// Exact OPOv1 framing constants from `samiifound/Earshot` (`buds_protocol.py`)
/// LIVE-VERIFIED against `realme Buds T310` (`98-47-44-e9-22-a2`, FW `1.1.0.45`) on `ch.6`.
///
/// Frame layout (little-endian, NO trailing checksum byte):
///   `[0xAA, varint7_le(len(body)), 0x00, 0x00, cmd_lo, cmd_hi, seq, payload_len_lo, payload_len_hi, ...payload]`
/// where `body` starts at the `0x00, 0x00` reserved bytes (`len(body) >= 7`).
pub const OPOV1_SYNC_BYTE: u8 = 0xaa;
pub const OPOV1_CMD_HELLO: u16 = 0x0100;
pub const OPOV1_CMD_QUERY_FIRMWARE: u16 = 0x0105;
pub const OPOV1_CMD_QUERY_BATTERY: u16 = 0x0106;
pub const OPOV1_CMD_QUERY_GESTURES: u16 = 0x0108;
pub const OPOV1_CMD_QUERY_IN_EAR: u16 = 0x0109;
pub const OPOV1_CMD_QUERY_COLORWAY: u16 = 0x010b;
pub const OPOV1_CMD_QUERY_ANC: u16 = 0x010c;
#[allow(dead_code)]
pub const OPOV1_CMD_QUERY_FEATURES: u16 = 0x010d;
pub const OPOV1_CMD_QUERY_EQ: u16 = 0x010f;
pub const OPOV1_CMD_QUERY_VOL_ENHANCER: u16 = 0x0110;
pub const OPOV1_CMD_QUERY_DUAL_DEVICES: u16 = 0x0112;
pub const OPOV1_CMD_QUERY_CUSTOM_EQ: u16 = 0x0122;
pub const OPOV1_PUSH_NOTIFY: u16 = 0x0204;
pub const OPOV1_CMD_FIND_MY: u16 = 0x0400;
pub const OPOV1_CMD_SET_GESTURE: u16 = 0x0401;
pub const OPOV1_CMD_SET_SWITCH: u16 = 0x0403;
pub const OPOV1_CMD_SET_ANC: u16 = 0x0404;
pub const OPOV1_CMD_SET_EQ: u16 = 0x0406;
pub const OPOV1_CMD_SET_VOL_ENHANCER: u16 = 0x0407;
pub const OPOV1_CMD_SET_DUAL_ACTION: u16 = 0x040b;
#[allow(dead_code)]
pub const OPOV1_CMD_SET_CUSTOM_EQ: u16 = 0x0418;
pub const OPOV1_CMD_AUTH: u16 = 0x8500;

pub const OPOV1_RSP_HELLO: u16 = 0x8100;
pub const OPOV1_RSP_QUERY_FIRMWARE: u16 = 0x8105;
pub const OPOV1_RSP_QUERY_BATTERY: u16 = 0x8106;
pub const OPOV1_RSP_QUERY_GESTURES: u16 = 0x8108;
pub const OPOV1_RSP_QUERY_IN_EAR: u16 = 0x8109;
pub const OPOV1_RSP_QUERY_COLORWAY: u16 = 0x810b;
pub const OPOV1_RSP_QUERY_ANC: u16 = 0x810c;
pub const OPOV1_RSP_QUERY_FEATURES: u16 = 0x810d;
pub const OPOV1_RSP_QUERY_EQ: u16 = 0x810f;
pub const OPOV1_RSP_QUERY_VOL_ENHANCER: u16 = 0x8110;
pub const OPOV1_RSP_QUERY_DUAL_DEVICES: u16 = 0x8112;
pub const OPOV1_RSP_QUERY_CUSTOM_EQ: u16 = 0x8122;
pub const OPOV1_RSP_ACK_FIND_MY: u16 = 0x8400;
pub const OPOV1_RSP_ACK_GESTURE: u16 = 0x8401;
pub const OPOV1_RSP_ACK_SWITCH: u16 = 0x8403;
pub const OPOV1_RSP_ACK_ANC: u16 = 0x8404;
pub const OPOV1_RSP_ACK_EQ: u16 = 0x8406;
pub const OPOV1_RSP_ACK_VOL_ENHANCER: u16 = 0x8407;
pub const OPOV1_RSP_ACK_DUAL_ACTION: u16 = 0x840b;
#[allow(dead_code)]
pub const OPOV1_RSP_ACK_CUSTOM_EQ: u16 = 0x8418;

// OPOv1 Switch IDs (0x010D / 0x0403)
pub const OPOV1_SWITCH_GAME_MODE: u8 = 0x06;
pub const OPOV1_SWITCH_VOICE_ENHANCE: u8 = 0x09;
pub const OPOV1_SWITCH_DUAL_DEVICE: u8 = 0x11;
pub const OPOV1_SWITCH_WIND_REDUCTION: u8 = 0x1a;
pub const OPOV1_SWITCH_SPATIAL_AUDIO: u8 = 0x1b;

// OPOv1 ANC mode / strength bytes (0x010C / 0x0404)
pub const OPOV1_ANC_OFF: u8 = 0x01;
pub const OPOV1_ANC_TRANSPARENCY: u8 = 0x02;
pub const OPOV1_ANC_MIN: u8 = 0x04;
pub const OPOV1_ANC_MAX: u8 = 0x08;
pub const OPOV1_ANC_MODERATE: u8 = 0x10;

pub const OPOV1_GESTURE_ACTIONS: &[u8] = &[
    0x1f, 0x1b, 0x1a, 0x11, 0x0d, 0x0c, 0x0b, 0x08, 0x06, 0x05, 0x04, 0x03, 0x01, 0x00,
];
pub const OPOV1_TOUCH_AREA: u8 = 0x01;

pub const OPOV1_AUTH_TOKEN: &[u8] = &[0x00, 0xb5, 0x50, 0xa0, 0x69];

/// Build an OPOv1 frame matching `samiifound/Earshot`'s `BudsProtocol.build_frame`.
pub fn build_opov1_frame(seq: u8, command: u16, payload: &[u8]) -> Vec<u8> {
    let mut body = Vec::with_capacity(7 + payload.len());
    body.extend_from_slice(&0u16.to_le_bytes());
    body.extend_from_slice(&command.to_le_bytes());
    body.push(seq);
    body.extend_from_slice(&(payload.len() as u16).to_le_bytes());
    body.extend_from_slice(payload);

    let mut frame = Vec::with_capacity(2 + body.len());
    frame.push(OPOV1_SYNC_BYTE);
    let mut len = body.len();
    while len >= 0x80 {
        frame.push(((len & 0x7f) as u8) | 0x80);
        len >>= 7;
    }
    frame.push(len as u8);
    frame.extend_from_slice(&body);
    frame
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedOpov1Frame {
    pub cmd: u16,
    pub seq: u8,
    pub payload: Vec<u8>,
}

/// Parse one or more OPOv1 frames (`0xAA` sync + 7-bit LEB128 length, no checksum).
pub fn parse_opov1_frames(data: &[u8]) -> Vec<ParsedOpov1Frame> {
    let mut out = Vec::new();
    let mut start = 0usize;
    while start < data.len() {
        if data[start] != OPOV1_SYNC_BYTE {
            start += 1;
            continue;
        }
        let mut length = 0usize;
        let mut shift = 0u32;
        let mut at = start + 1;
        let mut finished = false;
        while at < data.len() && shift < 21 {
            let b = data[at];
            length |= ((b & 0x7f) as usize) << shift;
            shift += 7;
            at += 1;
            if b < 0x80 {
                finished = true;
                break;
            }
        }
        if !finished {
            break;
        }
        if at + length > data.len() {
            break;
        }
        if length >= 7 {
            let body = &data[at..at + length];
            let cmd = u16::from_le_bytes([body[2], body[3]]);
            let seq = body[4];
            let size = u16::from_le_bytes([body[5], body[6]]) as usize;
            let end = (7 + size).min(body.len());
            out.push(ParsedOpov1Frame {
                cmd,
                seq,
                payload: body[7..end].to_vec(),
            });
        }
        start = at + length;
    }
    out
}

/// Detected hardware colorway decoded from OPOv1 `0x810B`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Opov1Colorway {
    pub code: u8,
    pub name: String,
    pub accent_hex: String,
    #[serde(default)]
    pub accent_secondary_hex: Option<String>,
}

/// Decoded unsolicited OPOv1 `0x0204` push notification.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Opov1PushEvent {
    Battery(Opov1Battery),
    AncByte(u8),
    InEar { left: bool, right: bool },
    Unknown { kind: u8 },
}

pub fn decode_opov1_abilities_bitmap(payload: &[u8]) -> Option<u32> {
    if payload.len() >= 5 && payload[0] == 0x00 {
        return Some(u32::from_le_bytes([
            payload[1], payload[2], payload[3], payload[4],
        ]));
    }
    if payload.len() >= 4 && payload[0] == 0x00 {
        return Some(u16::from_le_bytes([payload[1], payload[2]]) as u32);
    }
    None
}

pub fn decode_opov1_in_ear(payload: &[u8]) -> Option<(bool, bool)> {
    if payload.len() < 3 || payload[0] != 0x00 {
        return None;
    }
    // Support `[0x00, count, left, right]` or `[0x00, left, right]`.
    if payload.len() >= 4 && payload[1] == 0x02 {
        return Some((payload[2] != 0, payload[3] != 0));
    }
    Some((payload[1] != 0, payload[2] != 0))
}

pub fn decode_opov1_colorway(payload: &[u8]) -> Option<Opov1Colorway> {
    if payload.is_empty() {
        return None;
    }
    let code = if payload.len() >= 2 && payload[0] == 0x00 {
        payload[1]
    } else if payload.len() == 1 {
        payload[0]
    } else {
        return None;
    };
    let colorway = match code {
        0x01 => Opov1Colorway {
            code,
            name: "Agile White".to_string(),
            accent_hex: "#E4E4E7".to_string(),
            accent_secondary_hex: Some("#A1A1AA".to_string()),
        },
        0x0a => Opov1Colorway {
            code,
            name: "Monet Lavender".to_string(),
            accent_hex: "#C8C3F7".to_string(),
            accent_secondary_hex: Some("#D977E0".to_string()),
        },
        _ => Opov1Colorway {
            code,
            name: "Vibrant Black".to_string(),
            accent_hex: "#F4F4F5".to_string(),
            accent_secondary_hex: None,
        },
    };
    Some(colorway)
}

pub fn switch_key_name(switch_id: u8) -> Option<&'static str> {
    match switch_id {
        OPOV1_SWITCH_GAME_MODE => Some("game"),
        OPOV1_SWITCH_VOICE_ENHANCE => Some("voice"),
        OPOV1_SWITCH_DUAL_DEVICE => Some("dual"),
        OPOV1_SWITCH_WIND_REDUCTION => Some("wind"),
        OPOV1_SWITCH_SPATIAL_AUDIO => Some("spatial"),
        _ => None,
    }
}

pub fn decode_opov1_switches(payload: &[u8]) -> std::collections::HashMap<String, bool> {
    let mut map = std::collections::HashMap::new();
    if payload.len() < 3 || payload[0] != 0x00 {
        return map;
    }
    let count = payload[1] as usize;
    let data = &payload[2..];
    let limit = (count * 2).min(data.len().saturating_sub(data.len() % 2));
    for pair in data[..limit].chunks_exact(2) {
        if let Some(key) = switch_key_name(pair[0]) {
            map.insert(key.to_string(), pair[1] != 0);
        }
    }
    map
}

pub fn decode_opov1_vol_enhancer(payload: &[u8]) -> Option<bool> {
    if payload.len() >= 2 && payload[0] == 0x00 {
        return Some(payload[1] != 0);
    }
    None
}

pub fn decode_opov1_custom_eq_slots(payload: &[u8]) -> Option<u8> {
    if payload.len() >= 2 && payload[0] == 0x00 {
        return Some(payload[1]);
    }
    None
}

pub fn decode_opov1_push_event(payload: &[u8]) -> Opov1PushEvent {
    if payload.len() < 2 {
        return Opov1PushEvent::Unknown { kind: 0 };
    }
    let kind = payload[0];
    let rest = &payload[1..];
    match kind {
        0x01 | 0x06 => {
            if let Some(batt) = decode_opov1_battery(rest) {
                Opov1PushEvent::Battery(batt)
            } else {
                Opov1PushEvent::Unknown { kind }
            }
        }
        0x02 | 0x0c => {
            if let Some(&mode_b) = rest.last() {
                if matches!(mode_b, 0x01 | 0x02 | 0x04 | 0x08 | 0x10 | 0x20) {
                    return Opov1PushEvent::AncByte(mode_b);
                }
            }
            Opov1PushEvent::Unknown { kind }
        }
        0x03 | 0x09 if rest.len() >= 2 => Opov1PushEvent::InEar {
            left: rest[0] != 0,
            right: rest[1] != 0,
        },
        _ => Opov1PushEvent::Unknown { kind },
    }
}

pub fn build_opov1_anc_strength_frame(seq: u8, mode_byte: u8) -> Result<Vec<u8>, String> {
    if !matches!(
        mode_byte,
        OPOV1_ANC_OFF | OPOV1_ANC_TRANSPARENCY | OPOV1_ANC_MIN | OPOV1_ANC_MAX | OPOV1_ANC_MODERATE
    ) {
        return Err(format!("Unsupported OPOv1 ANC mode byte: 0x{mode_byte:02x}"));
    }
    Ok(build_opov1_frame(seq, OPOV1_CMD_SET_ANC, &[0x01, 0x01, mode_byte]))
}

pub fn build_opov1_switch_frame(seq: u8, switch_id: u8, enabled: bool) -> Vec<u8> {
    build_opov1_frame(
        seq,
        OPOV1_CMD_SET_SWITCH,
        &[0x01, switch_id, if enabled { 0x01 } else { 0x00 }],
    )
}

pub fn build_opov1_set_eq_frame(seq: u8, preset_id: u8) -> Vec<u8> {
    build_opov1_frame(seq, OPOV1_CMD_SET_EQ, &[preset_id])
}

pub fn build_opov1_vol_enhancer_frame(seq: u8, enabled: bool) -> Vec<u8> {
    build_opov1_frame(
        seq,
        OPOV1_CMD_SET_VOL_ENHANCER,
        &[if enabled { 0x01 } else { 0x00 }],
    )
}

pub fn build_opov1_dual_action_frame(seq: u8, host_name: &str, connect: bool) -> Vec<u8> {
    let name_bytes = host_name.as_bytes();
    let mut payload = Vec::with_capacity(3 + name_bytes.len());
    payload.push(if connect { 0x01 } else { 0x02 });
    payload.push(name_bytes.len().min(64) as u8);
    payload.extend_from_slice(&name_bytes[..name_bytes.len().min(64)]);
    build_opov1_frame(seq, OPOV1_CMD_SET_DUAL_ACTION, &payload)
}

/// Adaptive polling interval helper (`3s` active T310 hub, `15s` background,
/// automatic exponential backoff on contention / failures).
#[allow(dead_code)]
pub fn adaptive_poll_interval_ms(
    is_active_hub_t310: bool,
    has_contention: bool,
    consecutive_failures: u32,
) -> u64 {
    if has_contention || consecutive_failures > 0 {
        return opov1_backoff_ms(consecutive_failures.max(1));
    }
    if is_active_hub_t310 {
        3_000
    } else {
        15_000
    }
}

/// Build an experimental Earshot/OPOv1 ANC mode frame (`CMD_SET_ANC = 0x0404`).
/// Mode values: `OFF = 0x01`, `TRANSPARENCY = 0x02`, `ANC_MAX = 0x08`.
/// Still unverified on `realme Buds T310` (`RMA2303`); gated behind `experimental_writes`.
pub fn build_opov1_anc_frame(seq: u8, mode: &str) -> Result<Vec<u8>, String> {
    let mode_byte = match super::normalize_anc_mode(mode)? {
        "normal" => 0x01,
        "transparency" => 0x02,
        "noiseCanceling" => 0x08, // ANC_MAX per Earshot buds_protocol.py
        other => return Err(format!("Unsupported ANC mode: {other}")),
    };
    Ok(build_opov1_frame(seq, OPOV1_CMD_SET_ANC, &[0x01, 0x01, mode_byte]))
}

/// Structured per-bud battery reading decoded from OPOv1 `0x8106`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Opov1Battery {
    pub left: Option<u8>,
    pub right: Option<u8>,
    pub case: Option<u8>,
    pub charging_any: bool,
}

pub fn decode_opov1_battery(payload: &[u8]) -> Option<Opov1Battery> {
    let mut slice = payload;
    if slice.len() >= 3 && slice[0] == 0x00 && matches!(slice[1], 1..=4) {
        slice = &slice[2..];
    } else if slice.first().is_some_and(|b| matches!(b, 1..=4)) {
        slice = &slice[1..];
    }
    let mut out = Opov1Battery {
        left: None,
        right: None,
        case: None,
        charging_any: false,
    };
    let mut found = false;
    for pair in slice.chunks_exact(2) {
        let part = pair[0];
        let val = pair[1];
        let lvl = val & 0x7f;
        let chg = (val & 0x80) != 0;
        if lvl > 100 {
            continue;
        }
        match part {
            1 => {
                out.left = Some(lvl);
                out.charging_any |= chg;
                found = true;
            }
            2 => {
                out.right = Some(lvl);
                out.charging_any |= chg;
                found = true;
            }
            3 => {
                // `0` indicates case lid closed / not reporting on T310.
                out.case = if lvl > 0 { Some(lvl) } else { None };
                if lvl > 0 {
                    out.charging_any |= chg;
                }
            }
            4 => {
                out.left = Some(lvl);
                out.right = Some(lvl);
                out.charging_any |= chg;
                found = true;
            }
            _ => {}
        }
    }
    if found { Some(out) } else { None }
}

/// Decode Earshot `RSP_QUERY_BATTERY` (`0x8106`) payload into compact `L/R/C` summary.
pub fn decode_opov1_battery_summary(payload: &[u8]) -> Option<String> {
    let b = decode_opov1_battery(payload)?;
    let mut parts = Vec::new();
    if let Some(l) = b.left {
        parts.push(format!("L:{l}%"));
    }
    if let Some(r) = b.right {
        parts.push(format!("R:{r}%"));
    }
    if let Some(c) = b.case {
        parts.push(format!("C:{c}%"));
    }
    Some(parts.join(" "))
}

/// Decode Earshot `RSP_QUERY_DUAL_DEVICES` (`0x8112`) paired/connected device list.
/// Layout: `[status(0x00), count, ...(mac_le[6], size, state(0x02=conn), flags(0x01=this), name_len, utf8_name)]`
pub fn decode_opov1_dual_devices(payload: &[u8]) -> Vec<(String, bool, bool)> {
    if payload.len() < 2 || payload[0] != 0x00 {
        return Vec::new();
    }
    let count = payload[1] as usize;
    let mut at = 2usize;
    let mut out = Vec::new();
    for _ in 0..count {
        if at + 7 > payload.len() {
            break;
        }
        let size = payload[at + 6] as usize;
        let entry_start = at + 7;
        if size < 3 || entry_start + size > payload.len() {
            break;
        }
        let entry = &payload[entry_start..entry_start + size];
        let connected = entry[0] == 0x02;
        let is_this = (entry[1] & 0x01) != 0;
        let name_len = entry[2] as usize;
        let name_end = (3 + name_len).min(entry.len());
        let name = String::from_utf8_lossy(&entry[3..name_end])
            .trim_end_matches('\0')
            .trim()
            .to_string();
        if !name.is_empty() {
            out.push((name, connected, is_this));
        }
        at = entry_start + size;
    }
    out
}

/// Structured paired/connected host entry decoded from OPOv1 `0x8112`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PairedHostEntry {
    pub name: String,
    pub connected: bool,
    pub is_this_device: bool,
}

/// Structured touch control binding decoded from OPOv1 `0x8108`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TouchBindingEntry {
    pub side: String,
    pub gesture: String,
    pub action_code: u8,
    pub action_label: String,
}

pub fn gesture_action_label(code: u8) -> &'static str {
    match code {
        0x00 => "None",
        0x01 => "Play / Pause",
        0x03 | 0x04 => "Voice Assistant",
        0x05 => "Previous Track",
        0x06 => "Next Track",
        0x08 => "Switch Noise Control",
        0x0b => "Volume Up",
        0x0c => "Volume Down",
        0x0d => "Switch Device",
        0x11 => "Game Mode",
        0x1a | 0x1b => "AI Translate",
        0x1f => "AI Assistant",
        _ => "Unknown Action",
    }
}

fn gesture_side_byte(side: &str) -> Result<u8, String> {
    match side.trim().to_ascii_lowercase().as_str() {
        "left" | "l" => Ok(0x01),
        "right" | "r" => Ok(0x02),
        other => Err(format!("Unsupported earbud side: {other}")),
    }
}

fn gesture_kind_byte(gesture: &str) -> Result<u8, String> {
    match gesture.trim().to_ascii_lowercase().as_str() {
        "double" | "double_tap" | "double-tap" => Ok(0x02),
        "triple" | "triple_tap" | "triple-tap" => Ok(0x03),
        "hold" | "press_hold" | "press-hold" => Ok(0x04),
        other => Err(format!("Unsupported touch gesture: {other}")),
    }
}

pub fn build_opov1_query_gestures_frame(seq: u8) -> Vec<u8> {
    let mut payload = Vec::with_capacity(1 + OPOV1_GESTURE_ACTIONS.len());
    payload.push(OPOV1_GESTURE_ACTIONS.len() as u8);
    payload.extend_from_slice(OPOV1_GESTURE_ACTIONS);
    build_opov1_frame(seq, OPOV1_CMD_QUERY_GESTURES, &payload)
}

pub fn build_opov1_set_gesture_frame(
    seq: u8,
    side: &str,
    gesture: &str,
    action_code: u8,
) -> Result<Vec<u8>, String> {
    let side_b = gesture_side_byte(side)?;
    let gesture_b = gesture_kind_byte(gesture)?;
    Ok(build_opov1_frame(
        seq,
        OPOV1_CMD_SET_GESTURE,
        &[0x01, side_b, OPOV1_TOUCH_AREA, gesture_b, action_code],
    ))
}

/// Decode Earshot `RSP_QUERY_GESTURES` (`0x8108`) payload:
/// `[status(0x00), count, ...(side, area(0x01), gesture, action_code)]`.
pub fn decode_opov1_gestures(payload: &[u8]) -> Vec<TouchBindingEntry> {
    if payload.len() < 2 || payload[0] != 0x00 {
        return Vec::new();
    }
    let count = payload[1] as usize;
    let data = &payload[2..];
    let limit = (count * 4).min(data.len().saturating_sub(data.len() % 4));
    let mut out = Vec::new();
    for chunk in data[..limit].chunks_exact(4) {
        let side = match chunk[0] {
            0x01 => "left",
            0x02 => "right",
            _ => continue,
        };
        if chunk[1] != OPOV1_TOUCH_AREA {
            continue;
        }
        let gesture = match chunk[2] {
            0x02 => "double",
            0x03 => "triple",
            0x04 => "hold",
            _ => continue,
        };
        let action_code = chunk[3];
        out.push(TouchBindingEntry {
            side: side.to_string(),
            gesture: gesture.to_string(),
            action_code,
            action_label: gesture_action_label(action_code).to_string(),
        });
    }
    out
}

pub fn parse_opov1_gesture_ack_status(bytes: &[u8]) -> Option<u8> {
    parse_opov1_frames(bytes)
        .into_iter()
        .find(|f| f.cmd == OPOV1_RSP_ACK_GESTURE)
        .and_then(|f| f.payload.first().copied())
}

/// Decode Earshot `RSP_QUERY_FIRMWARE` (`0x8105`) ASCII triples (`part,kind,ver,...`).
pub fn decode_opov1_firmware_summary(payload: &[u8]) -> Option<String> {
    if payload.len() < 3 || payload[0] != 0x00 {
        return None;
    }
    let text = String::from_utf8_lossy(&payload[2..]);
    let words: Vec<&str> = text.trim_end_matches('\0').split(',').collect();
    let mut out = Vec::new();
    for chunk in words.chunks_exact(3) {
        if chunk[1] == "2" {
            let label = match chunk[0] {
                "1" => "L",
                "2" => "R",
                "3" => "C",
                _ => continue,
            };
            out.push(format!("{label}:{}", chunk[2]));
        }
    }
    if out.is_empty() {
        None
    } else {
        Some(out.join(" "))
    }
}

/// Decode Earshot `RSP_QUERY_ANC` (`0x810C`) mode byte.
pub fn decode_opov1_anc_summary(payload: &[u8]) -> Option<String> {
    if payload.len() < 4 || payload[0] != 0x00 || payload[1] != 0x01 {
        return None;
    }
    let name = match payload[3] {
        0x01 => "Off",
        0x02 => "Transparency",
        0x04 => "ANC Mild",
        0x08 => "ANC Max",
        0x10 => "ANC Moderate",
        0x20 => "ANC Smart",
        other => return Some(format!("Unknown (0x{other:02x})")),
    };
    Some(name.to_string())
}

/// Build an experimental OPOv1 Find My / Ring frame (`0x0400`).
/// Targets: `left` (0x01), `right` (0x02), `both` (0x03), `case` (0x04).
pub fn build_opov1_find_my_frame(seq: u8, target: &str) -> Result<Vec<u8>, String> {
    let target_byte = match target.trim().to_ascii_lowercase().as_str() {
        "left" | "l" => 0x01,
        "right" | "r" => 0x02,
        "both" | "all" => 0x03,
        "case" => 0x04,
        other => return Err(format!("Unsupported locate target for earbuds: {other}")),
    };
    Ok(build_opov1_frame(
        seq,
        OPOV1_CMD_FIND_MY,
        &[0x01, target_byte, 0x01],
    ))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LocateAckClass {
    Acked,
    UnsupportedOnFirmware(u8),
    NoResponse,
}

/// Classify an inbound OPOv1 response packet for `0x8400` Find My ACK status.
pub fn classify_opov1_find_my_response(bytes: &[u8]) -> LocateAckClass {
    for frame in parse_opov1_frames(bytes) {
        if frame.cmd == OPOV1_RSP_ACK_FIND_MY {
            return match frame.payload.first().copied() {
                Some(0x00) => LocateAckClass::Acked,
                Some(code) => LocateAckClass::UnsupportedOnFirmware(code),
                None => LocateAckClass::NoResponse,
            };
        }
    }
    LocateAckClass::NoResponse
}

/// Inspect an inbound OPOv1 response packet for `0x8404` ANC ACK status (`0x00` = OK).
#[allow(dead_code)]
pub fn parse_opov1_ack_status(bytes: &[u8]) -> Option<u8> {
    parse_opov1_frames(bytes)
        .into_iter()
        .find(|f| f.cmd == OPOV1_RSP_ACK_ANC)
        .and_then(|f| f.payload.first().copied())
}

/// Structured result of the opt-in read-only `ch.6` OPOv1 query/handshake probe.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Opov1ProbeReport {
    pub ch6_opened: bool,
    pub hello_acked: bool,
    pub battery_reply: Option<String>,
    pub firmware_reply: Option<String>,
    pub anc_reply: Option<String>,
    pub summary: String,
    pub trace: PassiveTraceSnapshot,
}

/// Map an optional OS accessory battery lookup into `(battery, charging, reported)`.
/// Returns `(0, false, false)` when the OS reports no entry so callers never
/// reuse a stale cached percentage.
#[allow(dead_code)]
fn resolve_os_battery_snapshot(reading: Option<(u8, bool)>) -> (u8, bool, bool) {
    match reading {
        Some((pct, charging)) => (pct.min(100), charging, true),
        None => (0, false, false),
    }
}

#[allow(dead_code)]
pub struct RealmeDriver {
    address: Option<String>,
    telemetry: HeadsetTelemetry,
    trace_channel_open: bool,
    vendor_channel_open: bool,
    vendor_handshake_done: bool,
    last_opov1_attempt_ms: u64,
    consecutive_opov1_failures: u32,
    opov1_seq: u8,
    experimental_writes: bool,
    trace: PassiveTraceSnapshot,
}

const OPOV1_RETRY_BASE_MS: u64 = 10_000;
const OPOV1_RETRY_MAX_MS: u64 = 60_000;
const CH6_FAST_RETRY_BASE_MS: [u64; 3] = [400, 1000, 2200];

/// Returns true when an IOBluetooth / WinRT error indicates another host or process
/// is likely holding the vendor RFCOMM control socket.
fn is_contention_error(err: &str) -> bool {
    let lower = err.to_lowercase();
    lower.contains("0xe00002bc")
        || lower.contains("0xe00002d5")
        || lower.contains("0xe00002d6")
        || lower.contains("busy")
        || lower.contains("already open")
        || lower.contains("in use")
}

/// Returns true when an open error warrants a short in-flight retry after releasing
/// any lingering handle.
fn is_transient_ch6_error(err: &str) -> bool {
    if is_contention_error(err) {
        return true;
    }
    let lower = err.to_lowercase();
    lower.contains("0xe00002e7")
        || lower.contains("0xe00002c0")
        || lower.contains("timeout")
        || lower.contains("reset")
        || lower.contains("not open")
}

/// Jittered short retry delay (`400ms`, `1000ms`, `2200ms` ±15%).
fn ch6_jittered_backoff_ms(attempt_idx: usize, seed: u64) -> u64 {
    let base = CH6_FAST_RETRY_BASE_MS
        .get(attempt_idx)
        .copied()
        .unwrap_or(*CH6_FAST_RETRY_BASE_MS.last().unwrap());
    let span = (base * 15) / 100;
    let mixed = seed
        .wrapping_mul(6364136223846793005)
        .wrapping_add(1442695040888963407);
    let offset = (mixed % (span.saturating_mul(2).max(1) + 1)) as i64 - span as i64;
    (base as i64 + offset).max(100) as u64
}

/// Bounded exponential backoff: 10s → 20s → 40s → 60s cap.
fn opov1_backoff_ms(consecutive_failures: u32) -> u64 {
    if consecutive_failures <= 1 {
        return OPOV1_RETRY_BASE_MS;
    }
    let shift = (consecutive_failures - 1).min(4);
    OPOV1_RETRY_BASE_MS
        .saturating_mul(1u64 << shift)
        .min(OPOV1_RETRY_MAX_MS)
}

fn should_retry_opov1(
    linked: bool,
    vendor_open: bool,
    needs_hydration: bool,
    last_attempt_ms: u64,
    consecutive_failures: u32,
    now_ms: u64,
) -> bool {
    if !linked {
        return false;
    }
    if vendor_open && !needs_hydration {
        return false;
    }
    if last_attempt_ms == 0 {
        return true;
    }
    now_ms.saturating_sub(last_attempt_ms) >= opov1_backoff_ms(consecutive_failures)
}

#[allow(dead_code)]
impl RealmeDriver {
    pub fn new() -> Self {
        let enabled = bt_trace_enabled();
        let mut trace = PassiveTraceSnapshot::default();
        trace.enabled = enabled;
        if enabled {
            trace.fast_pair_status = "Idle (waiting for connection)".to_string();
            trace.vendor_status = "Observed in SDP · write-gated (not opened)".to_string();
        }
        Self {
            address: None,
            telemetry: HeadsetTelemetry {
                battery: 0,
                battery_reported: false,
                battery_left: None,
                battery_right: None,
                battery_case: None,
                charging: false,
                anc_mode: "normal".to_string(),
                eq_bands: [0; EQ_BAND_COUNT],
                codec: "OPOv1 · RFCOMM ch.6 (idle)".to_string(),
                link_state: "disconnected".to_string(),
                device_name: String::new(),
                device_model: "T310".to_string(),
                firmware: "—".to_string(),
                dual_connections: false,
                secondary_device: SecondaryDeviceStatus::default(),
                primary_host_name: super::read_host_name_cross_platform(),
                active_eq_preset_id: None,
                paired_hosts: Vec::new(),
                touch_bindings: Vec::new(),
                telemetry_stale: false,
                last_opov1_error: None,
                abilities_bitmap: None,
                in_ear_left: None,
                in_ear_right: None,
                colorway: None,
                anc_level_byte: None,
                switches: std::collections::HashMap::new(),
                volume_enhancer: None,
                custom_eq_slots: None,
            },
            trace_channel_open: false,
            vendor_channel_open: false,
            vendor_handshake_done: false,
            last_opov1_attempt_ms: 0,
            consecutive_opov1_failures: 0,
            opov1_seq: 0,
            experimental_writes: false,
            trace,
        }
    }

    fn next_seq(&mut self) -> u8 {
        self.opov1_seq = (self.opov1_seq % 255) + 1;
        self.opov1_seq
    }

    /// Opt-in read-only OPOv1 `ch.6` handshake & status query harness.
    /// Sends ONLY `CMD_HELLO`, `CMD_AUTH`, and `CMD_QUERY_*` (zero `CMD_SET_*` writes).
    pub fn probe_ch6_readonly(&mut self) -> Result<Opov1ProbeReport, String> {
        if !self.experimental_writes {
            return Err(
                "Enable Experimental Writes (ch.6) in Settings or Diagnostics before probing ch.6"
                    .to_string(),
            );
        }
        let addr = self
            .address
            .clone()
            .ok_or_else(|| "realme Buds T310 is not connected".to_string())?;

        self.trace.enabled = true;
        #[cfg(target_os = "macos")]
        {
            if self.trace_channel_open {
                super::macos_ffi::close();
                self.trace_channel_open = false;
            }
            if !self.vendor_channel_open {
                super::macos_ffi::open_rfcomm_exact(&addr, VENDOR_RFCOMM_CHANNEL, 3000)?;
                self.vendor_channel_open = true;
                self.vendor_handshake_done = false;
                self.trace.vendor_status = "Connected to ch.6 (read-only query probe)".to_string();
            }

            let mut hello_acked = false;
            let mut battery_reply = None;
            let mut firmware_reply = None;
            let mut anc_reply = None;

            let queries: Vec<(&str, u16, &[u8])> = vec![
                ("OPOv1 HELLO", OPOV1_CMD_HELLO, &[]),
                ("OPOv1 AUTH", OPOV1_CMD_AUTH, OPOV1_AUTH_TOKEN),
                ("QUERY BATTERY", OPOV1_CMD_QUERY_BATTERY, &[]),
                ("QUERY FIRMWARE", OPOV1_CMD_QUERY_FIRMWARE, &[]),
                ("QUERY ANC", OPOV1_CMD_QUERY_ANC, &[0x01]),
                ("QUERY DUAL", OPOV1_CMD_QUERY_DUAL_DEVICES, &[]),
            ];

            for (label, cmd, payload) in queries {
                let seq = self.next_seq();
                let frame = build_opov1_frame(seq, cmd, payload);
                self.push_trace_event(PassiveTraceEvent {
                    timestamp_ms: now_epoch_ms(),
                    channel: VENDOR_RFCOMM_CHANNEL,
                    uuid: VENDOR_SPP_UUID.to_string(),
                    direction: "TX".to_string(),
                    summary: format!("{label} (0x{cmd:04x})"),
                    hex: format_hex(&frame),
                });
                super::macos_ffi::write(&frame, 2000)?;
                if let Ok(Some(rx)) = super::macos_ffi::read(512, 900) {
                    self.push_trace_event(format_trace_rx_event(
                        VENDOR_RFCOMM_CHANNEL,
                        VENDOR_SPP_UUID,
                        &rx,
                    ));
                    for parsed in parse_opov1_frames(&rx) {
                        match parsed.cmd {
                            OPOV1_RSP_HELLO => {
                                hello_acked = parsed.payload.first() == Some(&0x00);
                                self.vendor_handshake_done = hello_acked;
                            }
                            OPOV1_RSP_QUERY_BATTERY => {
                                battery_reply = decode_opov1_battery_summary(&parsed.payload);
                            }
                            OPOV1_RSP_QUERY_FIRMWARE => {
                                firmware_reply = decode_opov1_firmware_summary(&parsed.payload);
                            }
                            OPOV1_RSP_QUERY_ANC => {
                                anc_reply = decode_opov1_anc_summary(&parsed.payload);
                            }
                            _ => {}
                        }
                    }
                }
            }

            let summary = if hello_acked {
                format!(
                    "T310 answered OPOv1 HELLO · batt={} · fw={} · anc={}",
                    battery_reply.as_deref().unwrap_or("—"),
                    firmware_reply.as_deref().unwrap_or("—"),
                    anc_reply.as_deref().unwrap_or("—")
                )
            } else {
                "No OPOv1 0x8100 HELLO ACK received on ch.6 — keep ANC writes disabled".to_string()
            };
            self.trace.vendor_status = summary.clone();
            Ok(Opov1ProbeReport {
                ch6_opened: true,
                hello_acked,
                battery_reply,
                firmware_reply,
                anc_reply,
                summary,
                trace: self.trace.clone(),
            })
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = addr;
            Err("ch.6 OPOv1 probe harness is currently implemented on macOS only".to_string())
        }
    }

    pub fn set_experimental_writes(&mut self, enabled: bool) -> bool {
        self.experimental_writes = enabled;
        if enabled {
            self.trace.vendor_status =
                "Experimental writes unlocked (OPOv1 ch.6 · unverified)".to_string();
            self.push_trace_event(PassiveTraceEvent {
                timestamp_ms: now_epoch_ms(),
                channel: VENDOR_RFCOMM_CHANNEL,
                uuid: VENDOR_SPP_UUID.to_string(),
                direction: "INFO".to_string(),
                summary: "Experimental ch.6 ANC writes unlocked by user".to_string(),
                hex: String::new(),
            });
        } else {
            self.close_vendor_channel();
            self.trace.vendor_status =
                "Observed in SDP · write-gated (not opened, zero writes)".to_string();
            self.push_trace_event(PassiveTraceEvent {
                timestamp_ms: now_epoch_ms(),
                channel: VENDOR_RFCOMM_CHANNEL,
                uuid: VENDOR_SPP_UUID.to_string(),
                direction: "INFO".to_string(),
                summary: "Experimental ch.6 writes locked (read-only)".to_string(),
                hex: String::new(),
            });
        }
        self.experimental_writes
    }

    pub fn experimental_writes_enabled(&self) -> bool {
        self.experimental_writes
    }

    fn close_vendor_channel(&mut self) {
        #[cfg(target_os = "macos")]
        if self.vendor_channel_open {
            super::macos_ffi::close();
            self.vendor_channel_open = false;
            self.vendor_handshake_done = false;
        }
    }

    fn send_opov1_write_expect_ack(
        &mut self,
        cmd_label: &str,
        frame: Vec<u8>,
        expected_ack_cmd: u16,
    ) -> Result<(), String> {
        if !self.experimental_writes {
            return Err(format!(
                "Enable Experimental Writes (OPOv1 ch.6) in Settings before running {cmd_label}"
            ));
        }
        if self.telemetry.link_state != "connected" {
            return Err("realme Buds T310 is not connected".to_string());
        }
        let addr = self
            .address
            .clone()
            .ok_or_else(|| "realme Buds T310 is not connected".to_string())?;
        #[cfg(target_os = "macos")]
        {
            if self.trace_channel_open {
                super::macos_ffi::close();
                self.trace_channel_open = false;
            }
            if !self.vendor_channel_open {
                super::macos_ffi::open_rfcomm_exact(&addr, VENDOR_RFCOMM_CHANNEL, 3000)?;
                self.vendor_channel_open = true;
                self.vendor_handshake_done = false;
            }
            if !self.vendor_handshake_done {
                let hello = build_opov1_frame(self.next_seq(), OPOV1_CMD_HELLO, &[]);
                let _ = super::macos_ffi::write(&hello, 2000);
                let _ = super::macos_ffi::read(256, 700);
                let auth = build_opov1_frame(self.next_seq(), OPOV1_CMD_AUTH, OPOV1_AUTH_TOKEN);
                let _ = super::macos_ffi::write(&auth, 2000);
                let _ = super::macos_ffi::read(256, 700);
                self.vendor_handshake_done = true;
            }
            self.push_trace_event(PassiveTraceEvent {
                timestamp_ms: now_epoch_ms(),
                channel: VENDOR_RFCOMM_CHANNEL,
                uuid: VENDOR_SPP_UUID.to_string(),
                direction: "TX".to_string(),
                summary: cmd_label.to_string(),
                hex: format_hex(&frame),
            });
            super::macos_ffi::write(&frame, 2000)?;
            for _ in 0..4 {
                match super::macos_ffi::read(256, 850) {
                    Ok(Some(rx)) if !rx.is_empty() => {
                        self.push_trace_event(format_trace_rx_event(
                            VENDOR_RFCOMM_CHANNEL,
                            VENDOR_SPP_UUID,
                            &rx,
                        ));
                        for f in parse_opov1_frames(&rx) {
                            if f.cmd == expected_ack_cmd {
                                return match f.payload.first().copied() {
                                    Some(0x00) => Ok(()),
                                    Some(code) => Err(format!(
                                        "UNSUPPORTED ON FIRMWARE: T310 rejected {cmd_label} (0x{expected_ack_cmd:04x} status=0x{code:02x})"
                                    )),
                                    None => Err(format!(
                                        "Empty ACK payload for {cmd_label} (0x{expected_ack_cmd:04x})"
                                    )),
                                };
                            }
                        }
                    }
                    Ok(Some(_)) | Ok(None) => break,
                    Err(err) => {
                        self.close_vendor_channel();
                        return Err(format!("T310 ch.6 read failed: {err}"));
                    }
                }
            }
            Err(format!(
                "No 0x{expected_ack_cmd:04x} ACK received for {cmd_label}"
            ))
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = (addr, frame, expected_ack_cmd);
            Err(format!("{cmd_label} over OPOv1 ch.6 is currently implemented on macOS only"))
        }
    }

    pub fn set_opov1_switch(&mut self, switch_id: u8, enabled: bool) -> Result<(), String> {
        let key = switch_key_name(switch_id)
            .ok_or_else(|| format!("Unsupported OPOv1 switch ID: 0x{switch_id:02x}"))?;
        let frame = build_opov1_switch_frame(self.next_seq(), switch_id, enabled);
        self.send_opov1_write_expect_ack(
            &format!("SET SWITCH 0x{switch_id:02x} ({key}) -> {enabled}"),
            frame,
            OPOV1_RSP_ACK_SWITCH,
        )?;
        self.telemetry.switches.insert(key.to_string(), enabled);
        Ok(())
    }

    pub fn set_opov1_anc_strength(&mut self, mode_byte: u8) -> Result<(), String> {
        let frame = build_opov1_anc_strength_frame(self.next_seq(), mode_byte)?;
        self.send_opov1_write_expect_ack(
            &format!("SET ANC 0x0404 (byte 0x{mode_byte:02x})"),
            frame,
            OPOV1_RSP_ACK_ANC,
        )?;
        self.telemetry.anc_level_byte = Some(mode_byte);
        self.telemetry.anc_mode = match mode_byte {
            OPOV1_ANC_TRANSPARENCY => "transparency".to_string(),
            OPOV1_ANC_MIN | OPOV1_ANC_MAX | OPOV1_ANC_MODERATE => "noiseCanceling".to_string(),
            _ => "normal".to_string(),
        };
        Ok(())
    }

    pub fn set_opov1_eq_preset(&mut self, preset_id: u8) -> Result<(), String> {
        let frame = build_opov1_set_eq_frame(self.next_seq(), preset_id);
        self.send_opov1_write_expect_ack(
            &format!("SET EQ PRESET (0x0406) #{preset_id}"),
            frame,
            OPOV1_RSP_ACK_EQ,
        )?;
        self.telemetry.active_eq_preset_id = Some(preset_id);
        Ok(())
    }

    pub fn set_opov1_vol_enhancer(&mut self, enabled: bool) -> Result<(), String> {
        let frame = build_opov1_vol_enhancer_frame(self.next_seq(), enabled);
        self.send_opov1_write_expect_ack(
            &format!("SET VOL ENHANCER (0x0407) -> {enabled}"),
            frame,
            OPOV1_RSP_ACK_VOL_ENHANCER,
        )?;
        self.telemetry.volume_enhancer = Some(enabled);
        Ok(())
    }

    pub fn set_opov1_dual_device_action(
        &mut self,
        host_name: &str,
        connect: bool,
    ) -> Result<(), String> {
        let frame = build_opov1_dual_action_frame(self.next_seq(), host_name, connect);
        self.send_opov1_write_expect_ack(
            &format!(
                "DUAL DEVICE {} (0x040B) {host_name}",
                if connect { "CONNECT" } else { "DISCONNECT" }
            ),
            frame,
            OPOV1_RSP_ACK_DUAL_ACTION,
        )
    }

    pub fn active_address(&self) -> Option<&str> {
        self.address.as_deref()
    }

    /// Release stale RFCOMM handles and mark telemetry offline when the OS
    /// disconnects (or drops) the device, while keeping `self.address` so
    /// reconnecting in OS Bluetooth automatically re-hydrates.
    pub fn mark_os_disconnected(&mut self) {
        self.close_vendor_channel();
        self.close_passive_trace();
        self.telemetry.link_state = "disconnected".to_string();
        self.telemetry.battery = 0;
        self.telemetry.battery_reported = false;
        self.telemetry.battery_left = None;
        self.telemetry.battery_right = None;
        self.telemetry.battery_case = None;
        self.telemetry.charging = false;
        self.telemetry.codec = "OPOv1 · RFCOMM ch.6 (idle)".to_string();
        self.telemetry.secondary_device = SecondaryDeviceStatus::default();
        self.telemetry.telemetry_stale = false;
        self.last_opov1_attempt_ms = 0;
        self.consecutive_opov1_failures = 0;
    }

    /// Mark link back online when the OS reports the device reconnected so the
    /// next `ensure_opov1_live()` call re-opens `ch.6` and re-hydrates automatically.
    pub fn mark_os_connected(&mut self) {
        if self.telemetry.link_state != "connected" {
            self.telemetry.link_state = "connected".to_string();
            self.last_opov1_attempt_ms = 0;
            self.consecutive_opov1_failures = 0;
        }
    }

    /// Populate OS-reported identity before calling `connect_headset` so
    /// `pmset -g accps` battery lookup targets the exact connected device name.
    pub fn configure(&mut self, name: &str, address: &str, model: &str) {
        let trimmed_addr = address.trim();
        if !trimmed_addr.is_empty() {
            self.address = Some(trimmed_addr.to_string());
            self.trace.device_address = Some(trimmed_addr.to_string());
        }
        let trimmed_name = name.trim();
        if !trimmed_name.is_empty() {
            self.telemetry.device_name = trimmed_name.to_string();
        }
        let trimmed_model = model.trim();
        if !trimmed_model.is_empty() && trimmed_model != "BT" {
            self.telemetry.device_model = trimmed_model.to_string();
        } else if self.telemetry.device_name.to_lowercase().contains("t310") {
            self.telemetry.device_model = "T310".to_string();
        }
    }

    fn push_trace_event(&mut self, event: PassiveTraceEvent) {
        if self.trace.enabled {
            eprintln!(
                "[siren-bt-trace] {} ch.{} ({}): {} {}",
                event.direction, event.channel, event.uuid, event.summary, event.hex
            );
        }
        self.trace.events.insert(0, event);
        self.trace.events.truncate(MAX_TRACE_EVENTS);
    }

    pub fn set_trace_enabled(&mut self, enabled: bool) -> PassiveTraceSnapshot {
        if enabled {
            self.trace.enabled = true;
            if let Some(addr) = self.address.clone() {
                if !self.trace_channel_open {
                    self.open_passive_trace_channel(&addr);
                }
            } else {
                self.trace.fast_pair_status = "Idle (connect T310 first)".to_string();
                self.trace.vendor_status =
                    "Observed in SDP · write-gated (not opened, zero writes)".to_string();
            }
        } else {
            self.close_passive_trace();
            self.trace.enabled = false;
            self.trace.fast_pair_status = "Disabled (enable in Diagnostics or SIREN_BT_TRACE=1)".to_string();
        }
        self.trace.clone()
    }

    fn open_passive_trace_if_enabled(&mut self, address: &str) {
        if !self.trace.enabled && !bt_trace_enabled() {
            self.trace.enabled = false;
            self.trace.fast_pair_status =
                "Disabled (enable in Diagnostics or SIREN_BT_TRACE=1)".to_string();
            return;
        }
        self.open_passive_trace_channel(address);
    }

    fn open_passive_trace_channel(&mut self, address: &str) {
        self.trace.enabled = true;
        self.trace.device_address = Some(address.to_string());
        self.trace.vendor_status =
            "Observed in SDP · write-gated (not opened, zero writes)".to_string();
        self.push_trace_event(PassiveTraceEvent {
            timestamp_ms: now_epoch_ms(),
            channel: VENDOR_RFCOMM_CHANNEL,
            uuid: VENDOR_SPP_UUID.to_string(),
            direction: "INFO".to_string(),
            summary: "ch.6 left unopened (read-only guardrail)".to_string(),
            hex: String::new(),
        });

        #[cfg(target_os = "macos")]
        {
            match super::macos_ffi::open_rfcomm_exact(address, FAST_PAIR_RFCOMM_CHANNEL, 2500) {
                Ok(()) => {
                    self.trace_channel_open = true;
                    self.trace.fast_pair_status =
                        "Listening (read-only, zero writes)".to_string();
                    self.push_trace_event(PassiveTraceEvent {
                        timestamp_ms: now_epoch_ms(),
                        channel: FAST_PAIR_RFCOMM_CHANNEL,
                        uuid: FAST_PAIR_UUID.to_string(),
                        direction: "INFO".to_string(),
                        summary: "Opened ch.5 passively (zero outbound writes)".to_string(),
                        hex: String::new(),
                    });
                }
                Err(err) => {
                    self.trace_channel_open = false;
                    self.trace.fast_pair_status = format!("Passive open skipped: {err}");
                    self.push_trace_event(PassiveTraceEvent {
                        timestamp_ms: now_epoch_ms(),
                        channel: FAST_PAIR_RFCOMM_CHANNEL,
                        uuid: FAST_PAIR_UUID.to_string(),
                        direction: "INFO".to_string(),
                        summary: err,
                        hex: String::new(),
                    });
                }
            }
        }
        #[cfg(not(target_os = "macos"))]
        {
            self.trace.fast_pair_status = "Passive trace is macOS-only".to_string();
        }
    }

    pub fn poll_passive_trace(&mut self) -> PassiveTraceSnapshot {
        #[cfg(target_os = "macos")]
        if self.trace.enabled && self.trace_channel_open {
            for _ in 0..4 {
                match super::macos_ffi::read(512, 50) {
                    Ok(Some(bytes)) if !bytes.is_empty() => {
                        let ev = format_trace_rx_event(
                            FAST_PAIR_RFCOMM_CHANNEL,
                            FAST_PAIR_UUID,
                            &bytes,
                        );
                        self.push_trace_event(ev);
                    }
                    Ok(Some(_)) | Ok(None) => break,
                    Err(err) => {
                        self.trace_channel_open = false;
                        self.trace.fast_pair_status = format!("Stream closed: {err}");
                        super::macos_ffi::close();
                        break;
                    }
                }
            }
        }
        self.trace.clone()
    }

    pub fn trace_snapshot(&self) -> PassiveTraceSnapshot {
        self.trace.clone()
    }

    fn close_passive_trace(&mut self) {
        #[cfg(target_os = "macos")]
        if self.trace_channel_open {
            super::macos_ffi::close();
            self.trace_channel_open = false;
        }
        if self.trace.enabled {
            self.trace.fast_pair_status = "Idle (disconnected)".to_string();
        }
    }

    fn refresh_os_battery(&mut self) {
        #[cfg(target_os = "macos")]
        let reading = super::read_macos_accessory_battery(&self.telemetry.device_name);
        #[cfg(not(target_os = "macos"))]
        let reading: Option<(u8, bool)> = None;

        let (pct, charging, reported) = resolve_os_battery_snapshot(reading);
        self.telemetry.battery = pct;
        self.telemetry.charging = charging;
        self.telemetry.battery_reported = reported;
    }

    /// Connect over live verified OPOv1 RFCOMM `ch.6` (`0000079a-...`) to pull
    /// real per-bud battery (L/R/Case), firmware (`1.1.0.45`), active EQ preset (`0x010F`),
    /// paired device list (`0x0112`), and touch bindings (`0x0108`).
    /// Zero `CMD_SET_*` writes are sent during handshake or hydration.
    pub fn force_resdp_reopen(&mut self) -> Result<HeadsetTelemetry, String> {
        let addr = self
            .address
            .clone()
            .ok_or_else(|| "realme Buds T310 address is not configured".to_string())?;
        self.close_passive_trace();
        self.close_vendor_channel();
        self.consecutive_opov1_failures = 0;
        self.last_opov1_attempt_ms = now_epoch_ms();
        #[cfg(target_os = "macos")]
        {
            match super::macos_ffi::reopen_rfcomm_with_sdp(
                &addr,
                VENDOR_SPP_UUID_NO_DASH,
                VENDOR_RFCOMM_CHANNEL,
                3000,
            ) {
                Ok(ch) => {
                    self.vendor_channel_open = true;
                    self.vendor_handshake_done = false;
                    self.telemetry.codec = format!("OPOv1 · RFCOMM ch.{ch}");
                    self.trace.vendor_status =
                        format!("Force Re-SDP resolved ch.{ch} (hydrating telemetry)");
                    self.sync_opov1_readonly_telemetry(&addr, true);
                    Ok(self.telemetry.clone())
                }
                Err(err) => {
                    self.log_opov1_error(format!("Force Re-SDP failed ({err})"));
                    Err(err)
                }
            }
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = addr;
            Err("Force Re-SDP reopen is currently implemented on macOS only".to_string())
        }
    }

    pub fn ensure_opov1_live(&mut self) {
        let addr = match self.address.clone() {
            Some(a) if !a.is_empty() => a,
            _ => return,
        };
        let needs_hydration = self.telemetry.firmware == "—"
            || self.telemetry.paired_hosts.is_empty()
            || self.telemetry.active_eq_preset_id.is_none()
            || self.telemetry.battery_left.is_none();
        let now_ms = now_epoch_ms();
        if !should_retry_opov1(
            self.telemetry.link_state == "connected",
            self.vendor_channel_open && self.vendor_handshake_done,
            needs_hydration,
            self.last_opov1_attempt_ms,
            self.consecutive_opov1_failures,
            now_ms,
        ) {
            return;
        }
        self.sync_opov1_readonly_telemetry(&addr, false);
    }

    fn has_cached_opov1_telemetry(&self) -> bool {
        self.telemetry.firmware != "—"
            || !self.telemetry.paired_hosts.is_empty()
            || self.telemetry.active_eq_preset_id.is_some()
            || !self.telemetry.touch_bindings.is_empty()
    }

    fn log_opov1_error(&mut self, summary: String) {
        self.consecutive_opov1_failures = self.consecutive_opov1_failures.saturating_add(1);
        self.telemetry.last_opov1_error = Some(summary.clone());
        self.telemetry.telemetry_stale = self.has_cached_opov1_telemetry();
        self.trace.vendor_status = summary.clone();
        // Dedupe identical consecutive errors so Diagnostics stays readable during backoff.
        let is_dup = self
            .trace
            .events
            .first()
            .is_some_and(|ev| ev.direction == "ERR" && ev.channel == VENDOR_RFCOMM_CHANNEL && ev.summary == summary);
        if !is_dup {
            eprintln!("[siren-opov1] {summary}");
            self.push_trace_event(PassiveTraceEvent {
                timestamp_ms: now_epoch_ms(),
                channel: VENDOR_RFCOMM_CHANNEL,
                uuid: VENDOR_SPP_UUID.to_string(),
                direction: "ERR".to_string(),
                summary,
                hex: String::new(),
            });
        }
    }

    fn sync_opov1_readonly_telemetry(&mut self, address: &str, force: bool) {
        let now_ms = now_epoch_ms();
        let cooldown = opov1_backoff_ms(self.consecutive_opov1_failures);
        if !force
            && self.last_opov1_attempt_ms != 0
            && now_ms.saturating_sub(self.last_opov1_attempt_ms) < cooldown
        {
            return;
        }
        self.last_opov1_attempt_ms = now_ms;

        #[cfg(target_os = "macos")]
        {
            if self.trace_channel_open {
                super::macos_ffi::close();
                self.trace_channel_open = false;
            }
            if !self.vendor_channel_open {
                // Retry transient busy/contention/reset failures up to 3 times with jittered
                // backoff (400ms, 1000ms, 2200ms) after releasing any lingering handle.
                let mut opened = false;
                let mut last_err = String::new();
                for attempt in 0..=CH6_FAST_RETRY_BASE_MS.len() {
                    match super::macos_ffi::open_rfcomm_exact(address, VENDOR_RFCOMM_CHANNEL, 2500) {
                        Ok(()) => {
                            opened = true;
                            break;
                        }
                        Err(err) => {
                            last_err = err;
                            if attempt < CH6_FAST_RETRY_BASE_MS.len()
                                && is_transient_ch6_error(&last_err)
                            {
                                super::macos_ffi::close();
                                let delay = ch6_jittered_backoff_ms(attempt, now_epoch_ms());
                                std::thread::sleep(std::time::Duration::from_millis(delay));
                                continue;
                            }
                            break;
                        }
                    }
                }
                if opened {
                    self.vendor_channel_open = true;
                    self.vendor_handshake_done = false;
                    self.telemetry.codec = "OPOv1 · RFCOMM ch.6".to_string();
                    self.trace.vendor_status =
                        "Live OPOv1 ch.6 connected (hydrating telemetry)".to_string();
                } else {
                    self.vendor_channel_open = false;
                    self.vendor_handshake_done = false;
                    // Preserve any already-hydrated telemetry tagged stale; fall back to pmset only when missing.
                    if !self.has_cached_opov1_telemetry() {
                        self.telemetry.codec = "Bluetooth Audio · pmset fallback".to_string();
                    }
                    self.log_opov1_error(format!("ch.6 open failed ({last_err})"));
                    return;
                }
            }
            if !self.vendor_handshake_done {
                std::thread::sleep(std::time::Duration::from_millis(200));
                let hello = build_opov1_frame(self.next_seq(), OPOV1_CMD_HELLO, &[]);
                self.push_trace_event(PassiveTraceEvent {
                    timestamp_ms: now_epoch_ms(),
                    channel: VENDOR_RFCOMM_CHANNEL,
                    uuid: VENDOR_SPP_UUID.to_string(),
                    direction: "TX".to_string(),
                    summary: "OPOv1 HELLO (0x0100)".to_string(),
                    hex: format_hex(&hello),
                });
                if let Err(err) = super::macos_ffi::write(&hello, 2000) {
                    self.close_vendor_channel();
                    self.log_opov1_error(format!("ch.6 HELLO write failed ({err})"));
                    return;
                }
                let mut hello_ok = false;
                for _ in 0..4 {
                    match super::macos_ffi::read(256, 700) {
                        Ok(Some(rx)) if !rx.is_empty() => {
                            self.push_trace_event(format_trace_rx_event(
                                VENDOR_RFCOMM_CHANNEL,
                                VENDOR_SPP_UUID,
                                &rx,
                            ));
                            for f in parse_opov1_frames(&rx) {
                                if f.cmd == OPOV1_RSP_HELLO && f.payload.first() == Some(&0x00) {
                                    hello_ok = true;
                                    if let Some(bm) = decode_opov1_abilities_bitmap(&f.payload) {
                                        self.telemetry.abilities_bitmap = Some(bm);
                                    }
                                }
                            }
                            if hello_ok {
                                break;
                            }
                        }
                        Ok(Some(_)) | Ok(None) => break,
                        Err(err) => {
                            self.close_vendor_channel();
                            self.log_opov1_error(format!("ch.6 HELLO read failed ({err})"));
                            return;
                        }
                    }
                }
                if hello_ok {
                    self.vendor_handshake_done = true;
                    self.telemetry.codec = "OPOv1 · RFCOMM ch.6".to_string();
                }
                std::thread::sleep(std::time::Duration::from_millis(160));
                let auth = build_opov1_frame(self.next_seq(), OPOV1_CMD_AUTH, OPOV1_AUTH_TOKEN);
                self.push_trace_event(PassiveTraceEvent {
                    timestamp_ms: now_epoch_ms(),
                    channel: VENDOR_RFCOMM_CHANNEL,
                    uuid: VENDOR_SPP_UUID.to_string(),
                    direction: "TX".to_string(),
                    summary: "OPOv1 AUTH (0x8500)".to_string(),
                    hex: format_hex(&auth),
                });
                let _ = super::macos_ffi::write(&auth, 2000);
                std::thread::sleep(std::time::Duration::from_millis(160));
            }

            let gesture_payload = {
                let mut p = Vec::with_capacity(1 + OPOV1_GESTURE_ACTIONS.len());
                p.push(OPOV1_GESTURE_ACTIONS.len() as u8);
                p.extend_from_slice(OPOV1_GESTURE_ACTIONS);
                p
            };
            let queries: Vec<(u16, u16, Vec<u8>)> = vec![
                (OPOV1_CMD_QUERY_BATTERY, OPOV1_RSP_QUERY_BATTERY, Vec::new()),
                (OPOV1_CMD_QUERY_FIRMWARE, OPOV1_RSP_QUERY_FIRMWARE, Vec::new()),
                (OPOV1_CMD_QUERY_IN_EAR, OPOV1_RSP_QUERY_IN_EAR, Vec::new()),
                (OPOV1_CMD_QUERY_COLORWAY, OPOV1_RSP_QUERY_COLORWAY, Vec::new()),
                (OPOV1_CMD_QUERY_ANC, OPOV1_RSP_QUERY_ANC, vec![0x01]),
                (OPOV1_CMD_QUERY_FEATURES, OPOV1_RSP_QUERY_FEATURES, Vec::new()),
                (OPOV1_CMD_QUERY_EQ, OPOV1_RSP_QUERY_EQ, Vec::new()),
                (OPOV1_CMD_QUERY_VOL_ENHANCER, OPOV1_RSP_QUERY_VOL_ENHANCER, Vec::new()),
                (OPOV1_CMD_QUERY_CUSTOM_EQ, OPOV1_RSP_QUERY_CUSTOM_EQ, Vec::new()),
                (OPOV1_CMD_QUERY_DUAL_DEVICES, OPOV1_RSP_QUERY_DUAL_DEVICES, Vec::new()),
                (OPOV1_CMD_QUERY_GESTURES, OPOV1_RSP_QUERY_GESTURES, gesture_payload),
            ];
            let mut got_any_reply = false;
            for (cmd, expected_rsp, payload) in queries {
                let frame = build_opov1_frame(self.next_seq(), cmd, &payload);
                if let Err(err) = super::macos_ffi::write(&frame, 1800) {
                    self.close_vendor_channel();
                    self.log_opov1_error(format!("ch.6 query 0x{cmd:04x} write failed ({err})"));
                    return;
                }
                for _ in 0..4 {
                    match super::macos_ffi::read(512, 750) {
                        Ok(Some(rx)) if !rx.is_empty() => {
                            let mut matched = false;
                            for f in parse_opov1_frames(&rx) {
                                if f.cmd == expected_rsp {
                                    matched = true;
                                    got_any_reply = true;
                                    self.telemetry.codec = "OPOv1 · RFCOMM ch.6".to_string();
                                }
                                match f.cmd {
                                    OPOV1_RSP_QUERY_BATTERY => {
                                        if let Some(b) = decode_opov1_battery(&f.payload) {
                                            self.telemetry.battery_left = b.left;
                                            self.telemetry.battery_right = b.right;
                                            self.telemetry.battery_case = b.case;
                                            let avg = match (b.left, b.right) {
                                                (Some(l), Some(r)) => Some(l.min(r)),
                                                (Some(l), None) => Some(l),
                                                (None, Some(r)) => Some(r),
                                                (None, None) => None,
                                            };
                                            if let Some(pct) = avg {
                                                self.telemetry.battery = pct;
                                                self.telemetry.charging = b.charging_any;
                                                self.telemetry.battery_reported = true;
                                            }
                                        }
                                    }
                                    OPOV1_RSP_QUERY_FIRMWARE => {
                                        if let Some(fw_raw) =
                                            decode_opov1_firmware_summary(&f.payload)
                                        {
                                            let cleaned = fw_raw
                                                .split_whitespace()
                                                .next()
                                                .and_then(|tok| tok.split(':').nth(1))
                                                .unwrap_or(&fw_raw);
                                            self.telemetry.firmware = cleaned.to_string();
                                        }
                                    }
                                    OPOV1_RSP_QUERY_EQ => {
                                        if f.payload.len() >= 2 && f.payload[0] == 0x00 {
                                            self.telemetry.active_eq_preset_id =
                                                Some(f.payload[1]);
                                        }
                                    }
                                    OPOV1_RSP_QUERY_IN_EAR => {
                                        if let Some((l, r)) = decode_opov1_in_ear(&f.payload) {
                                            self.telemetry.in_ear_left = Some(l);
                                            self.telemetry.in_ear_right = Some(r);
                                        }
                                    }
                                    OPOV1_RSP_QUERY_COLORWAY => {
                                        if let Some(cw) = decode_opov1_colorway(&f.payload) {
                                            self.telemetry.colorway = Some(cw);
                                        }
                                    }
                                    OPOV1_RSP_QUERY_ANC => {
                                        if f.payload.len() >= 4 && f.payload[0] == 0x00 && f.payload[1] == 0x01 {
                                            let b = f.payload[3];
                                            self.telemetry.anc_level_byte = Some(b);
                                            self.telemetry.anc_mode = match b {
                                                0x02 => "transparency".to_string(),
                                                0x04 | 0x08 | 0x10 | 0x20 => "noiseCanceling".to_string(),
                                                _ => "normal".to_string(),
                                            };
                                        }
                                    }
                                    OPOV1_RSP_QUERY_FEATURES => {
                                        let sw = decode_opov1_switches(&f.payload);
                                        if !sw.is_empty() {
                                            self.telemetry.switches.extend(sw);
                                        }
                                    }
                                    OPOV1_RSP_QUERY_VOL_ENHANCER => {
                                        if let Some(v) = decode_opov1_vol_enhancer(&f.payload) {
                                            self.telemetry.volume_enhancer = Some(v);
                                        }
                                    }
                                    OPOV1_RSP_QUERY_CUSTOM_EQ => {
                                        if let Some(slots) = decode_opov1_custom_eq_slots(&f.payload) {
                                            self.telemetry.custom_eq_slots = Some(slots);
                                        }
                                    }
                                    OPOV1_PUSH_NOTIFY => {
                                        match decode_opov1_push_event(&f.payload) {
                                            Opov1PushEvent::Battery(b) => {
                                                self.telemetry.battery_left = b.left.or(self.telemetry.battery_left);
                                                self.telemetry.battery_right = b.right.or(self.telemetry.battery_right);
                                                self.telemetry.battery_case = b.case.or(self.telemetry.battery_case);
                                                self.telemetry.charging = b.charging_any;
                                            }
                                            Opov1PushEvent::AncByte(b) => {
                                                self.telemetry.anc_level_byte = Some(b);
                                                self.telemetry.anc_mode = match b {
                                                    0x02 => "transparency".to_string(),
                                                    0x04 | 0x08 | 0x10 | 0x20 => "noiseCanceling".to_string(),
                                                    _ => "normal".to_string(),
                                                };
                                            }
                                            Opov1PushEvent::InEar { left, right } => {
                                                self.telemetry.in_ear_left = Some(left);
                                                self.telemetry.in_ear_right = Some(right);
                                            }
                                            Opov1PushEvent::Unknown { .. } => {}
                                        }
                                    }
                                    OPOV1_RSP_QUERY_DUAL_DEVICES => {
                                        let list = decode_opov1_dual_devices(&f.payload);
                                        if !list.is_empty() {
                                            self.telemetry.paired_hosts = list
                                                .iter()
                                                .map(|(name, connected, is_this)| PairedHostEntry {
                                                    name: name.clone(),
                                                    connected: *connected,
                                                    is_this_device: *is_this,
                                                })
                                                .collect();
                                            let secondary = list
                                                .iter()
                                                .find(|(_, conn, is_this)| *conn && !*is_this);
                                            self.telemetry.secondary_device = match secondary {
                                                Some((name, _, _)) => SecondaryDeviceStatus {
                                                    connected: true,
                                                    name: Some(name.clone()),
                                                    known: true,
                                                },
                                                None => SecondaryDeviceStatus {
                                                    connected: false,
                                                    name: None,
                                                    known: true,
                                                },
                                            };
                                        }
                                    }
                                    OPOV1_RSP_QUERY_GESTURES => {
                                        let bindings = decode_opov1_gestures(&f.payload);
                                        if !bindings.is_empty() {
                                            self.telemetry.touch_bindings = bindings;
                                        }
                                    }
                                    _ => {}
                                }
                            }
                            if matched {
                                break;
                            }
                        }
                        Ok(Some(_)) | Ok(None) => break,
                        Err(err) => {
                            self.close_vendor_channel();
                            self.log_opov1_error(format!(
                                "ch.6 query 0x{cmd:04x} read failed ({err})"
                            ));
                            return;
                        }
                    }
                }
            }
            if got_any_reply {
                self.vendor_handshake_done = true;
                self.consecutive_opov1_failures = 0;
                self.telemetry.telemetry_stale = false;
                self.telemetry.last_opov1_error = None;
                self.telemetry.codec = "OPOv1 · RFCOMM ch.6".to_string();
                self.trace.vendor_status = format!(
                    "Live OPOv1 ch.6 · FW {} · L:{} R:{} · eq=#{} · hosts={}",
                    self.telemetry.firmware,
                    self.telemetry
                        .battery_left
                        .map(|v| format!("{v}%"))
                        .unwrap_or_else(|| "—".into()),
                    self.telemetry
                        .battery_right
                        .map(|v| format!("{v}%"))
                        .unwrap_or_else(|| "—".into()),
                    self.telemetry
                        .active_eq_preset_id
                        .map(|v| v.to_string())
                        .unwrap_or_else(|| "—".into()),
                    self.telemetry.paired_hosts.len(),
                );
            } else {
                self.log_opov1_error(
                    "ch.6 opened but no OPOv1 query replies received".to_string(),
                );
            }
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = address;
        }
    }
}

impl HeadsetTransport for RealmeDriver {
    fn list_paired_audio_devices(&self) -> Result<Vec<PairedAudioDevice>, String> {
        Ok(Vec::new())
    }

    fn connect_headset(&mut self, address: &str) -> Result<HeadsetTelemetry, String> {
        let trimmed = address.trim();
        if !trimmed.is_empty() {
            self.address = Some(trimmed.to_string());
        }
        if self.telemetry.device_name.is_empty() {
            self.telemetry.device_name = "realme Buds T310".to_string();
        }
        self.telemetry.link_state = "connected".to_string();
        self.telemetry.secondary_device = SecondaryDeviceStatus::default();
        self.telemetry.primary_host_name = super::read_host_name_cross_platform();
        self.refresh_os_battery();
        if let Some(addr) = self.address.clone() {
            // Force live verified OPOv1 ch.6 hydration on every connect/reconnect.
            self.sync_opov1_readonly_telemetry(&addr, true);
        }
        Ok(self.telemetry.clone())
    }

    fn disconnect_headset(&mut self) -> Result<(), String> {
        self.close_passive_trace();
        self.close_vendor_channel();
        self.address = None;
        self.last_opov1_attempt_ms = 0;
        self.consecutive_opov1_failures = 0;
        self.telemetry.battery = 0;
        self.telemetry.battery_reported = false;
        self.telemetry.battery_left = None;
        self.telemetry.battery_right = None;
        self.telemetry.battery_case = None;
        self.telemetry.charging = false;
        self.telemetry.firmware = "—".to_string();
        self.telemetry.codec = "OPOv1 · RFCOMM ch.6 (idle)".to_string();
        self.telemetry.link_state = "disconnected".to_string();
        self.telemetry.secondary_device = SecondaryDeviceStatus::default();
        self.telemetry.active_eq_preset_id = None;
        self.telemetry.paired_hosts.clear();
        self.telemetry.touch_bindings.clear();
        self.telemetry.telemetry_stale = false;
        self.telemetry.last_opov1_error = None;
        Ok(())
    }

    fn get_headset_telemetry(&self) -> Result<HeadsetTelemetry, String> {
        let mut snapshot = self.telemetry.clone();
        // If live OPOv1 ch.6 already supplied per-bud battery, preserve it; otherwise refresh pmset.
        if snapshot.battery_left.is_none() && snapshot.battery_right.is_none() {
            #[cfg(target_os = "macos")]
            let reading = super::read_macos_accessory_battery(&snapshot.device_name);
            #[cfg(not(target_os = "macos"))]
            let reading: Option<(u8, bool)> = None;

            let (pct, charging, reported) = resolve_os_battery_snapshot(reading);
            snapshot.battery = pct;
            snapshot.charging = charging;
            snapshot.battery_reported = reported;
        }
        Ok(snapshot)
    }

    fn set_anc_mode(&mut self, mode: &str) -> Result<(), String> {
        if self.telemetry.link_state != "connected" {
            return Err("realme Buds T310 is not connected".to_string());
        }
        let normalized = super::normalize_anc_mode(mode)?;
        let seq = self.next_seq();
        let frame = build_opov1_anc_frame(seq, normalized)?;
        let addr = self
            .address
            .clone()
            .ok_or_else(|| "realme Buds T310 is not connected".to_string())?;

        #[cfg(target_os = "macos")]
        {
            // Close passive ch.5 reader if open before opening ch.6 on the shared handle.
            if self.trace_channel_open {
                super::macos_ffi::close();
                self.trace_channel_open = false;
            }
            if !self.vendor_channel_open {
                super::macos_ffi::open_rfcomm_exact(&addr, VENDOR_RFCOMM_CHANNEL, 3000)?;
                self.vendor_channel_open = true;
                self.vendor_handshake_done = false;
                self.trace.vendor_status =
                    "Connected to ch.6 (experimental OPOv1)".to_string();
            }
            if !self.vendor_handshake_done {
                let hello = build_opov1_frame(self.next_seq(), OPOV1_CMD_HELLO, &[]);
                self.push_trace_event(PassiveTraceEvent {
                    timestamp_ms: now_epoch_ms(),
                    channel: VENDOR_RFCOMM_CHANNEL,
                    uuid: VENDOR_SPP_UUID.to_string(),
                    direction: "TX".to_string(),
                    summary: "OPOv1 HELLO (0x0100, experimental)".to_string(),
                    hex: format_hex(&hello),
                });
                super::macos_ffi::write(&hello, 2000)?;
                if let Ok(Some(rx)) = super::macos_ffi::read(256, 800) {
                    self.push_trace_event(format_trace_rx_event(
                        VENDOR_RFCOMM_CHANNEL,
                        VENDOR_SPP_UUID,
                        &rx,
                    ));
                }
                let auth = build_opov1_frame(self.next_seq(), OPOV1_CMD_AUTH, OPOV1_AUTH_TOKEN);
                self.push_trace_event(PassiveTraceEvent {
                    timestamp_ms: now_epoch_ms(),
                    channel: VENDOR_RFCOMM_CHANNEL,
                    uuid: VENDOR_SPP_UUID.to_string(),
                    direction: "TX".to_string(),
                    summary: "OPOv1 AUTH (0x8500, experimental)".to_string(),
                    hex: format_hex(&auth),
                });
                super::macos_ffi::write(&auth, 2000)?;
                if let Ok(Some(rx)) = super::macos_ffi::read(256, 800) {
                    self.push_trace_event(format_trace_rx_event(
                        VENDOR_RFCOMM_CHANNEL,
                        VENDOR_SPP_UUID,
                        &rx,
                    ));
                }
                self.vendor_handshake_done = true;
            }
            self.push_trace_event(PassiveTraceEvent {
                timestamp_ms: now_epoch_ms(),
                channel: VENDOR_RFCOMM_CHANNEL,
                uuid: VENDOR_SPP_UUID.to_string(),
                direction: "TX".to_string(),
                summary: format!("OPOv1 CMD_SET_ANC (0x0404) -> {normalized}"),
                hex: format_hex(&frame),
            });
            super::macos_ffi::write(&frame, 2000)?;
            match super::macos_ffi::read(256, 900) {
                Ok(Some(rx)) => {
                    self.push_trace_event(format_trace_rx_event(
                        VENDOR_RFCOMM_CHANNEL,
                        VENDOR_SPP_UUID,
                        &rx,
                    ));
                    match parse_opov1_ack_status(&rx) {
                        Some(0x00) => {
                            self.telemetry.anc_mode = normalized.to_string();
                            Ok(())
                        }
                        Some(status) => Err(format!(
                            "T310 ch.6 rejected ANC command (0x8404 status 0x{status:02x})"
                        )),
                        None => Err(
                            "No 0x8404 ANC ACK received from T310 ch.6 — Active Mode left unreported"
                                .to_string(),
                        ),
                    }
                }
                Ok(None) => Err(
                    "No ACK received from T310 ch.6 — Active Mode left unreported (do not assume change applied)"
                        .to_string(),
                ),
                Err(err) => {
                    self.close_vendor_channel();
                    Err(format!("T310 ch.6 read failed: {err}"))
                }
            }
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = (addr, frame);
            Err("Experimental T310 ch.6 writes are currently implemented on macOS only".to_string())
        }
    }

    fn set_eq_bands(&mut self, _bands: [i8; EQ_BAND_COUNT]) -> Result<(), String> {
        Err("realme Buds T310 hardware EQ writes are disabled — use Host DSP EQ or the realme Link app".to_string())
    }

    fn set_dual_connections(&mut self, _enabled: bool) -> Result<(), String> {
        Err("realme Buds T310 multipoint protocol is not yet mapped".to_string())
    }

    fn refresh_multipoint(&mut self) -> Result<SecondaryDeviceStatus, String> {
        Ok(self.telemetry.secondary_device.clone())
    }

    fn active_transport_meta(&self) -> (&'static str, Option<u8>) {
        ("OPOv1", Some(VENDOR_RFCOMM_CHANNEL))
    }

    fn trigger_find_my_device(&mut self, target: &str) -> Result<super::LocateResult, String> {
        let normalized_target = target.trim().to_ascii_lowercase();
        let frame = build_opov1_find_my_frame(self.next_seq(), &normalized_target)?;
        if self.telemetry.link_state != "connected" {
            return Ok(super::LocateResult {
                status: "offline".to_string(),
                target: normalized_target,
                message: "realme Buds T310 is offline. Use last-seen timestamp and coordinates to locate it.".to_string(),
                raw_response_hex: None,
                opcode: Some("0x0400".to_string()),
                rfcomm_channel: Some(VENDOR_RFCOMM_CHANNEL),
            });
        }
        if !self.experimental_writes {
            return Ok(super::LocateResult {
                status: "unsupported".to_string(),
                target: normalized_target,
                message: "OPOv1 0x0400 audio ring is write-gated on realme Buds T310. Unlock Experimental Writes (ch.6) in Settings to probe firmware support.".to_string(),
                raw_response_hex: None,
                opcode: Some("0x0400".to_string()),
                rfcomm_channel: Some(VENDOR_RFCOMM_CHANNEL),
            });
        }
        let addr = match self.address.clone() {
            Some(a) => a,
            None => {
                return Ok(super::LocateResult {
                    status: "offline".to_string(),
                    target: normalized_target,
                    message: "No active Bluetooth address cached for realme Buds T310.".to_string(),
                    raw_response_hex: None,
                    opcode: Some("0x0400".to_string()),
                    rfcomm_channel: Some(VENDOR_RFCOMM_CHANNEL),
                });
            }
        };

        #[cfg(target_os = "macos")]
        {
            if self.trace_channel_open {
                super::macos_ffi::close();
                self.trace_channel_open = false;
            }
            if !self.vendor_channel_open {
                if let Err(err) =
                    super::macos_ffi::open_rfcomm_exact(&addr, VENDOR_RFCOMM_CHANNEL, 3000)
                {
                    let status = if is_contention_error(&err) {
                        "channel_busy"
                    } else {
                        "error"
                    };
                    self.telemetry.last_opov1_error = Some(err.clone());
                    return Ok(super::LocateResult {
                        status: status.to_string(),
                        target: normalized_target,
                        message: err,
                        raw_response_hex: None,
                        opcode: Some("0x0400".to_string()),
                        rfcomm_channel: Some(VENDOR_RFCOMM_CHANNEL),
                    });
                }
                self.vendor_channel_open = true;
                self.vendor_handshake_done = false;
            }
            if !self.vendor_handshake_done {
                let hello = build_opov1_frame(self.next_seq(), OPOV1_CMD_HELLO, &[]);
                let _ = super::macos_ffi::write(&hello, 2000);
                let _ = super::macos_ffi::read(256, 700);
                let auth = build_opov1_frame(self.next_seq(), OPOV1_CMD_AUTH, OPOV1_AUTH_TOKEN);
                let _ = super::macos_ffi::write(&auth, 2000);
                let _ = super::macos_ffi::read(256, 700);
                self.vendor_handshake_done = true;
            }
            self.push_trace_event(PassiveTraceEvent {
                timestamp_ms: now_epoch_ms(),
                channel: VENDOR_RFCOMM_CHANNEL,
                uuid: VENDOR_SPP_UUID.to_string(),
                direction: "TX".to_string(),
                summary: format!("FIND MY (0x0400) target={normalized_target}"),
                hex: format_hex(&frame),
            });
            if let Err(err) = super::macos_ffi::write(&frame, 2000) {
                self.close_vendor_channel();
                return Ok(super::LocateResult {
                    status: if is_contention_error(&err) {
                        "channel_busy"
                    } else {
                        "error"
                    }
                    .to_string(),
                    target: normalized_target,
                    message: format!("T310 ch.6 write failed: {err}"),
                    raw_response_hex: None,
                    opcode: Some("0x0400".to_string()),
                    rfcomm_channel: Some(VENDOR_RFCOMM_CHANNEL),
                });
            }

            let mut last_hex: Option<String> = None;
            for _ in 0..4 {
                match super::macos_ffi::read(256, 850) {
                    Ok(Some(rx)) if !rx.is_empty() => {
                        let hex = format_hex(&rx);
                        last_hex = Some(hex.clone());
                        self.push_trace_event(format_trace_rx_event(
                            VENDOR_RFCOMM_CHANNEL,
                            VENDOR_SPP_UUID,
                            &rx,
                        ));
                        match classify_opov1_find_my_response(&rx) {
                            LocateAckClass::Acked => {
                                return Ok(super::LocateResult {
                                    status: "acked".to_string(),
                                    target: normalized_target.clone(),
                                    message: format!(
                                        "T310 ACKed OPOv1 0x0400 locate ({normalized_target}, 0x8400 status=0x00)."
                                    ),
                                    raw_response_hex: Some(hex),
                                    opcode: Some("0x0400".to_string()),
                                    rfcomm_channel: Some(VENDOR_RFCOMM_CHANNEL),
                                });
                            }
                            LocateAckClass::UnsupportedOnFirmware(code) => {
                                return Ok(super::LocateResult {
                                    status: "unsupported_on_fw".to_string(),
                                    target: normalized_target,
                                    message: format!(
                                        "UNSUPPORTED ON FIRMWARE: T310 FW {} rejected 0x0400 (0x8400 status=0x{code:02x}).",
                                        self.telemetry.firmware
                                    ),
                                    raw_response_hex: Some(hex),
                                    opcode: Some("0x0400".to_string()),
                                    rfcomm_channel: Some(VENDOR_RFCOMM_CHANNEL),
                                });
                            }
                            LocateAckClass::NoResponse => continue,
                        }
                    }
                    Ok(Some(_)) | Ok(None) => break,
                    Err(err) => {
                        self.close_vendor_channel();
                        return Ok(super::LocateResult {
                            status: "error".to_string(),
                            target: normalized_target,
                            message: format!("T310 ch.6 read failed: {err}"),
                            raw_response_hex: last_hex,
                            opcode: Some("0x0400".to_string()),
                            rfcomm_channel: Some(VENDOR_RFCOMM_CHANNEL),
                        });
                    }
                }
            }

            Ok(super::LocateResult {
                status: "unsupported_on_fw".to_string(),
                target: normalized_target,
                message: format!(
                    "UNSUPPORTED ON FIRMWARE: no 0x8400 ACK received from T310 FW {} on ch.6.",
                    self.telemetry.firmware
                ),
                raw_response_hex: last_hex,
                opcode: Some("0x0400".to_string()),
                rfcomm_channel: Some(VENDOR_RFCOMM_CHANNEL),
            })
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = (addr, frame);
            Ok(super::LocateResult {
                status: "unsupported".to_string(),
                target: normalized_target,
                message: "OPOv1 0x0400 locate probe is currently implemented on macOS only.".to_string(),
                raw_response_hex: None,
                opcode: Some("0x0400".to_string()),
                rfcomm_channel: Some(VENDOR_RFCOMM_CHANNEL),
            })
        }
    }

    fn query_touch_bindings(&mut self) -> Result<Vec<TouchBindingEntry>, String> {
        if self.telemetry.link_state != "connected" {
            return Err("realme Buds T310 is not connected".to_string());
        }
        let addr = self
            .address
            .clone()
            .ok_or_else(|| "realme Buds T310 is not connected".to_string())?;
        #[cfg(target_os = "macos")]
        {
            if self.trace_channel_open {
                super::macos_ffi::close();
                self.trace_channel_open = false;
            }
            if !self.vendor_channel_open {
                super::macos_ffi::open_rfcomm_exact(&addr, VENDOR_RFCOMM_CHANNEL, 3000)?;
                self.vendor_channel_open = true;
                self.vendor_handshake_done = false;
            }
            if !self.vendor_handshake_done {
                let hello = build_opov1_frame(self.next_seq(), OPOV1_CMD_HELLO, &[]);
                self.push_trace_event(PassiveTraceEvent {
                    timestamp_ms: now_epoch_ms(),
                    channel: VENDOR_RFCOMM_CHANNEL,
                    uuid: VENDOR_SPP_UUID.to_string(),
                    direction: "TX".to_string(),
                    summary: "OPOv1 HELLO (0x0100)".to_string(),
                    hex: format_hex(&hello),
                });
                super::macos_ffi::write(&hello, 2000)?;
                if let Ok(Some(rx)) = super::macos_ffi::read(256, 800) {
                    self.push_trace_event(format_trace_rx_event(
                        VENDOR_RFCOMM_CHANNEL,
                        VENDOR_SPP_UUID,
                        &rx,
                    ));
                }
                let auth = build_opov1_frame(self.next_seq(), OPOV1_CMD_AUTH, OPOV1_AUTH_TOKEN);
                self.push_trace_event(PassiveTraceEvent {
                    timestamp_ms: now_epoch_ms(),
                    channel: VENDOR_RFCOMM_CHANNEL,
                    uuid: VENDOR_SPP_UUID.to_string(),
                    direction: "TX".to_string(),
                    summary: "OPOv1 AUTH (0x8500)".to_string(),
                    hex: format_hex(&auth),
                });
                super::macos_ffi::write(&auth, 2000)?;
                self.vendor_handshake_done = true;
            }
            let frame = build_opov1_query_gestures_frame(self.next_seq());
            self.push_trace_event(PassiveTraceEvent {
                timestamp_ms: now_epoch_ms(),
                channel: VENDOR_RFCOMM_CHANNEL,
                uuid: VENDOR_SPP_UUID.to_string(),
                direction: "TX".to_string(),
                summary: "QUERY GESTURES (0x0108)".to_string(),
                hex: format_hex(&frame),
            });
            super::macos_ffi::write(&frame, 2000)?;
            // Tolerate unsolicited 0x0204 broadcast packets arriving before 0x8108.
            let mut saw_any = false;
            for _ in 0..4 {
                match super::macos_ffi::read(512, 850)? {
                    Some(rx) if !rx.is_empty() => {
                        saw_any = true;
                        self.push_trace_event(format_trace_rx_event(
                            VENDOR_RFCOMM_CHANNEL,
                            VENDOR_SPP_UUID,
                            &rx,
                        ));
                        for parsed in parse_opov1_frames(&rx) {
                            if parsed.cmd == OPOV1_RSP_QUERY_GESTURES {
                                return Ok(decode_opov1_gestures(&parsed.payload));
                            }
                        }
                    }
                    Some(_) | None => break,
                }
            }
            if saw_any {
                Err("No 0x8108 gesture response received from T310 ch.6".to_string())
            } else {
                Err("Timed out waiting for 0x8108 gesture response from T310 ch.6".to_string())
            }
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = addr;
            Err("OPOv1 gesture query is currently implemented on macOS only".to_string())
        }
    }

    fn set_touch_binding(
        &mut self,
        side: &str,
        gesture: &str,
        action_code: u8,
    ) -> Result<(), String> {
        if !self.experimental_writes {
            return Err(
                "Enable Experimental Writes (OPOv1 ch.6) in Settings or Diagnostics before remapping touch controls"
                    .to_string(),
            );
        }
        if self.telemetry.link_state != "connected" {
            return Err("realme Buds T310 is not connected".to_string());
        }
        let frame = build_opov1_set_gesture_frame(self.next_seq(), side, gesture, action_code)?;
        let addr = self
            .address
            .clone()
            .ok_or_else(|| "realme Buds T310 is not connected".to_string())?;
        #[cfg(target_os = "macos")]
        {
            if self.trace_channel_open {
                super::macos_ffi::close();
                self.trace_channel_open = false;
            }
            if !self.vendor_channel_open {
                super::macos_ffi::open_rfcomm_exact(&addr, VENDOR_RFCOMM_CHANNEL, 3000)?;
                self.vendor_channel_open = true;
                self.vendor_handshake_done = false;
            }
            if !self.vendor_handshake_done {
                let hello = build_opov1_frame(self.next_seq(), OPOV1_CMD_HELLO, &[]);
                self.push_trace_event(PassiveTraceEvent {
                    timestamp_ms: now_epoch_ms(),
                    channel: VENDOR_RFCOMM_CHANNEL,
                    uuid: VENDOR_SPP_UUID.to_string(),
                    direction: "TX".to_string(),
                    summary: "OPOv1 HELLO (0x0100)".to_string(),
                    hex: format_hex(&hello),
                });
                super::macos_ffi::write(&hello, 2000)?;
                if let Ok(Some(rx)) = super::macos_ffi::read(256, 800) {
                    self.push_trace_event(format_trace_rx_event(
                        VENDOR_RFCOMM_CHANNEL,
                        VENDOR_SPP_UUID,
                        &rx,
                    ));
                }
                let auth = build_opov1_frame(self.next_seq(), OPOV1_CMD_AUTH, OPOV1_AUTH_TOKEN);
                self.push_trace_event(PassiveTraceEvent {
                    timestamp_ms: now_epoch_ms(),
                    channel: VENDOR_RFCOMM_CHANNEL,
                    uuid: VENDOR_SPP_UUID.to_string(),
                    direction: "TX".to_string(),
                    summary: "OPOv1 AUTH (0x8500)".to_string(),
                    hex: format_hex(&auth),
                });
                super::macos_ffi::write(&auth, 2000)?;
                self.vendor_handshake_done = true;
            }
            self.push_trace_event(PassiveTraceEvent {
                timestamp_ms: now_epoch_ms(),
                channel: VENDOR_RFCOMM_CHANNEL,
                uuid: VENDOR_SPP_UUID.to_string(),
                direction: "TX".to_string(),
                summary: format!(
                    "SET GESTURE (0x0401) {side}/{gesture} -> 0x{action_code:02x} ({})",
                    gesture_action_label(action_code)
                ),
                hex: format_hex(&frame),
            });
            super::macos_ffi::write(&frame, 2000)?;
            // Tolerate unsolicited 0x0204 broadcast packets arriving before 0x8401 ACK.
            let mut saw_any = false;
            for _ in 0..4 {
                match super::macos_ffi::read(256, 800) {
                    Ok(Some(rx)) if !rx.is_empty() => {
                        saw_any = true;
                        self.push_trace_event(format_trace_rx_event(
                            VENDOR_RFCOMM_CHANNEL,
                            VENDOR_SPP_UUID,
                            &rx,
                        ));
                        if let Some(status) = parse_opov1_gesture_ack_status(&rx) {
                            return if status == 0x00 {
                                Ok(())
                            } else {
                                Err(format!(
                                    "T310 ch.6 rejected gesture remap (0x8401 status 0x{status:02x})"
                                ))
                            };
                        }
                    }
                    Ok(Some(_)) | Ok(None) => break,
                    Err(err) => {
                        self.close_vendor_channel();
                        return Err(format!("T310 ch.6 read failed: {err}"));
                    }
                }
            }
            if saw_any {
                Err(
                    "No 0x8401 gesture ACK received from T310 ch.6 — remap not confirmed"
                        .to_string(),
                )
            } else {
                Err("No ACK received from T310 ch.6 — remap not confirmed".to_string())
            }
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = (addr, frame);
            Err("Experimental gesture remap is currently implemented on macOS only".to_string())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn configures_realme_identity_and_refuses_mutating_writes() {
        let mut driver = RealmeDriver::new();
        driver.configure("realme Buds T310", "98-47-44-e9-22-a2", "T310");
        assert_eq!(driver.address.as_deref(), Some("98-47-44-e9-22-a2"));
        assert_eq!(driver.telemetry.device_name, "realme Buds T310");
        assert_eq!(driver.telemetry.device_model, "T310");
        // ANC requires an active connection (never sends while disconnected)
        assert!(driver.set_anc_mode("noiseCanceling").is_err());
        assert!(driver.set_eq_bands([0; EQ_BAND_COUNT]).is_err());
        assert!(driver.set_dual_connections(true).is_err());
    }

    #[test]
    fn resolves_live_battery_or_clears_stale_percentage() {
        assert_eq!(resolve_os_battery_snapshot(Some((80, false))), (80, false, true));
        assert_eq!(resolve_os_battery_snapshot(Some((100, true))), (100, true, true));
        assert_eq!(resolve_os_battery_snapshot(None), (0, false, false));
    }

    #[test]
    fn formats_passive_trace_rx_events_and_parses_env_flag() {
        assert!(parse_trace_env_flag(Some("1")));
        assert!(parse_trace_env_flag(Some("true")));
        assert!(!parse_trace_env_flag(Some("0")));
        assert!(!parse_trace_env_flag(None));

        let ev = format_trace_rx_event(
            FAST_PAIR_RFCOMM_CHANNEL,
            FAST_PAIR_UUID,
            &[0x03, 0x03, 0x00, 0x03, 0x50, 0x50, 0x64],
        );
        assert_eq!(ev.channel, 5);
        assert_eq!(ev.direction, "RX");
        assert_eq!(ev.hex, "03 03 00 03 50 50 64");
        assert!(ev.summary.contains("Fast Pair battery L:80% R:80% C:100%"));
    }

    #[test]
    fn parses_fast_pair_battery_message_fixtures() {
        // Left 80% discharging, Right 75% charging (0x80 | 75 = 0xcb), Case 100% charging (0xe4)
        let frame = [0x03, 0x03, 0x00, 0x03, 0x50, 0xcb, 0xe4];
        let parsed = parse_fast_pair_battery_message(&frame).expect("valid Fast Pair battery");
        assert_eq!(
            parsed.left,
            FastPairBatteryComponent {
                percent: Some(80),
                charging: false
            }
        );
        assert_eq!(
            parsed.right,
            FastPairBatteryComponent {
                percent: Some(75),
                charging: true
            }
        );
        assert_eq!(
            parsed.case,
            FastPairBatteryComponent {
                percent: Some(100),
                charging: true
            }
        );

        // Unknown percentage byte (0x7f) decodes cleanly as None without panic
        let unknown = [0x03, 0x03, 0x00, 0x03, 0x7f, 0xff, 0x5a];
        let u = parse_fast_pair_battery_message(&unknown).expect("unknown case valid");
        assert_eq!(u.left.percent, None);
        assert!(!u.left.charging);
        assert_eq!(u.right.percent, None);
        assert!(u.right.charging);
        assert_eq!(u.case.percent, Some(90));

        // Reject wrong group/code or truncated payload
        assert!(parse_fast_pair_battery_message(&[0x03, 0x04, 0x00, 0x03, 0x50, 0x50, 0x50]).is_none());
        assert!(parse_fast_pair_battery_message(&[0x03, 0x03, 0x00, 0x03, 0x50]).is_none());
        assert!(parse_fast_pair_battery_message(&[0x03, 0x03, 0x00, 0x02, 0x50, 0x50, 0x50]).is_none());
    }

    #[test]
    fn builds_and_decodes_earshot_opov1_frames_and_keeps_writes_gated() {
        let mut driver = RealmeDriver::new();
        assert!(!driver.experimental_writes_enabled());
        // Disconnected ANC write refuses cleanly; EQ and multipoint remain write-gated
        assert!(driver.set_anc_mode("noiseCanceling").is_err());
        assert!(driver.set_eq_bands([0; EQ_BAND_COUNT]).is_err());
        assert!(driver.set_dual_connections(true).is_err());

        // Exact Earshot CMD_HELLO (0x0100) and CMD_AUTH (0x8500) framing (no checksum)
        let hello = build_opov1_frame(1, OPOV1_CMD_HELLO, &[]);
        assert_eq!(hello, vec![0xaa, 0x07, 0x00, 0x00, 0x00, 0x01, 0x01, 0x00, 0x00]);
        let auth = build_opov1_frame(2, OPOV1_CMD_AUTH, OPOV1_AUTH_TOKEN);
        assert_eq!(
            auth,
            vec![0xaa, 0x0c, 0x00, 0x00, 0x00, 0x85, 0x02, 0x05, 0x00, 0x00, 0xb5, 0x50, 0xa0, 0x69]
        );

        // Exact Earshot CMD_SET_ANC (0x0404) mode values: OFF=0x01, TRANS=0x02, ANC_MAX=0x08
        assert_eq!(
            build_opov1_anc_frame(3, "normal").unwrap(),
            vec![0xaa, 0x0a, 0x00, 0x00, 0x04, 0x04, 0x03, 0x03, 0x00, 0x01, 0x01, 0x01]
        );
        assert_eq!(
            build_opov1_anc_frame(4, "transparency").unwrap(),
            vec![0xaa, 0x0a, 0x00, 0x00, 0x04, 0x04, 0x04, 0x03, 0x00, 0x01, 0x01, 0x02]
        );
        assert_eq!(
            build_opov1_anc_frame(5, "noiseCanceling").unwrap(),
            vec![0xaa, 0x0a, 0x00, 0x00, 0x04, 0x04, 0x05, 0x03, 0x00, 0x01, 0x01, 0x08]
        );

        // Parse 0x8404 ANC ACK frame
        let ack = build_opov1_frame(5, OPOV1_RSP_ACK_ANC, &[0x00]);
        assert_eq!(parse_opov1_ack_status(&ack), Some(0x00));
        assert_eq!(parse_opov1_ack_status(&[0x01, 0x02]), None);

        // Decode LIVE CAPTURED realme Buds T310 (98-47-44-e9-22-a2) ch.6 responses!
        assert_eq!(
            decode_opov1_battery_summary(&[0x00, 0x03, 0x01, 0x50, 0x02, 0x46, 0x03, 0x00]).as_deref(),
            Some("L:80% R:70%")
        );
        let live_batt = decode_opov1_battery(&[0x00, 0x03, 0x01, 0x50, 0x02, 0x46, 0x03, 0x00]).unwrap();
        assert_eq!(live_batt.left, Some(80));
        assert_eq!(live_batt.right, Some(70));
        assert_eq!(live_batt.case, None);
        assert!(!live_batt.charging_any);

        assert_eq!(
            decode_opov1_firmware_summary(b"\x00\x021,2,1.1.0.45,2,2,1.1.0.45").as_deref(),
            Some("L:1.1.0.45 R:1.1.0.45")
        );
        let dual_hex = "00 03 10 b5 88 52 35 28 1e 02 01 1b 53 68 75 62 68 61 6d e2 80 99 73 20 4d 61 63 42 6f 6f 6b 20 41 69 72 20 28 33 29 74 f6 7a fc 10 5d 0f 00 00 0c 53 68 79 61 6d 61 27 73 20 46 33 36 e0 4c 12 6e 42 08 0f 00 00 0c 72 65 61 6c 6d 65 20 47 54 20 36 54";
        let dual_bytes: Vec<u8> = dual_hex
            .split_whitespace()
            .map(|h| u8::from_str_radix(h, 16).unwrap())
            .collect();
        let dual = decode_opov1_dual_devices(&dual_bytes);
        assert_eq!(dual.len(), 3);
        assert_eq!(dual[0], ("Shubham’s MacBook Air (3)".to_string(), true, true));
        assert_eq!(dual[1], ("Shyama's F36".to_string(), false, false));
        assert_eq!(dual[2], ("realme GT 6T".to_string(), false, false));
        assert_eq!(
            decode_opov1_anc_summary(&[0x00, 0x01, 0x01, 0x08]).as_deref(),
            Some("ANC Max")
        );
    }

    #[test]
    fn encodes_and_decodes_opov1_touch_gestures_and_gates_writes() {
        let query = build_opov1_query_gestures_frame(1);
        assert_eq!(query[0], 0xaa);
        assert_eq!(&query[4..6], &[0x08, 0x01]);
        assert_eq!(query[9], OPOV1_GESTURE_ACTIONS.len() as u8);

        let set_frame = build_opov1_set_gesture_frame(2, "left", "hold", 0x08).unwrap();
        assert_eq!(
            set_frame,
            vec![0xaa, 0x0c, 0x00, 0x00, 0x01, 0x04, 0x02, 0x05, 0x00, 0x01, 0x01, 0x01, 0x04, 0x08]
        );
        assert!(build_opov1_set_gesture_frame(3, "center", "hold", 0x08).is_err());
        assert!(build_opov1_set_gesture_frame(4, "right", "quad", 0x08).is_err());

        let decoded = decode_opov1_gestures(&[
            0x00, 0x03,
            0x01, 0x01, 0x02, 0x01, // L double -> Play/Pause
            0x02, 0x01, 0x03, 0x06, // R triple -> Next Track
            0x01, 0x01, 0x04, 0x08, // L hold -> Switch Noise Control
        ]);
        assert_eq!(decoded.len(), 3);
        assert_eq!(decoded[0].side, "left");
        assert_eq!(decoded[0].gesture, "double");
        assert_eq!(decoded[0].action_label, "Play / Pause");
        assert_eq!(decoded[1].side, "right");
        assert_eq!(decoded[1].gesture, "triple");
        assert_eq!(decoded[1].action_label, "Next Track");
        assert_eq!(decoded[2].action_code, 0x08);
        assert_eq!(decoded[2].action_label, "Switch Noise Control");

        let ack = build_opov1_frame(2, OPOV1_RSP_ACK_GESTURE, &[0x00]);
        assert_eq!(parse_opov1_gesture_ack_status(&ack), Some(0x00));

        // Write-gated by default (experimental_writes = false)
        let mut driver = RealmeDriver::new();
        driver.configure("realme Buds T310", "98-47-44-e9-22-a2", "T310");
        assert!(driver.query_touch_bindings().is_err());
        assert!(driver.set_touch_binding("left", "hold", 0x08).is_err());
        assert!(!should_retry_opov1(false, false, true, 0, 0, 1000));
        assert!(should_retry_opov1(true, false, true, 0, 0, 1000));
        assert!(!should_retry_opov1(true, true, false, 1000, 0, 20_000));
        assert!(!should_retry_opov1(true, false, true, 10_000, 1, 15_000));
        assert!(should_retry_opov1(true, false, true, 10_000, 1, 20_000));
        assert_eq!(opov1_backoff_ms(0), 10_000);
        assert_eq!(opov1_backoff_ms(1), 10_000);
        assert_eq!(opov1_backoff_ms(2), 20_000);
        assert_eq!(opov1_backoff_ms(3), 40_000);
        assert_eq!(opov1_backoff_ms(4), 60_000);
        assert_eq!(opov1_backoff_ms(9), 60_000);
        assert!(!should_retry_opov1(true, false, true, 10_000, 2, 25_000));
        assert!(should_retry_opov1(true, false, true, 10_000, 2, 30_000));
        assert!(recovery_hint_for_error(Some("IOReturn 0xe00002bc")).contains("multipoint peer"));
        assert!(recovery_hint_for_error(Some("IOReturn 0xe00002d6")).contains("Force Re-SDP"));
        assert!(recovery_hint_for_error(Some("IOReturn 0xe00002cd")).contains("not open"));
    }

    #[test]
    fn classifies_contention_and_jittered_ch6_backoff() {
        assert!(is_contention_error("RFCOMM open failed (IOReturn 0xe00002bc)"));
        assert!(is_contention_error("Channel busy or in use"));
        assert!(!is_contention_error("device out of range"));
        assert!(is_transient_ch6_error("RFCOMM writeSync failed (IOReturn 0xe00002e7)"));
        assert!(is_transient_ch6_error("SDP query timeout"));
        assert!(!is_transient_ch6_error("unsupported service UUID"));

        let d0 = ch6_jittered_backoff_ms(0, 1234);
        let d1 = ch6_jittered_backoff_ms(1, 5678);
        let d2 = ch6_jittered_backoff_ms(2, 9012);
        assert!((340..=460).contains(&d0), "d0={d0}");
        assert!((850..=1150).contains(&d1), "d1={d1}");
        assert!((1870..=2530).contains(&d2), "d2={d2}");
    }

    #[test]
    fn opov1_find_my_framing_classification_and_gating() {
        let frame_left = build_opov1_find_my_frame(7, "left").unwrap();
        let parsed = parse_opov1_frames(&frame_left);
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].cmd, OPOV1_CMD_FIND_MY);
        assert_eq!(parsed[0].seq, 7);
        assert_eq!(parsed[0].payload, vec![0x01, 0x01, 0x01]);

        let frame_both = build_opov1_find_my_frame(8, "both").unwrap();
        assert_eq!(parse_opov1_frames(&frame_both)[0].payload, vec![0x01, 0x03, 0x01]);
        assert!(build_opov1_find_my_frame(9, "headphone").is_err());

        let ack_ok = build_opov1_frame(7, OPOV1_RSP_ACK_FIND_MY, &[0x00]);
        assert_eq!(classify_opov1_find_my_response(&ack_ok), LocateAckClass::Acked);

        let ack_nack = build_opov1_frame(7, OPOV1_RSP_ACK_FIND_MY, &[0x05]);
        assert_eq!(
            classify_opov1_find_my_response(&ack_nack),
            LocateAckClass::UnsupportedOnFirmware(0x05)
        );

        let unrelated = build_opov1_frame(1, 0x0204, &[0x00]);
        assert_eq!(
            classify_opov1_find_my_response(&unrelated),
            LocateAckClass::NoResponse
        );

        // Capability gating: offline returns offline, connected+locked returns unsupported.
        let mut driver = RealmeDriver::new();
        driver.configure("realme Buds T310", "98-47-44-e9-22-a2", "T310");
        assert_eq!(driver.trigger_find_my_device("both").unwrap().status, "offline");
        driver.telemetry.link_state = "connected".to_string();
        assert_eq!(
            driver.trigger_find_my_device("both").unwrap().status,
            "unsupported"
        );
    }

    #[test]
    fn decodes_extended_opov1_colorway_in_ear_switches_and_push_frames() {
        // 0x8106 battery with charging bit
        let batt = decode_opov1_battery(&[0x00, 0x03, 0x01, 0x50, 0x02, 0xd8, 0x03, 0x3c]).unwrap();
        assert_eq!(batt.left, Some(80));
        assert_eq!(batt.right, Some(88));
        assert_eq!(batt.case, Some(60));
        assert!(batt.charging_any);

        // 0x810B colorway mapping + fallback
        let lavender = decode_opov1_colorway(&[0x00, 0x0a]).unwrap();
        assert_eq!(lavender.name, "Monet Lavender");
        assert_eq!(lavender.accent_hex, "#C8C3F7");
        assert_eq!(lavender.accent_secondary_hex.as_deref(), Some("#D977E0"));
        assert_eq!(decode_opov1_colorway(&[0x00, 0x01]).unwrap().name, "Agile White");
        assert_eq!(decode_opov1_colorway(&[0x00, 0x99]).unwrap().name, "Vibrant Black");

        // 0x8109 in-ear status
        assert_eq!(decode_opov1_in_ear(&[0x00, 0x02, 0x01, 0x00]), Some((true, false)));

        // 0x810D switches + 0x8110 volume enhancer + 0x8122 custom EQ slots
        let sw = decode_opov1_switches(&[0x00, 0x03, 0x06, 0x01, 0x11, 0x01, 0x1a, 0x00]);
        assert_eq!(sw.get("game"), Some(&true));
        assert_eq!(sw.get("dual"), Some(&true));
        assert_eq!(sw.get("wind"), Some(&false));
        assert_eq!(decode_opov1_vol_enhancer(&[0x00, 0x01]), Some(true));
        assert_eq!(decode_opov1_custom_eq_slots(&[0x00, 0x00]), Some(0));

        // 0x0204 unsolicited push frames
        assert_eq!(
            decode_opov1_push_event(&[0x02, 0x01, 0x01, 0x08]),
            Opov1PushEvent::AncByte(0x08)
        );
        assert_eq!(
            decode_opov1_push_event(&[0x03, 0x01, 0x01]),
            Opov1PushEvent::InEar { left: true, right: true }
        );
        assert!(matches!(
            decode_opov1_push_event(&[0x01, 0x01, 0x01, 0x46]),
            Opov1PushEvent::Battery(b) if b.left == Some(70)
        ));

        // Adaptive polling intervals
        assert_eq!(adaptive_poll_interval_ms(true, false, 0), 3_000);
        assert_eq!(adaptive_poll_interval_ms(false, false, 0), 15_000);
        assert_eq!(adaptive_poll_interval_ms(true, true, 0), 10_000);
        assert_eq!(adaptive_poll_interval_ms(true, false, 3), 40_000);

        // Write commands are strictly gated when experimental_writes is false
        let mut drv = RealmeDriver::new();
        drv.configure("realme Buds T310", "98-47-44-e9-22-a2", "T310");
        drv.telemetry.link_state = "connected".to_string();
        assert!(drv.set_opov1_switch(OPOV1_SWITCH_DUAL_DEVICE, true).is_err());
        assert!(drv.set_opov1_anc_strength(OPOV1_ANC_MODERATE).is_err());
        assert!(drv.set_opov1_vol_enhancer(true).is_err());
        assert!(drv.set_opov1_eq_preset(1).is_err());
        assert!(build_opov1_anc_strength_frame(1, 0xff).is_err());
    }
}

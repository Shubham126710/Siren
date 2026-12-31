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
    trace: PassiveTraceSnapshot,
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
                charging: false,
                anc_mode: "normal".to_string(),
                eq_bands: [0; EQ_BAND_COUNT],
                codec: "Bluetooth Audio · Probe Only".to_string(),
                link_state: "disconnected".to_string(),
                device_name: String::new(),
                device_model: "T310".to_string(),
                firmware: "—".to_string(),
                dual_connections: false,
                secondary_device: SecondaryDeviceStatus::default(),
                primary_host_name: super::read_host_name_cross_platform(),
            },
            trace_channel_open: false,
            trace,
        }
    }

    pub fn active_address(&self) -> Option<&str> {
        self.address.as_deref()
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
            self.open_passive_trace_if_enabled(&addr);
        }
        Ok(self.telemetry.clone())
    }

    fn disconnect_headset(&mut self) -> Result<(), String> {
        self.close_passive_trace();
        self.address = None;
        self.telemetry.battery = 0;
        self.telemetry.battery_reported = false;
        self.telemetry.charging = false;
        self.telemetry.link_state = "disconnected".to_string();
        self.telemetry.secondary_device = SecondaryDeviceStatus::default();
        Ok(())
    }

    fn get_headset_telemetry(&self) -> Result<HeadsetTelemetry, String> {
        let mut snapshot = self.telemetry.clone();
        #[cfg(target_os = "macos")]
        let reading = super::read_macos_accessory_battery(&snapshot.device_name);
        #[cfg(not(target_os = "macos"))]
        let reading: Option<(u8, bool)> = None;

        let (pct, charging, reported) = resolve_os_battery_snapshot(reading);
        snapshot.battery = pct;
        snapshot.charging = charging;
        snapshot.battery_reported = reported;
        Ok(snapshot)
    }

    fn set_anc_mode(&mut self, _mode: &str) -> Result<(), String> {
        Err("realme Buds T310 ANC protocol is not yet mapped — run the read-only probe first".to_string())
    }

    fn set_eq_bands(&mut self, _bands: [i8; EQ_BAND_COUNT]) -> Result<(), String> {
        Err("realme Buds T310 EQ protocol is not yet mapped — run the read-only probe first".to_string())
    }

    fn set_dual_connections(&mut self, _enabled: bool) -> Result<(), String> {
        Err("realme Buds T310 multipoint protocol is not yet mapped".to_string())
    }

    fn refresh_multipoint(&mut self) -> Result<SecondaryDeviceStatus, String> {
        Ok(SecondaryDeviceStatus::default())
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
}

use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};

use crate::adapters::{EQ_BAND_COUNT, EQ_MAX_DB, EQ_MIN_DB};

pub mod generic_bt;
pub mod realme;
pub mod registry;

pub use realme::{
    detect_host_dsp_status, diagnose_rfcomm_contention, HostDspStatus, Opov1Colorway,
    Opov1ProbeReport, PairedHostEntry, PassiveTraceSnapshot, RfcommContentionReport,
    TouchBindingEntry,
};
pub use registry::{all_driver_descriptors, detect_vendor, VendorDriverDescriptor, VendorKind};

/// Paired Bluetooth audio device metadata exposed to the Siren frontend.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PairedAudioDevice {
    pub address: String,
    pub name: String,
    pub model: String,
    pub rssi: i16,
    pub is_paired: bool,
    pub is_connected: bool,
    pub is_soundcore: bool,
    #[serde(default = "default_vendor_generic")]
    pub vendor: VendorKind,
}

fn default_vendor_generic() -> VendorKind {
    VendorKind::GenericBt
}

/// Cross-platform friendly local host name helper (`scutil` on macOS, `COMPUTERNAME` on Windows).
#[allow(dead_code)]
pub fn read_host_name_cross_platform() -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        return read_local_computer_name();
    }
    #[cfg(target_os = "windows")]
    {
        return std::env::var("COMPUTERNAME")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        None
    }
}

/// Read-only SDP + passive BLE GATT diagnostic probe result (`siren_bt_probe_device`).
pub fn probe_bluetooth_device_readonly(address: Option<&str>) -> Result<serde_json::Value, String> {
    #[cfg(target_os = "macos")]
    {
        let raw = macos_ffi::probe_device_json(address)?;
        serde_json::from_str(&raw)
            .map_err(|err| format!("Failed to parse probe JSON report: {err}"))
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = address;
        Err("Read-only SDP/BLE probe is currently implemented on macOS only".to_string())
    }
}

/// Secondary host (multipoint) link status reported by the headset firmware.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct SecondaryDeviceStatus {
    pub connected: bool,
    #[serde(default)]
    pub name: Option<String>,
    /// True only when the headset actually answered a multipoint list query (`0x0b 0x01`).
    #[serde(default)]
    pub known: bool,
}

/// Headset telemetry snapshot matching the Phase 2 IPC contract.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HeadsetTelemetry {
    pub battery: u8,
    #[serde(default = "default_true")]
    pub battery_reported: bool,
    #[serde(default)]
    pub battery_left: Option<u8>,
    #[serde(default)]
    pub battery_right: Option<u8>,
    #[serde(default)]
    pub battery_case: Option<u8>,
    pub charging: bool,
    pub anc_mode: String,
    pub eq_bands: [i8; EQ_BAND_COUNT],
    pub codec: String,
    pub link_state: String,
    pub device_name: String,
    pub device_model: String,
    pub firmware: String,
    #[serde(default = "default_true")]
    pub dual_connections: bool,
    #[serde(default)]
    pub secondary_device: SecondaryDeviceStatus,
    #[serde(default)]
    pub primary_host_name: Option<String>,
    #[serde(default)]
    pub active_eq_preset_id: Option<u8>,
    #[serde(default)]
    pub paired_hosts: Vec<PairedHostEntry>,
    #[serde(default)]
    pub touch_bindings: Vec<TouchBindingEntry>,
    #[serde(default)]
    pub telemetry_stale: bool,
    #[serde(default)]
    pub last_opov1_error: Option<String>,
    #[serde(default)]
    pub abilities_bitmap: Option<u32>,
    #[serde(default)]
    pub in_ear_left: Option<bool>,
    #[serde(default)]
    pub in_ear_right: Option<bool>,
    #[serde(default)]
    pub colorway: Option<Opov1Colorway>,
    #[serde(default)]
    pub anc_level_byte: Option<u8>,
    #[serde(default)]
    pub switches: std::collections::HashMap<String, bool>,
    #[serde(default)]
    pub volume_enhancer: Option<bool>,
    #[serde(default)]
    pub custom_eq_slots: Option<u8>,
}

fn default_true() -> bool {
    true
}

/// Estimate remaining listening time in minutes from model rating, battery %,
/// active noise mode, and optional Dual Connections multiplier (~0.92x).
#[allow(dead_code)]
pub fn estimate_listening_minutes(
    model: &str,
    battery_pct: u8,
    anc_mode: &str,
    dual_connections: bool,
) -> u32 {
    let base_hours: f64 = match (model, normalize_anc_mode(anc_mode).unwrap_or("normal")) {
        ("A3004", "noiseCanceling") => 40.0,
        ("A3004", "transparency") => 45.0,
        ("A3004", _) => 60.0,
        ("A3040", "noiseCanceling") => 50.0,
        ("A3040", "transparency") => 55.0,
        ("A3040", _) => 65.0,
        ("A3028", "noiseCanceling") => 40.0,
        ("A3028", "transparency") => 45.0,
        ("A3028", _) => 60.0,
        ("A3947", "noiseCanceling") => 8.0,
        ("A3947", "transparency") => 9.0,
        ("A3947", _) => 10.0,
        (_, "noiseCanceling") => 30.0,
        (_, "transparency") => 35.0,
        (_, _) => 40.0,
    };
    let clamped = f64::from(battery_pct.min(100));
    let dual_factor = if dual_connections { 0.92 } else { 1.0 };
    ((clamped / 100.0) * base_hours * dual_factor * 60.0).round() as u32
}

/// Result returned by `trigger_find_my_device` across all vendor drivers.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LocateResult {
    /// One of: `acked` | `unsupported_on_fw` | `channel_busy` | `unsupported` | `offline` | `error`.
    pub status: String,
    pub target: String,
    pub message: String,
    #[serde(default)]
    pub raw_response_hex: Option<String>,
    #[serde(default)]
    pub opcode: Option<String>,
    #[serde(default)]
    pub rfcomm_channel: Option<u8>,
}

/// Trait abstracting platform-specific Bluetooth Classic RFCOMM transports.
///
/// Implementations stay behind `SoundcoreState` so IOBluetooth packet I/O runs
/// on a blocking worker without changing IPC signatures or UI components.
pub trait HeadsetTransport: Send {
    fn list_paired_audio_devices(&self) -> Result<Vec<PairedAudioDevice>, String>;
    fn connect_headset(&mut self, address: &str) -> Result<HeadsetTelemetry, String>;
    fn disconnect_headset(&mut self) -> Result<(), String>;
    fn get_headset_telemetry(&self) -> Result<HeadsetTelemetry, String>;
    fn set_anc_mode(&mut self, mode: &str) -> Result<(), String>;
    fn set_eq_bands(&mut self, bands: [i8; EQ_BAND_COUNT]) -> Result<(), String>;
    fn set_dual_connections(&mut self, enabled: bool) -> Result<(), String>;
    fn refresh_multipoint(&mut self) -> Result<SecondaryDeviceStatus, String>;
    fn active_transport_meta(&self) -> (&'static str, Option<u8>) {
        ("RFCOMM", Some(10))
    }
    fn trigger_find_my_device(&mut self, target: &str) -> Result<LocateResult, String> {
        Ok(LocateResult {
            status: "unsupported".to_string(),
            target: target.to_string(),
            message: "Audio ring / locate is unavailable over standard desktop RFCOMM / A2DP for this model. Use last-seen timestamp and coordinates to locate it.".to_string(),
            raw_response_hex: None,
            opcode: None,
            rfcomm_channel: self.active_transport_meta().1,
        })
    }
    fn ensure_live_session(&mut self) {}
    fn force_resdp_reopen(&mut self) -> Result<HeadsetTelemetry, String> {
        Err("Force Re-SDP reopen is only available for realme OPOv1 devices".to_string())
    }
    fn get_passive_trace_status(&mut self) -> PassiveTraceSnapshot {
        PassiveTraceSnapshot::default()
    }
    fn set_passive_trace_enabled(&mut self, _enabled: bool) -> PassiveTraceSnapshot {
        PassiveTraceSnapshot::default()
    }
    fn set_experimental_writes(&mut self, _enabled: bool) -> bool {
        false
    }
    fn probe_ch6_readonly(&mut self) -> Result<Opov1ProbeReport, String> {
        Err("ch.6 OPOv1 probe is only available for realme devices".to_string())
    }
    fn query_touch_bindings(&mut self) -> Result<Vec<TouchBindingEntry>, String> {
        Err("Touch binding query is only available for realme OPOv1 devices".to_string())
    }
    fn set_touch_binding(
        &mut self,
        _side: &str,
        _gesture: &str,
        _action_code: u8,
    ) -> Result<(), String> {
        Err("Touch binding remap is only available for realme OPOv1 devices".to_string())
    }
    fn set_realme_switch(&mut self, _switch_id: u8, _enabled: bool) -> Result<(), String> {
        Err("OPOv1 switch control is only available for realme devices".to_string())
    }
    fn set_realme_anc_strength(&mut self, _mode_byte: u8) -> Result<(), String> {
        Err("OPOv1 ANC strength is only available for realme devices".to_string())
    }
    fn set_realme_eq_preset(&mut self, _preset_id: u8) -> Result<(), String> {
        Err("OPOv1 EQ preset write is only available for realme devices".to_string())
    }
    fn set_realme_vol_enhancer(&mut self, _enabled: bool) -> Result<(), String> {
        Err("OPOv1 Volume Enhancer is only available for realme devices".to_string())
    }
    fn set_realme_dual_device_action(
        &mut self,
        _host_name: &str,
        _connect: bool,
    ) -> Result<(), String> {
        Err("OPOv1 dual-device control is only available for realme devices".to_string())
    }
}

/// Managed Tauri state wrapping the active `HeadsetTransport`.
pub struct SoundcoreState {
    pub transport: Arc<Mutex<Box<dyn HeadsetTransport>>>,
}

impl SoundcoreState {
    pub fn new() -> Self {
        Self {
            transport: Arc::new(Mutex::new(Box::new(MultiVendorTransport::new()))),
        }
    }
}

/// Routes `HeadsetTransport` calls to the vendor driver matching the target
/// Bluetooth address so read-only devices (e.g. `realme Buds T310`) never open
/// a Soundcore RFCOMM `ch.10` session.
pub struct MultiVendorTransport {
    soundcore: Box<dyn HeadsetTransport>,
    realme: realme::RealmeDriver,
    generic: generic_bt::GenericBtDriver,
    active_vendor: VendorKind,
    active_address: Option<String>,
}

impl MultiVendorTransport {
    pub fn new() -> Self {
        Self {
            soundcore: create_default_transport(),
            realme: realme::RealmeDriver::new(),
            generic: generic_bt::GenericBtDriver::new(),
            active_vendor: VendorKind::Soundcore,
            active_address: None,
        }
    }

    fn disconnect_active(&mut self) {
        let _ = match self.active_vendor {
            VendorKind::Soundcore => self.soundcore.disconnect_headset(),
            VendorKind::Realme => self.realme.disconnect_headset(),
            VendorKind::GenericBt => self.generic.disconnect_headset(),
        };
    }
}

impl HeadsetTransport for MultiVendorTransport {
    fn list_paired_audio_devices(&self) -> Result<Vec<PairedAudioDevice>, String> {
        self.soundcore.list_paired_audio_devices()
    }

    fn connect_headset(&mut self, address: &str) -> Result<HeadsetTelemetry, String> {
        let trimmed = address.trim();
        if trimmed.is_empty() {
            return Err("Bluetooth MAC address is required".to_string());
        }
        let target_norm = normalize_mac_address(trimmed);
        let matched = self
            .soundcore
            .list_paired_audio_devices()
            .ok()
            .and_then(|list| {
                list.into_iter()
                    .find(|d| normalize_mac_address(&d.address) == target_norm)
            });

        let (name, model, vendor) = match matched {
            Some(dev) => (dev.name, dev.model, dev.vendor),
            None => {
                let v = detect_vendor("", trimmed, &[]);
                let inferred = match v {
                    VendorKind::Realme => "T310".to_string(),
                    VendorKind::Soundcore => "BT".to_string(),
                    VendorKind::GenericBt => "BT".to_string(),
                };
                (String::new(), inferred, v)
            }
        };

        if self.active_vendor != vendor {
            self.disconnect_active();
            self.active_vendor = vendor;
        }
        self.active_address = Some(trimmed.to_string());

        match vendor {
            VendorKind::Soundcore => self.soundcore.connect_headset(trimmed),
            VendorKind::Realme => {
                self.realme.configure(&name, trimmed, &model);
                self.realme.connect_headset(trimmed)
            }
            VendorKind::GenericBt => {
                self.generic.configure(&name, trimmed, &model);
                self.generic.connect_headset(trimmed)
            }
        }
    }

    fn disconnect_headset(&mut self) -> Result<(), String> {
        self.active_address = None;
        match self.active_vendor {
            VendorKind::Soundcore => self.soundcore.disconnect_headset(),
            VendorKind::Realme => self.realme.disconnect_headset(),
            VendorKind::GenericBt => self.generic.disconnect_headset(),
        }
    }

    fn get_headset_telemetry(&self) -> Result<HeadsetTelemetry, String> {
        let mut snapshot = match self.active_vendor {
            VendorKind::Soundcore => self.soundcore.get_headset_telemetry()?,
            VendorKind::Realme => self.realme.get_headset_telemetry()?,
            VendorKind::GenericBt => self.generic.get_headset_telemetry()?,
        };
        let target_addr_opt = self
            .active_address
            .as_deref()
            .or_else(|| self.realme.active_address());
        if let Some(target_addr) = target_addr_opt {
            if let Ok(list) = self.soundcore.list_paired_audio_devices() {
                let connected = os_device_is_connected(&list, target_addr);
                if !connected {
                    snapshot.link_state = "disconnected".to_string();
                    snapshot.battery = 0;
                    snapshot.battery_reported = false;
                    snapshot.battery_left = None;
                    snapshot.battery_right = None;
                    snapshot.battery_case = None;
                    snapshot.charging = false;
                    snapshot.secondary_device = SecondaryDeviceStatus::default();
                    snapshot.telemetry_stale = false;
                    snapshot.codec = match self.active_vendor {
                        VendorKind::Soundcore => "RFCOMM / SPP (idle)".to_string(),
                        VendorKind::Realme => "OPOv1 · RFCOMM ch.6 (idle)".to_string(),
                        VendorKind::GenericBt => "OS Bluetooth Audio (idle)".to_string(),
                    };
                } else if self.active_vendor == VendorKind::Realme {
                    snapshot.link_state = "connected".to_string();
                }
            }
        }
        Ok(snapshot)
    }

    fn set_anc_mode(&mut self, mode: &str) -> Result<(), String> {
        match self.active_vendor {
            VendorKind::Soundcore => self.soundcore.set_anc_mode(mode),
            VendorKind::Realme => self.realme.set_anc_mode(mode),
            VendorKind::GenericBt => self.generic.set_anc_mode(mode),
        }
    }

    fn set_eq_bands(&mut self, bands: [i8; EQ_BAND_COUNT]) -> Result<(), String> {
        match self.active_vendor {
            VendorKind::Soundcore => self.soundcore.set_eq_bands(bands),
            VendorKind::Realme => self.realme.set_eq_bands(bands),
            VendorKind::GenericBt => self.generic.set_eq_bands(bands),
        }
    }

    fn set_dual_connections(&mut self, enabled: bool) -> Result<(), String> {
        match self.active_vendor {
            VendorKind::Soundcore => self.soundcore.set_dual_connections(enabled),
            VendorKind::Realme => self.realme.set_dual_connections(enabled),
            VendorKind::GenericBt => self.generic.set_dual_connections(enabled),
        }
    }

    fn refresh_multipoint(&mut self) -> Result<SecondaryDeviceStatus, String> {
        match self.active_vendor {
            VendorKind::Soundcore => self.soundcore.refresh_multipoint(),
            VendorKind::Realme => self.realme.refresh_multipoint(),
            VendorKind::GenericBt => self.generic.refresh_multipoint(),
        }
    }

    fn active_transport_meta(&self) -> (&'static str, Option<u8>) {
        match self.active_vendor {
            VendorKind::Soundcore => ("RFCOMM", Some(10)),
            VendorKind::Realme => ("OPOv1", Some(realme::VENDOR_RFCOMM_CHANNEL)),
            VendorKind::GenericBt => ("RFCOMM", None),
        }
    }

    fn trigger_find_my_device(&mut self, target: &str) -> Result<LocateResult, String> {
        match self.active_vendor {
            VendorKind::Soundcore => self.soundcore.trigger_find_my_device(target),
            VendorKind::Realme => self.realme.trigger_find_my_device(target),
            VendorKind::GenericBt => self.generic.trigger_find_my_device(target),
        }
    }

    fn ensure_live_session(&mut self) {
        let target_addr_opt = self
            .active_address
            .clone()
            .or_else(|| self.realme.active_address().map(|s| s.to_string()));
        if let Some(target_addr) = target_addr_opt {
            if let Ok(list) = self.soundcore.list_paired_audio_devices() {
                let connected = os_device_is_connected(&list, &target_addr);
                if !connected {
                    match self.active_vendor {
                        VendorKind::Soundcore => {
                            let _ = self.soundcore.disconnect_headset();
                        }
                        VendorKind::Realme => {
                            self.realme.mark_os_disconnected();
                        }
                        VendorKind::GenericBt => {
                            let _ = self.generic.disconnect_headset();
                        }
                    }
                    return;
                }
                if self.active_vendor == VendorKind::Realme {
                    self.realme.mark_os_connected();
                }
            }
        }
        if self.active_vendor == VendorKind::Realme {
            self.realme.ensure_opov1_live();
        }
    }

    fn force_resdp_reopen(&mut self) -> Result<HeadsetTelemetry, String> {
        match self.active_vendor {
            VendorKind::Realme => self.realme.force_resdp_reopen(),
            _ => Err("Force Re-SDP reopen is only available for realme OPOv1 devices".to_string()),
        }
    }

    fn get_passive_trace_status(&mut self) -> PassiveTraceSnapshot {
        match self.active_vendor {
            VendorKind::Realme => self.realme.poll_passive_trace(),
            _ => PassiveTraceSnapshot::default(),
        }
    }

    fn set_passive_trace_enabled(&mut self, enabled: bool) -> PassiveTraceSnapshot {
        match self.active_vendor {
            VendorKind::Realme => self.realme.set_trace_enabled(enabled),
            _ => PassiveTraceSnapshot::default(),
        }
    }

    fn set_experimental_writes(&mut self, enabled: bool) -> bool {
        match self.active_vendor {
            VendorKind::Realme => self.realme.set_experimental_writes(enabled),
            _ => false,
        }
    }

    fn probe_ch6_readonly(&mut self) -> Result<Opov1ProbeReport, String> {
        match self.active_vendor {
            VendorKind::Realme => self.realme.probe_ch6_readonly(),
            _ => Err("ch.6 OPOv1 probe is only available for realme devices".to_string()),
        }
    }

    fn query_touch_bindings(&mut self) -> Result<Vec<TouchBindingEntry>, String> {
        match self.active_vendor {
            VendorKind::Realme => self.realme.query_touch_bindings(),
            _ => Err("Touch binding query is only available for realme OPOv1 devices".to_string()),
        }
    }

    fn set_touch_binding(
        &mut self,
        side: &str,
        gesture: &str,
        action_code: u8,
    ) -> Result<(), String> {
        match self.active_vendor {
            VendorKind::Realme => self.realme.set_touch_binding(side, gesture, action_code),
            _ => Err("Touch binding remap is only available for realme OPOv1 devices".to_string()),
        }
    }

    fn set_realme_switch(&mut self, switch_id: u8, enabled: bool) -> Result<(), String> {
        match self.active_vendor {
            VendorKind::Realme => self.realme.set_opov1_switch(switch_id, enabled),
            _ => Err("OPOv1 switch control is only available for realme devices".to_string()),
        }
    }

    fn set_realme_anc_strength(&mut self, mode_byte: u8) -> Result<(), String> {
        match self.active_vendor {
            VendorKind::Realme => self.realme.set_opov1_anc_strength(mode_byte),
            _ => Err("OPOv1 ANC strength is only available for realme devices".to_string()),
        }
    }

    fn set_realme_eq_preset(&mut self, preset_id: u8) -> Result<(), String> {
        match self.active_vendor {
            VendorKind::Realme => self.realme.set_opov1_eq_preset(preset_id),
            _ => Err("OPOv1 EQ preset write is only available for realme devices".to_string()),
        }
    }

    fn set_realme_vol_enhancer(&mut self, enabled: bool) -> Result<(), String> {
        match self.active_vendor {
            VendorKind::Realme => self.realme.set_opov1_vol_enhancer(enabled),
            _ => Err("OPOv1 Volume Enhancer is only available for realme devices".to_string()),
        }
    }

    fn set_realme_dual_device_action(
        &mut self,
        host_name: &str,
        connect: bool,
    ) -> Result<(), String> {
        match self.active_vendor {
            VendorKind::Realme => self.realme.set_opov1_dual_device_action(host_name, connect),
            _ => Err("OPOv1 dual-device control is only available for realme devices".to_string()),
        }
    }
}

impl Default for SoundcoreState {
    fn default() -> Self {
        Self::new()
    }
}

/// Returns `true` only when `target_addr` is present in the OS paired-device
/// list AND reported as currently connected. Devices that disappear from
/// `IOBluetoothDevice.pairedDevices` on macOS are honestly treated as offline.
pub(crate) fn os_device_is_connected(list: &[PairedAudioDevice], target_addr: &str) -> bool {
    let target_norm = normalize_mac_address(target_addr);
    if target_norm.is_empty() {
        return false;
    }
    list.iter()
        .find(|d| normalize_mac_address(&d.address) == target_norm)
        .is_some_and(|d| d.is_connected)
}

/// Normalize Bluetooth MAC addresses so `B0:38:E2:6D:B5:C3` and
/// `b0-38-e2-6d-b5-c3` compare equal.
pub fn normalize_mac_address(addr: &str) -> String {
    addr.chars()
        .filter(|c| c.is_ascii_hexdigit())
        .map(|c| c.to_ascii_lowercase())
        .collect()
}

/// Normalize frontend/UI ANC mode strings into canonical protocol labels.
pub fn normalize_anc_mode(mode: &str) -> Result<&'static str, String> {
    match mode.trim() {
        "noiseCanceling" | "noise_canceling" | "anc" | "NoiseCanceling" => Ok("noiseCanceling"),
        "transparency" | "Transparency" => Ok("transparency"),
        "normal" | "off" | "Normal" => Ok("normal"),
        other => Err(format!("Unsupported ANC mode: {other}")),
    }
}

/// Map canonical ANC mode string to Soundcore Q20i (A3004) RFCOMM mode byte.
pub fn anc_mode_to_byte(mode: &str) -> Result<u8, String> {
    match normalize_anc_mode(mode)? {
        "noiseCanceling" => Ok(0x00),
        "transparency" => Ok(0x01),
        _ => Ok(0x02), // normal
    }
}

/// Map Soundcore Q20i (A3004) RFCOMM mode byte to canonical ANC mode string.
pub fn anc_byte_to_mode(byte: u8) -> Option<&'static str> {
    match byte {
        0x00 => Some("noiseCanceling"),
        0x01 => Some("transparency"),
        0x02 => Some("normal"),
        _ => None,
    }
}

/// Validate 8-band EQ gains against Siren's hardware safety range (`-12..=+12 dB`).
pub fn validate_eq_bands(bands: [i8; EQ_BAND_COUNT]) -> Result<(), String> {
    for (index, gain) in bands.iter().enumerate() {
        if !(EQ_MIN_DB..=EQ_MAX_DB).contains(gain) {
            return Err(format!(
                "EQ band {index} gain {gain} dB out of range ({EQ_MIN_DB}..={EQ_MAX_DB})"
            ));
        }
    }
    Ok(())
}

/// Build a Soundcore RFCOMM command frame following `gmallios/SoundcoreManager`
/// packet framing conventions (also compatible with OpenSCQ30 headers):
///
/// `[0x08, 0xee, 0x00, 0x00, 0x00, group, cmd, len_lo, len_hi, ...payload, checksum]`
/// where `checksum` is the low 8-bit modular sum of all preceding bytes.
pub fn build_soundcore_frame(group: u8, cmd: u8, payload: &[u8]) -> Vec<u8> {
    // Frame header (9 bytes) + payload + trailing checksum byte.
    let total_len = (9 + payload.len() + 1) as u16;
    let [len_lo, len_hi] = total_len.to_le_bytes();

    let mut frame = Vec::with_capacity(total_len as usize);
    frame.extend_from_slice(&[0x08, 0xee, 0x00, 0x00, 0x00, group, cmd, len_lo, len_hi]);
    frame.extend_from_slice(payload);

    let checksum = frame.iter().fold(0u8, |acc, &b| acc.wrapping_add(b));
    frame.push(checksum);
    frame
}

/// Parsed inbound Soundcore packet (`[0x09, 0xff, ...]`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedSoundcoreFrame {
    pub group: u8,
    pub cmd: u8,
    pub payload: Vec<u8>,
}

/// Verify `[0x09, 0xff]` header and trailing modular sum checksum.
#[allow(dead_code)]
pub fn parse_soundcore_frame(bytes: &[u8]) -> Option<ParsedSoundcoreFrame> {
    if bytes.len() < 10 || bytes[0] != 0x09 || bytes[1] != 0xff {
        return None;
    }
    let declared_len = u16::from_le_bytes([bytes[7], bytes[8]]) as usize;
    if declared_len < 10 || bytes.len() < declared_len {
        return None;
    }
    let frame = &bytes[..declared_len];
    let expected = frame[..declared_len - 1]
        .iter()
        .fold(0u8, |acc, &b| acc.wrapping_add(b));
    if frame[declared_len - 1] != expected {
        return None;
    }
    Some(ParsedSoundcoreFrame {
        group: frame[5],
        cmd: frame[6],
        payload: frame[9..declared_len - 1].to_vec(),
    })
}

/// Parse macOS `pmset -g accps` output to read the exact HFP/CoreBluetooth
/// accessory battery percentage (e.g. `70%`) and charging state when available.
#[cfg(any(target_os = "macos", test))]
pub fn parse_pmset_accps_battery(output: &str, device_name: &str) -> Option<(u8, bool)> {
    let target = device_name.trim().to_lowercase();
    if target.is_empty() {
        return None;
    }

    for line in output.lines() {
        let trimmed = line.trim();
        if !trimmed.starts_with('-') {
            continue;
        }
        let lower = trimmed.to_lowercase();
        if !lower.contains(&target) {
            continue;
        }
        let pct = trimmed
            .split('%')
            .next()
            .and_then(|before| before.rsplit(|c: char| !c.is_ascii_digit()).next())
            .and_then(|digits| digits.parse::<u8>().ok())
            .filter(|&v| v <= 100)?;
        let is_charging = lower.contains("charging") && !lower.contains("discharging");
        return Some((pct, is_charging));
    }

    None
}

#[cfg(target_os = "macos")]
fn read_macos_accessory_battery(device_name: &str) -> Option<(u8, bool)> {
    let output = std::process::Command::new("pmset")
        .args(["-g", "accps"])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let parsed = parse_pmset_accps_battery(&text, device_name);
    if bt_debug_enabled() {
        if let Some((pct, chg)) = parsed {
            eprintln!("[siren-rfcomm] macOS pmset battery for '{device_name}': {pct}% (charging={chg})");
        }
    }
    parsed
}

/// Format raw bytes as lowercase space-separated hex for `SIREN_BT_DEBUG=1` tracing.
#[allow(dead_code)]
pub fn format_hex(bytes: &[u8]) -> String {
    bytes
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<Vec<_>>()
        .join(" ")
}

#[allow(dead_code)]
fn bt_debug_enabled() -> bool {
    std::env::var("SIREN_BT_DEBUG")
        .map(|v| matches!(v.trim(), "1" | "true" | "TRUE" | "yes"))
        .unwrap_or(false)
}

#[allow(dead_code)]
fn format_ascii_preview(bytes: &[u8]) -> String {
    bytes
        .iter()
        .map(|&b| if (0x20..=0x7e).contains(&b) { b as char } else { '.' })
        .collect()
}

#[allow(dead_code)]
fn log_bt_frame(dir: &str, bytes: &[u8]) {
    if bt_debug_enabled() {
        eprintln!(
            "[siren-rfcomm] {dir} ({} bytes): {}",
            bytes.len(),
            format_hex(bytes)
        );
        if dir == "RX" && bytes.len() >= 12 {
            eprintln!(
                "[siren-rfcomm] RX ascii: {}",
                format_ascii_preview(bytes)
            );
        }
    }
}

/// Parsed entry from Soundcore `0x0b 0x01` (`DualConnectionsDevicePacket`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DualConnectionEntry {
    pub is_connected: bool,
    pub mac_address: [u8; 6],
    pub name: String,
}

/// Parsed multi-device response body for Soundcore command `[0x0b, 0x01]`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DualConnectionsDevicePacket {
    pub total_packets: u8,
    pub current_packet_index: u8,
    pub devices: Vec<DualConnectionEntry>,
}

/// Parse an inbound Soundcore `[0x0b, 0x01]` dual-connection device packet
/// matching `Oppzippy/OpenSCQ30`'s exact binary layout:
///   `[total_packets, current_packet_index, ...(entry_len, is_connected, mac[6], utf8_name[entry_len - 8])]`
#[allow(dead_code)]
pub fn parse_dual_connections_packet(payload: &[u8]) -> Option<DualConnectionsDevicePacket> {
    if payload.len() < 2 {
        return None;
    }
    let total_packets = payload[0];
    let current_packet_index = payload[1];
    let mut cursor = 2;
    let mut devices = Vec::new();

    while cursor < payload.len() {
        let entry_len = payload[cursor] as usize;
        if entry_len < 8 || cursor + entry_len > payload.len() {
            break;
        }
        let is_connected = payload[cursor + 1] != 0;
        let mut mac_address = [0u8; 6];
        mac_address.copy_from_slice(&payload[cursor + 2..cursor + 8]);
        let name_bytes = &payload[cursor + 8..cursor + entry_len];
        let trimmed_end = name_bytes
            .iter()
            .position(|&b| b == 0)
            .unwrap_or(name_bytes.len());
        let name = String::from_utf8_lossy(&name_bytes[..trimmed_end])
            .trim()
            .to_string();
        devices.push(DualConnectionEntry {
            is_connected,
            mac_address,
            name,
        });
        cursor += entry_len;
    }

    Some(DualConnectionsDevicePacket {
        total_packets,
        current_packet_index,
        devices,
    })
}

/// Select the secondary connected host (phone/tablet/other PC) from the Q20i's
/// `0x0b 0x01` device list, excluding this Mac by exact MAC (normal or reversed byte order)
/// and falling back to computer name match when needed.
#[allow(dead_code)]
pub fn pick_secondary_device(
    entries: &[DualConnectionEntry],
    local_mac: Option<[u8; 6]>,
) -> SecondaryDeviceStatus {
    let connected: Vec<&DualConnectionEntry> =
        entries.iter().filter(|e| e.is_connected).collect();
    if connected.is_empty() {
        return SecondaryDeviceStatus {
            connected: false,
            name: None,
            known: true,
        };
    }

    let local_mac_rev = local_mac.map(|m| [m[5], m[4], m[3], m[2], m[1], m[0]]);

    // Filter out this Mac by exact BT MAC address first (both normal and LE reversed order),
    // otherwise by host name heuristic.
    let others: Vec<&DualConnectionEntry> = connected
        .iter()
        .copied()
        .filter(|e| {
            if let Some(mac) = local_mac {
                if e.mac_address == mac {
                    return false;
                }
            }
            if let Some(rev) = local_mac_rev {
                if e.mac_address == rev {
                    return false;
                }
            }
            let lower = e.name.to_lowercase();
            !(lower.contains("macbook")
                || lower.contains("imac")
                || lower.contains("mac mini")
                || lower.contains("mac studio"))
        })
        .collect();

    if let Some(dev) = others.first() {
        let name = if dev.name.is_empty() {
            None
        } else {
            Some(dev.name.clone())
        };
        return SecondaryDeviceStatus {
            connected: true,
            name,
            known: true,
        };
    }

    if connected.len() >= 2 {
        let dev = connected[1];
        return SecondaryDeviceStatus {
            connected: true,
            name: if dev.name.is_empty() {
                None
            } else {
                Some(dev.name.clone())
            },
            known: true,
        };
    }

    SecondaryDeviceStatus {
        connected: false,
        name: None,
        known: true,
    }
}

/// Read this Mac's friendly host name via `scutil --get ComputerName`.
#[cfg(target_os = "macos")]
fn read_local_computer_name() -> Option<String> {
    let output = std::process::Command::new("scutil")
        .args(["--get", "ComputerName"])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let name = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if name.is_empty() {
        None
    } else {
        Some(name)
    }
}

/// Read this Mac's Bluetooth controller MAC address via `system_profiler` so we
/// can cleanly distinguish the Mac from the secondary connected host in `0x0b 0x01`.
#[cfg(target_os = "macos")]
fn read_local_mac_address() -> Option<[u8; 6]> {
    let output = std::process::Command::new("system_profiler")
        .args(["SPBluetoothDataType"])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let mut in_controller = false;
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("Bluetooth Controller:") {
            in_controller = true;
            continue;
        }
        if in_controller && trimmed.starts_with("Address:") {
            let addr = trimmed.trim_start_matches("Address:").trim();
            let norm = normalize_mac_address(addr);
            if norm.len() == 12 {
                let mut mac = [0u8; 6];
                for i in 0..6 {
                    mac[i] = u8::from_str_radix(&norm[i * 2..i * 2 + 2], 16).ok()?;
                }
                return Some(mac);
            }
            return None;
        }
    }
    None
}

#[allow(dead_code)]
fn infer_soundcore_model(name: &str) -> String {
    let lower = name.to_lowercase();
    if lower.contains("t310") {
        "T310".to_string()
    } else if lower.contains("q20i") {
        "A3004".to_string()
    } else if lower.contains("q45") {
        "A3040".to_string()
    } else if lower.contains("liberty 4 nc") {
        "A3947".to_string()
    } else if lower.contains("q30") {
        "A3028".to_string()
    } else {
        "BT".to_string()
    }
}

/// Shared decoder for Soundcore `A3004` (`0x01 0x01`) 61-byte state payloads,
/// reused by both macOS `IOBluetooth` and Windows WinRT `StreamSocket` transports.
#[allow(dead_code)]
pub fn apply_soundcore_state_payload(telemetry: &mut HeadsetTelemetry, payload: &[u8]) {
    // Verified against live soundcore Q20i (A3004) 61-byte state payload:
    //   [0]      battery level (0..=5 discrete bar, or 6..=100 direct percent)
    //   [1]      charging flag (0 or 1)
    //   [2..7]   ASCII firmware version (e.g. "00.26")
    //   [7..11]  ASCII numeric model suffix (e.g. "3004" -> "A3004")
    //   [25..33] 8-band EQ gains encoded as offset-120 in 0.1 dB steps (0x78 = 0 dB)
    //   [35]     ANC mode byte (0x00=ANC, 0x01=Transparency, 0x02=Normal)
    if let Some(&batt_raw) = payload.first() {
        telemetry.battery = match batt_raw {
            0..=5 => {
                telemetry.battery_reported = true;
                batt_raw * 20
            }
            6..=100 => {
                telemetry.battery_reported = true;
                batt_raw
            }
            _ => telemetry.battery,
        };
    }
    if let Some(&charging_raw) = payload.get(1) {
        telemetry.charging = charging_raw != 0;
    }
    if payload.len() >= 7 {
        if let Ok(fw) = std::str::from_utf8(&payload[2..7]) {
            let trimmed = fw.trim_matches(|c: char| !c.is_ascii_graphic());
            if !trimmed.is_empty() {
                telemetry.firmware = trimmed.to_string();
            }
        }
    }
    if payload.len() >= 11 {
        if let Ok(model_suffix) = std::str::from_utf8(&payload[7..11]) {
            let digits = model_suffix.trim_matches(|c: char| !c.is_ascii_alphanumeric());
            if !digits.is_empty() {
                telemetry.device_model = format!("A{digits}");
            }
        }
    }
    if payload.len() >= 33 {
        let mut decoded = [0i8; EQ_BAND_COUNT];
        for (i, &b) in payload[25..33].iter().enumerate() {
            decoded[i] = ((i16::from(b) - 120) / 10)
                .clamp(i16::from(EQ_MIN_DB), i16::from(EQ_MAX_DB)) as i8;
        }
        telemetry.eq_bands = decoded;
    }
    if let Some(&anc_byte) = payload.get(35) {
        if let Some(mode) = anc_byte_to_mode(anc_byte) {
            telemetry.anc_mode = mode.to_string();
        }
    }
}

#[cfg(any(not(any(target_os = "macos", target_os = "windows")), test))]
fn default_paired_catalog() -> Vec<PairedAudioDevice> {
    vec![
        PairedAudioDevice {
            address: "E8:EE:CC:30:04:01".to_string(),
            name: "Soundcore Q20i".to_string(),
            model: "A3004".to_string(),
            rssi: -58,
            is_paired: true,
            is_connected: false,
            is_soundcore: true,
            vendor: VendorKind::Soundcore,
        },
        PairedAudioDevice {
            address: "E8:EE:CC:30:40:02".to_string(),
            name: "Soundcore Space Q45".to_string(),
            model: "A3040".to_string(),
            rssi: -48,
            is_paired: true,
            is_connected: true,
            is_soundcore: true,
            vendor: VendorKind::Soundcore,
        },
        PairedAudioDevice {
            address: "E8:EE:CC:39:47:03".to_string(),
            name: "Soundcore Liberty 4 NC".to_string(),
            model: "A3947".to_string(),
            rssi: -52,
            is_paired: true,
            is_connected: false,
            is_soundcore: true,
            vendor: VendorKind::Soundcore,
        },
        PairedAudioDevice {
            address: "E8:EE:CC:30:28:04".to_string(),
            name: "Soundcore Life Q30".to_string(),
            model: "A3028".to_string(),
            rssi: -61,
            is_paired: true,
            is_connected: false,
            is_soundcore: true,
            vendor: VendorKind::Soundcore,
        },
    ]
}

#[cfg(target_os = "macos")]
mod macos_ffi {
    use std::ffi::{CStr, CString};
    use std::os::raw::c_char;

    extern "C" {
        fn siren_bt_list_paired(
            out_json: *mut c_char,
            out_len: usize,
            err_buf: *mut c_char,
            err_len: usize,
        ) -> i32;

        fn siren_bt_open_rfcomm_exact(
            address: *const c_char,
            channel_id: u8,
            timeout_ms: i32,
            err_buf: *mut c_char,
            err_len: usize,
        ) -> i32;

        fn siren_bt_reopen_rfcomm_with_sdp(
            address: *const c_char,
            uuid_hex_no_dash: *const c_char,
            fallback_channel: u8,
            timeout_ms: i32,
            opened_channel: *mut u8,
            err_buf: *mut c_char,
            err_len: usize,
        ) -> i32;

        fn siren_bt_open_rfcomm(
            address: *const c_char,
            preferred_channel: u8,
            timeout_ms: i32,
            opened_channel: *mut u8,
            err_buf: *mut c_char,
            err_len: usize,
        ) -> i32;

        fn siren_bt_write(
            data: *const u8,
            len: usize,
            timeout_ms: i32,
            err_buf: *mut c_char,
            err_len: usize,
        ) -> i32;

        fn siren_bt_read(
            out_buf: *mut u8,
            max_len: usize,
            timeout_ms: i32,
            out_read: *mut usize,
            err_buf: *mut c_char,
            err_len: usize,
        ) -> i32;

        fn siren_bt_close();

        fn siren_bt_probe_device(
            address: *const c_char,
            out_json: *mut c_char,
            out_len: usize,
            err_buf: *mut c_char,
            err_len: usize,
        ) -> i32;
    }

    pub fn probe_device_json(address: Option<&str>) -> Result<String, String> {
        let c_addr = match address.map(str::trim).filter(|s| !s.is_empty()) {
            Some(a) => Some(
                CString::new(a)
                    .map_err(|_| "Bluetooth address contains null byte".to_string())?,
            ),
            None => None,
        };
        let mut out = vec![0u8; 64 * 1024];
        let mut err = vec![0u8; 512];
        let rc = unsafe {
            siren_bt_probe_device(
                c_addr.as_ref().map(|c| c.as_ptr()).unwrap_or(std::ptr::null()),
                out.as_mut_ptr() as *mut c_char,
                out.len(),
                err.as_mut_ptr() as *mut c_char,
                err.len(),
            )
        };
        if rc != 0 {
            return Err(read_c_err(&err));
        }
        let cstr = unsafe { CStr::from_ptr(out.as_ptr() as *const c_char) };
        Ok(cstr.to_string_lossy().into_owned())
    }

    fn read_c_err(buf: &[u8]) -> String {
        let end = buf.iter().position(|&b| b == 0).unwrap_or(buf.len());
        String::from_utf8_lossy(&buf[..end]).trim().to_string()
    }

    pub fn list_paired_json() -> Result<String, String> {
        let mut out = vec![0u8; 32 * 1024];
        let mut err = vec![0u8; 512];
        let rc = unsafe {
            siren_bt_list_paired(
                out.as_mut_ptr() as *mut c_char,
                out.len(),
                err.as_mut_ptr() as *mut c_char,
                err.len(),
            )
        };
        if rc != 0 {
            return Err(read_c_err(&err));
        }
        let cstr = unsafe { CStr::from_ptr(out.as_ptr() as *const c_char) };
        Ok(cstr.to_string_lossy().into_owned())
    }

    pub fn open_rfcomm_exact(
        address: &str,
        channel_id: u8,
        timeout_ms: i32,
    ) -> Result<(), String> {
        let c_addr =
            CString::new(address).map_err(|_| "Bluetooth address contains null byte".to_string())?;
        let mut err = vec![0u8; 512];
        let rc = unsafe {
            siren_bt_open_rfcomm_exact(
                c_addr.as_ptr(),
                channel_id,
                timeout_ms,
                err.as_mut_ptr() as *mut c_char,
                err.len(),
            )
        };
        if rc != 0 {
            return Err(read_c_err(&err));
        }
        Ok(())
    }

    pub fn reopen_rfcomm_with_sdp(
        address: &str,
        uuid_hex_no_dash: &str,
        fallback_channel: u8,
        timeout_ms: i32,
    ) -> Result<u8, String> {
        let c_addr =
            CString::new(address).map_err(|_| "Bluetooth address contains null byte".to_string())?;
        let c_uuid = CString::new(uuid_hex_no_dash)
            .map_err(|_| "UUID contains null byte".to_string())?;
        let mut opened: u8 = fallback_channel;
        let mut err = vec![0u8; 512];
        let rc = unsafe {
            siren_bt_reopen_rfcomm_with_sdp(
                c_addr.as_ptr(),
                c_uuid.as_ptr(),
                fallback_channel,
                timeout_ms,
                &mut opened,
                err.as_mut_ptr() as *mut c_char,
                err.len(),
            )
        };
        if rc != 0 {
            return Err(read_c_err(&err));
        }
        Ok(opened)
    }

    pub fn open_rfcomm(
        address: &str,
        preferred_channel: u8,
        timeout_ms: i32,
    ) -> Result<u8, String> {
        let c_addr =
            CString::new(address).map_err(|_| "Bluetooth address contains null byte".to_string())?;
        let mut opened_channel: u8 = 0;
        let mut err = vec![0u8; 512];
        let rc = unsafe {
            siren_bt_open_rfcomm(
                c_addr.as_ptr(),
                preferred_channel,
                timeout_ms,
                &mut opened_channel,
                err.as_mut_ptr() as *mut c_char,
                err.len(),
            )
        };
        if rc != 0 {
            return Err(read_c_err(&err));
        }
        Ok(opened_channel)
    }

    pub fn write(data: &[u8], timeout_ms: i32) -> Result<(), String> {
        let mut err = vec![0u8; 512];
        let rc = unsafe {
            siren_bt_write(
                data.as_ptr(),
                data.len(),
                timeout_ms,
                err.as_mut_ptr() as *mut c_char,
                err.len(),
            )
        };
        if rc != 0 {
            return Err(read_c_err(&err));
        }
        Ok(())
    }

    /// Returns `Ok(Some(bytes))` on data, `Ok(None)` on timeout, or `Err(...)` on close/error.
    pub fn read(max_len: usize, timeout_ms: i32) -> Result<Option<Vec<u8>>, String> {
        let mut buf = vec![0u8; max_len];
        let mut out_read: usize = 0;
        let mut err = vec![0u8; 512];
        let rc = unsafe {
            siren_bt_read(
                buf.as_mut_ptr(),
                buf.len(),
                timeout_ms,
                &mut out_read,
                err.as_mut_ptr() as *mut c_char,
                err.len(),
            )
        };
        match rc {
            0 => {
                buf.truncate(out_read);
                Ok(Some(buf))
            }
            1 => Ok(None),
            _ => Err(read_c_err(&err)),
        }
    }

    pub fn close() {
        unsafe { siren_bt_close() };
    }
}

#[cfg(target_os = "macos")]
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawPairedDevice {
    address: String,
    name: String,
    rssi: i16,
    is_paired: bool,
    is_connected: bool,
    is_soundcore: bool,
}

#[cfg(target_os = "macos")]
pub struct MacOsSoundcoreTransport {
    active_address: Option<String>,
    opened_channel: Option<u8>,
    local_mac: Option<[u8; 6]>,
    telemetry: HeadsetTelemetry,
}

#[cfg(target_os = "macos")]
impl MacOsSoundcoreTransport {
    /// Live macOS `IOBluetooth` RFCOMM transport for Soundcore Classic devices
    /// (targeted at Q20i / `A3004`, compatible with `OpenSCQ30` packet framing).
    ///
    /// Set `SIREN_BT_DEBUG=1` in the environment to print raw TX/RX hex frames.
    pub fn new() -> Self {
        Self {
            active_address: None,
            opened_channel: None,
            local_mac: read_local_mac_address(),
            telemetry: HeadsetTelemetry {
                battery: 0,
                battery_reported: false,
                battery_left: None,
                battery_right: None,
                battery_case: None,
                charging: false,
                anc_mode: "normal".to_string(),
                eq_bands: [0; EQ_BAND_COUNT],
                codec: "RFCOMM / SPP (idle)".to_string(),
                link_state: "disconnected".to_string(),
                device_name: String::new(),
                device_model: "—".to_string(),
                firmware: "—".to_string(),
                dual_connections: true,
                secondary_device: SecondaryDeviceStatus::default(),
                primary_host_name: read_local_computer_name(),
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
        }
    }

    fn apply_state_payload(&mut self, payload: &[u8]) {
        apply_soundcore_state_payload(&mut self.telemetry, payload);
    }

    fn refresh_macos_battery(&mut self) {
        if let Some((pct, charging)) = read_macos_accessory_battery(&self.telemetry.device_name) {
            self.telemetry.battery = pct;
            self.telemetry.battery_reported = true;
            self.telemetry.charging = charging;
        }
    }

    fn drain_stale_rx(&mut self) {
        // Flush any late/unsolicited buffered frames before issuing a fresh 0x0b 0x01 poll
        // so stale multipoint responses can never be replayed.
        for _ in 0..8 {
            match macos_ffi::read(512, 25) {
                Ok(Some(rx)) => {
                    if bt_debug_enabled() {
                        eprintln!(
                            "[siren-rfcomm] drained stale RX ({} bytes): {}",
                            rx.len(),
                            format_hex(&rx)
                        );
                    }
                    if let Some(parsed) = parse_soundcore_frame(&rx) {
                        if parsed.group == 0x01 && parsed.cmd == 0x01 {
                            self.apply_state_payload(&parsed.payload);
                            self.refresh_macos_battery();
                        }
                    }
                }
                _ => break,
            }
        }
    }

    fn set_secondary_device_logged(&mut self, next: SecondaryDeviceStatus) {
        if self.telemetry.secondary_device != next {
            if bt_debug_enabled() {
                eprintln!(
                    "[siren-rfcomm] multipoint transition: {:?} -> {:?}",
                    self.telemetry.secondary_device, next
                );
            }
            self.telemetry.secondary_device = next;
        }
    }

    fn query_dual_connections_devices(&mut self) {
        self.drain_stale_rx();

        let packet = build_soundcore_frame(0x0b, 0x01, &[]);
        log_bt_frame("TX", &packet);
        if macos_ffi::write(&packet, 2000).is_err() {
            self.set_secondary_device_logged(SecondaryDeviceStatus::default());
            return;
        }

        let mut all_devices: Vec<DualConnectionEntry> = Vec::new();
        let mut received_valid_reply = false;
        let deadline = std::time::Instant::now() + std::time::Duration::from_millis(2000);
        let mut expected_total: Option<u8> = None;

        loop {
            let remaining = deadline
                .saturating_duration_since(std::time::Instant::now())
                .as_millis() as i32;
            if remaining <= 0 {
                if bt_debug_enabled() && !received_valid_reply {
                    eprintln!("[siren-rfcomm] RX timeout waiting for 0b 01");
                }
                break;
            }
            match macos_ffi::read(512, remaining.min(900)) {
                Ok(Some(rx)) => {
                    log_bt_frame("RX", &rx);
                    if let Some(parsed) = parse_soundcore_frame(&rx) {
                        if parsed.group == 0x01 && parsed.cmd == 0x01 {
                            self.apply_state_payload(&parsed.payload);
                            self.refresh_macos_battery();
                            continue;
                        }
                        if parsed.group == 0x0b && parsed.cmd == 0x01 {
                            if let Some(pkt) = parse_dual_connections_packet(&parsed.payload) {
                                received_valid_reply = true;
                                if bt_debug_enabled() {
                                    eprintln!(
                                        "[siren-rfcomm] 0b 01 packet {}/{}: {:?}",
                                        pkt.current_packet_index, pkt.total_packets, pkt.devices
                                    );
                                }
                                expected_total = Some(pkt.total_packets);
                                all_devices.extend(pkt.devices);
                                if pkt.current_packet_index >= pkt.total_packets {
                                    break;
                                }
                            } else {
                                break;
                            }
                        }
                    }
                }
                Ok(None) => {
                    if expected_total.is_none() && bt_debug_enabled() {
                        eprintln!("[siren-rfcomm] RX timeout waiting for 0b 01");
                    }
                    break;
                }
                Err(_) => break,
            }
        }

        if received_valid_reply {
            let next = pick_secondary_device(&all_devices, self.local_mac);
            self.set_secondary_device_logged(next);
        } else {
            self.set_secondary_device_logged(SecondaryDeviceStatus::default());
        }
    }

    fn send_and_trace(
        &mut self,
        packet: &[u8],
        expected_group: u8,
        expected_cmd: u8,
        read_timeout_ms: i32,
    ) -> Result<Option<Vec<u8>>, String> {
        log_bt_frame("TX", packet);
        if let Err(err) = macos_ffi::write(packet, 2000) {
            let lower = err.to_lowercase();
            let fatal_link = lower.contains("0xe00002e7")
                || lower.contains("0xe00002c0")
                || lower.contains("0xe00002d6")
                || lower.contains("0xe00002cd")
                || lower.contains("0xe00002f0")
                || lower.contains("not open");
            if fatal_link {
                if bt_debug_enabled() {
                    eprintln!("[siren-rfcomm] closing stale RFCOMM handle after write error: {err}");
                }
                macos_ffi::close();
                self.active_address = None;
                self.opened_channel = None;
                self.telemetry.link_state = "disconnected".to_string();
                self.set_secondary_device_logged(SecondaryDeviceStatus::default());
            }
            return Err(err);
        }

        let deadline =
            std::time::Instant::now() + std::time::Duration::from_millis(read_timeout_ms.max(200) as u64);

        loop {
            let remaining = deadline
                .saturating_duration_since(std::time::Instant::now())
                .as_millis() as i32;
            if remaining <= 0 {
                if bt_debug_enabled() {
                    eprintln!(
                        "[siren-rfcomm] RX timeout waiting for {expected_group:02x} {expected_cmd:02x} after {read_timeout_ms}ms"
                    );
                }
                return Ok(None);
            }

            match macos_ffi::read(512, remaining)? {
                Some(rx) => {
                    log_bt_frame("RX", &rx);
                    if let Some(parsed) = parse_soundcore_frame(&rx) {
                        if parsed.group == 0x01 && parsed.cmd == 0x01 {
                            self.apply_state_payload(&parsed.payload);
                            // Prefer macOS HFP/CoreBluetooth battery percentage over RFCOMM's 5-bar scale.
                            self.refresh_macos_battery();
                        } else if parsed.group == 0x0b && parsed.cmd == 0x01 {
                            if let Some(pkt) = parse_dual_connections_packet(&parsed.payload) {
                                let next = pick_secondary_device(&pkt.devices, self.local_mac);
                                self.set_secondary_device_logged(next);
                            }
                        }
                        if parsed.group == expected_group && parsed.cmd == expected_cmd {
                            return Ok(Some(rx));
                        }
                        if bt_debug_enabled() {
                            eprintln!(
                                "[siren-rfcomm] ignoring stale frame {:02x} {:02x} (waiting for {expected_group:02x} {expected_cmd:02x})",
                                parsed.group, parsed.cmd
                            );
                        }
                        continue;
                    }
                    // Non-Soundcore or unparseable trailing bytes — keep waiting until deadline.
                }
                None => {
                    if bt_debug_enabled() {
                        eprintln!(
                            "[siren-rfcomm] RX timeout waiting for {expected_group:02x} {expected_cmd:02x} after {read_timeout_ms}ms"
                        );
                    }
                    return Ok(None);
                }
            }
        }
    }
}

#[cfg(target_os = "macos")]
impl Drop for MacOsSoundcoreTransport {
    fn drop(&mut self) {
        macos_ffi::close();
    }
}

#[cfg(target_os = "macos")]
impl HeadsetTransport for MacOsSoundcoreTransport {
    fn list_paired_audio_devices(&self) -> Result<Vec<PairedAudioDevice>, String> {
        let json = macos_ffi::list_paired_json()?;
        let raw: Vec<RawPairedDevice> = serde_json::from_str(&json)
            .map_err(|err| format!("Failed to parse IOBluetooth paired devices: {err}"))?;

        Ok(raw
            .into_iter()
            .map(|d| {
                let vendor = detect_vendor(&d.name, &d.address, &[]);
                PairedAudioDevice {
                    model: infer_soundcore_model(&d.name),
                    address: d.address,
                    name: d.name,
                    rssi: d.rssi,
                    is_paired: d.is_paired,
                    is_connected: d.is_connected,
                    is_soundcore: d.is_soundcore,
                    vendor,
                }
            })
            .collect())
    }

    fn connect_headset(&mut self, address: &str) -> Result<HeadsetTelemetry, String> {
        let trimmed = address.trim();
        if trimmed.is_empty() {
            return Err("Bluetooth MAC address is required".to_string());
        }

        let requested_norm = normalize_mac_address(trimmed);

        // Idempotent connect: if already holding an open RFCOMM channel to this
        // exact device, reuse it and refresh telemetry instead of colliding.
        if self.telemetry.link_state == "connected" && self.opened_channel.is_some() {
            if let Some(active) = self.active_address.as_deref() {
                if normalize_mac_address(active) == requested_norm {
                    if bt_debug_enabled() {
                        eprintln!(
                            "[siren-rfcomm] already connected to {active} — refreshing telemetry"
                        );
                    }
                    let query = build_soundcore_frame(0x01, 0x01, &[]);
                    let _ = self.send_and_trace(&query, 0x01, 0x01, 1800);
                    self.query_dual_connections_devices();
                    return Ok(self.telemetry.clone());
                }
            }
        }

        // Cleanly release any previous/stale RFCOMM handle before reopening.
        if self.opened_channel.is_some() || self.active_address.is_some() {
            macos_ffi::close();
            self.active_address = None;
            self.opened_channel = None;
            std::thread::sleep(std::time::Duration::from_millis(200));
        }

        // Perform full SDP query prioritizing Soundcore vendor UUID128 (e.g. ch.10 on Q20i).
        let channel = macos_ffi::open_rfcomm(trimmed, 0, 6000)?;
        self.active_address = Some(trimmed.to_string());
        self.opened_channel = Some(channel);
        self.telemetry.link_state = "connected".to_string();
        self.telemetry.codec = format!("AAC · RFCOMM ch.{channel}");

        if let Ok(devices) = self.list_paired_audio_devices() {
            if let Some(found) = devices
                .into_iter()
                .find(|d| normalize_mac_address(&d.address) == requested_norm)
            {
                self.telemetry.device_name = found.name;
                self.telemetry.device_model = found.model;
            }
        }

        if let Some(host) = read_local_computer_name() {
            self.telemetry.primary_host_name = Some(host);
        }
        // Send initial Soundcore state query (group 0x01, cmd 0x01) and trace response.
        let query = build_soundcore_frame(0x01, 0x01, &[]);
        let _ = self.send_and_trace(&query, 0x01, 0x01, 1800);
        // Query OpenSCQ30 Dual Connections device list (group 0x0b, cmd 0x01).
        self.query_dual_connections_devices();
        self.refresh_macos_battery();

        Ok(self.telemetry.clone())
    }

    fn disconnect_headset(&mut self) -> Result<(), String> {
        macos_ffi::close();
        self.active_address = None;
        self.opened_channel = None;
        self.telemetry.link_state = "disconnected".to_string();
        self.telemetry.codec = "RFCOMM / SPP (idle)".to_string();
        self.telemetry.secondary_device = SecondaryDeviceStatus::default();
        Ok(())
    }

    fn get_headset_telemetry(&self) -> Result<HeadsetTelemetry, String> {
        let mut snapshot = self.telemetry.clone();
        if snapshot.link_state == "connected" {
            if let Some((pct, charging)) = read_macos_accessory_battery(&snapshot.device_name) {
                snapshot.battery = pct;
                snapshot.battery_reported = true;
                snapshot.charging = charging;
            }
        } else {
            snapshot.battery = 0;
            snapshot.battery_reported = false;
            snapshot.charging = false;
        }
        Ok(snapshot)
    }

    fn set_anc_mode(&mut self, mode: &str) -> Result<(), String> {
        if self.telemetry.link_state != "connected" || self.opened_channel.is_none() {
            return Err("No active RFCOMM connection — pair and connect a Soundcore headset first".to_string());
        }
        let normalized = normalize_anc_mode(mode)?;
        let mode_byte = anc_mode_to_byte(normalized)?;
        let packet = build_soundcore_frame(0x06, 0x81, &[mode_byte, 0x00]);
        self.send_and_trace(&packet, 0x06, 0x81, 1200)?;
        self.telemetry.anc_mode = normalized.to_string();
        Ok(())
    }

    fn set_eq_bands(&mut self, bands: [i8; EQ_BAND_COUNT]) -> Result<(), String> {
        if self.telemetry.link_state != "connected" || self.opened_channel.is_none() {
            return Err("No active RFCOMM connection — pair and connect a Soundcore headset first".to_string());
        }
        validate_eq_bands(bands)?;

        // SoundcoreManager offset-120 gain encoding (0 dB -> 120, ±12 dB -> 0..=240).
        let mut payload = Vec::with_capacity(2 + EQ_BAND_COUNT);
        payload.extend_from_slice(&[0xfe, 0xfe]);
        for gain in bands {
            let encoded = (i16::from(gain) * 10 + 120).clamp(0, 240) as u8;
            payload.push(encoded);
        }
        let packet = build_soundcore_frame(0x02, 0x81, &payload);
        self.send_and_trace(&packet, 0x02, 0x81, 1200)?;
        self.telemetry.eq_bands = bands;
        Ok(())
    }

    fn set_dual_connections(&mut self, enabled: bool) -> Result<(), String> {
        if self.telemetry.link_state != "connected" || self.opened_channel.is_none() {
            return Err(
                "No active RFCOMM connection — pair and connect a Soundcore headset first"
                    .to_string(),
            );
        }
        // Reset cached secondary state immediately before toggling so UI never shows
        // stale "Connected" status without a fresh live RFCOMM confirmation.
        self.set_secondary_device_logged(SecondaryDeviceStatus::default());

        // OpenSCQ30 dual connections toggle command (group 0x0b, cmd 0x84).
        let packet = build_soundcore_frame(0x0b, 0x84, &[u8::from(enabled)]);
        self.send_and_trace(&packet, 0x0b, 0x84, 1200)?;
        self.telemetry.dual_connections = enabled;

        if enabled {
            std::thread::sleep(std::time::Duration::from_millis(250));
            self.query_dual_connections_devices();
        }
        Ok(())
    }

    fn refresh_multipoint(&mut self) -> Result<SecondaryDeviceStatus, String> {
        if self.telemetry.link_state != "connected" || self.opened_channel.is_none() {
            self.set_secondary_device_logged(SecondaryDeviceStatus::default());
            return Ok(SecondaryDeviceStatus::default());
        }
        self.query_dual_connections_devices();
        Ok(self.telemetry.secondary_device.clone())
    }
}

#[cfg(target_os = "windows")]
mod windows_rfcomm;

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
pub struct FallbackHeadsetTransport {
    telemetry: HeadsetTelemetry,
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
impl FallbackHeadsetTransport {
    /// Non-macOS / non-Windows offline stub kept for cross-platform compilation.
    pub fn new() -> Self {
        Self {
            telemetry: HeadsetTelemetry {
                battery: 0,
                battery_reported: false,
                battery_left: None,
                battery_right: None,
                battery_case: None,
                charging: false,
                anc_mode: "normal".to_string(),
                eq_bands: [0; EQ_BAND_COUNT],
                codec: "Unsupported platform".to_string(),
                link_state: "disconnected".to_string(),
                device_name: String::new(),
                device_model: "—".to_string(),
                firmware: "—".to_string(),
                dual_connections: false,
                secondary_device: SecondaryDeviceStatus::default(),
                primary_host_name: None,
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
        }
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
impl HeadsetTransport for FallbackHeadsetTransport {
    fn list_paired_audio_devices(&self) -> Result<Vec<PairedAudioDevice>, String> {
        Ok(default_paired_catalog())
    }

    fn connect_headset(&mut self, _address: &str) -> Result<HeadsetTelemetry, String> {
        Err("Bluetooth Classic RFCOMM is currently supported on macOS and Windows".to_string())
    }

    fn disconnect_headset(&mut self) -> Result<(), String> {
        self.telemetry.link_state = "disconnected".to_string();
        Ok(())
    }

    fn get_headset_telemetry(&self) -> Result<HeadsetTelemetry, String> {
        Ok(self.telemetry.clone())
    }

    fn set_anc_mode(&mut self, _mode: &str) -> Result<(), String> {
        Err("Bluetooth Classic RFCOMM is currently supported on macOS and Windows".to_string())
    }

    fn set_eq_bands(&mut self, _bands: [i8; EQ_BAND_COUNT]) -> Result<(), String> {
        Err("Bluetooth Classic RFCOMM is currently supported on macOS and Windows".to_string())
    }

    fn set_dual_connections(&mut self, enabled: bool) -> Result<(), String> {
        self.telemetry.dual_connections = enabled;
        self.telemetry.secondary_device = SecondaryDeviceStatus::default();
        Ok(())
    }

    fn refresh_multipoint(&mut self) -> Result<SecondaryDeviceStatus, String> {
        Ok(self.telemetry.secondary_device.clone())
    }
}

#[cfg(target_os = "macos")]
fn create_default_transport() -> Box<dyn HeadsetTransport> {
    Box::new(MacOsSoundcoreTransport::new())
}

#[cfg(target_os = "windows")]
fn create_default_transport() -> Box<dyn HeadsetTransport> {
    Box::new(windows_rfcomm::WindowsSoundcoreTransport::new())
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn create_default_transport() -> Box<dyn HeadsetTransport> {
    Box::new(FallbackHeadsetTransport::new())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_valid_soundcore_frame_with_checksum() {
        let frame = build_soundcore_frame(0x06, 0x81, &[0x00, 0x00]);
        assert_eq!(frame.len(), 12);
        assert_eq!(&frame[..5], &[0x08, 0xee, 0x00, 0x00, 0x00]);
        assert_eq!(frame[5], 0x06);
        assert_eq!(frame[6], 0x81);
        let expected_sum = frame[..11].iter().fold(0u8, |acc, &b| acc.wrapping_add(b));
        assert_eq!(frame[11], expected_sum);
    }

    #[test]
    fn parses_inbound_frame_and_rejects_bad_checksum() {
        let mut raw = vec![0x09, 0xff, 0x00, 0x00, 0x00, 0x01, 0x01, 0x0c, 0x00, 0x4c, 0x00];
        let sum = raw.iter().fold(0u8, |acc, &b| acc.wrapping_add(b));
        raw.push(sum);

        let parsed = parse_soundcore_frame(&raw).expect("valid frame should parse");
        assert_eq!(parsed.group, 0x01);
        assert_eq!(parsed.cmd, 0x01);
        assert_eq!(parsed.payload, vec![0x4c, 0x00]);

        raw[11] ^= 0xff;
        assert!(parse_soundcore_frame(&raw).is_none());
    }

    #[test]
    fn encodes_soundcore_signature_eq_frame_with_valid_checksum() {
        let bands: [i8; EQ_BAND_COUNT] = [4, 2, 0, -1, 0, 1, 3, 4];
        let mut payload = Vec::with_capacity(2 + EQ_BAND_COUNT);
        payload.extend_from_slice(&[0xfe, 0xfe]);
        for gain in bands {
            payload.push((i16::from(gain) * 10 + 120).clamp(0, 240) as u8);
        }
        let frame = build_soundcore_frame(0x02, 0x81, &payload);
        assert_eq!(
            frame,
            vec![
                0x08, 0xee, 0x00, 0x00, 0x00, 0x02, 0x81, 0x14, 0x00, 0xfe, 0xfe, 0xa0, 0x8c,
                0x78, 0x6e, 0x78, 0x82, 0x96, 0xa0, 0xcb
            ]
        );
    }

    #[test]
    fn parses_openscq30_dual_connections_device_packet() {
        let initial = [
            0x01, 0x01, // total=1, index=1
            0x28, 0x01, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0x01, // Mac (connected)
            b'M', b'a', b'c', b'B', b'o', b'o', b'k', b' ', b'A', b'i', b'r', 0, 0, 0, 0, 0, 0,
            0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
            0x28, 0x01, 0x98, 0xb3, 0x79, 0xc3, 0x38, 0x4b, // iPhone (connected)
            b'i', b'P', b'h', b'o', b'n', b'e', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
            0, 0, 0, 0, 0, 0, 0, 0, 0,
        ];
        let parsed = parse_dual_connections_packet(&initial).expect("valid 0b 01 payload");
        assert_eq!(parsed.total_packets, 1);
        assert_eq!(parsed.current_packet_index, 1);
        assert_eq!(parsed.devices.len(), 2);
        assert_eq!(parsed.devices[0].name, "MacBook Air");
        assert_eq!(parsed.devices[1].name, "iPhone");

        let secondary =
            pick_secondary_device(&parsed.devices, Some([0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0x01]));
        assert_eq!(
            secondary,
            SecondaryDeviceStatus {
                connected: true,
                name: Some("iPhone".to_string()),
                known: true,
            }
        );

        // Also match Q20i's reversed little-endian MAC byte order when filtering local host.
        let secondary_rev =
            pick_secondary_device(&parsed.devices, Some([0x01, 0xee, 0xdd, 0xcc, 0xbb, 0xaa]));
        assert_eq!(
            secondary_rev,
            SecondaryDeviceStatus {
                connected: true,
                name: Some("iPhone".to_string()),
                known: true,
            }
        );
    }

    #[test]
    fn parses_pmset_accps_battery_output() {
        let sample = "\
Now drawing from 'Battery Power'
 -InternalBattery-0 (id=37814371)\t53%; discharging; 2:39 remaining present: true
 -soundcore Q20i (id=41227144)\t70%; discharging present: true
";
        assert_eq!(parse_pmset_accps_battery(sample, "soundcore Q20i"), Some((70, false)));
        assert_eq!(parse_pmset_accps_battery(sample, "AirPods"), None);

        let charging = " -soundcore Q20i (id=41227144)\t85%; charging present: true\n";
        assert_eq!(parse_pmset_accps_battery(charging, "soundcore q20i"), Some((85, true)));
    }

    #[test]
    fn decodes_captured_soundcore_q20i_state_frame() {
        // Exact 71-byte packet captured from live soundcore Q20i (b0-38-e2-6d-b5-c3) on RFCOMM ch.10
        let hex = "09 ff 00 00 01 01 01 47 00 04 00 30 30 2e 32 36 33 30 30 34 63 33 62 35 36 64 65 32 33 38 62 30 00 00 78 78 78 78 78 78 78 78 00 00 02 ff ff 01 01 ff 01 31 ff ff ff ff ff ff ff ff ff ff ff ff ff ff ff ff ff ff 4f";
        let raw: Vec<u8> = hex
            .split_whitespace()
            .map(|h| u8::from_str_radix(h, 16).unwrap())
            .collect();

        let parsed = parse_soundcore_frame(&raw).expect("captured Q20i packet should pass checksum");
        assert_eq!(parsed.group, 0x01);
        assert_eq!(parsed.cmd, 0x01);
        assert_eq!(parsed.payload.len(), 61);

        #[cfg(target_os = "macos")]
        {
            let mut transport = MacOsSoundcoreTransport::new();
            transport.apply_state_payload(&parsed.payload);
            assert_eq!(transport.telemetry.battery, 80);
            assert!(!transport.telemetry.charging);
            assert_eq!(transport.telemetry.firmware, "00.26");
            assert_eq!(transport.telemetry.device_model, "A3004");
            assert_eq!(transport.telemetry.eq_bands, [0; 8]);
            assert_eq!(transport.telemetry.anc_mode, "normal");
        }
    }

    #[test]
    fn estimates_battery_time_for_a3004_and_anc_modes() {
        // A3004 (Q20i): 60h Normal, 40h ANC, 45h Transparency
        assert_eq!(estimate_listening_minutes("A3004", 70, "normal", false), 42 * 60);
        assert_eq!(estimate_listening_minutes("A3004", 70, "noiseCanceling", false), 28 * 60);
        assert_eq!(estimate_listening_minutes("A3004", 70, "transparency", false), 1890);

        assert_eq!(estimate_listening_minutes("A3004", 80, "normal", false), 48 * 60);
        assert_eq!(estimate_listening_minutes("A3004", 80, "noiseCanceling", false), 32 * 60);
        assert_eq!(estimate_listening_minutes("A3004", 80, "transparency", false), 36 * 60);

        assert_eq!(estimate_listening_minutes("A3004", 100, "normal", false), 60 * 60);
        assert_eq!(estimate_listening_minutes("A3004", 100, "noiseCanceling", false), 40 * 60);
        assert_eq!(estimate_listening_minutes("A3004", 100, "transparency", false), 45 * 60);

        // Dual Connections applies ~0.92x multiplier
        assert_eq!(
            estimate_listening_minutes("A3004", 70, "normal", true),
            ((0.70_f64 * 60.0 * 0.92 * 60.0).round() as u32)
        );
        // Space Q45 (A3040): 65h Normal / 50h ANC
        assert_eq!(estimate_listening_minutes("A3040", 100, "normal", false), 65 * 60);
        assert_eq!(estimate_listening_minutes("A3040", 100, "noiseCanceling", false), 50 * 60);
    }

    #[test]
    fn maps_anc_mode_bytes_symmetrically_for_q20i() {
        assert_eq!(anc_mode_to_byte("noiseCanceling").unwrap(), 0x00);
        assert_eq!(anc_mode_to_byte("transparency").unwrap(), 0x01);
        assert_eq!(anc_mode_to_byte("normal").unwrap(), 0x02);

        assert_eq!(anc_byte_to_mode(0x00), Some("noiseCanceling"));
        assert_eq!(anc_byte_to_mode(0x01), Some("transparency"));
        assert_eq!(anc_byte_to_mode(0x02), Some("normal"));
        assert_eq!(anc_byte_to_mode(0x09), None);
    }

    #[test]
    fn formats_hex_and_validates_params() {
        assert_eq!(normalize_mac_address("B0:38:E2:6D:B5:C3"), "b038e26db5c3");
        assert_eq!(
            normalize_mac_address("B0:38:E2:6D:B5:C3"),
            normalize_mac_address("b0-38-e2-6d-b5-c3")
        );
        assert_eq!(format_hex(&[0x08, 0xee, 0x0a]), "08 ee 0a");
        assert_eq!(infer_soundcore_model("soundcore Q20i"), "A3004");
        assert_eq!(normalize_anc_mode("anc").unwrap(), "noiseCanceling");
        assert_eq!(normalize_anc_mode("normal").unwrap(), "normal");
        assert!(normalize_anc_mode("invalid").is_err());

        assert!(validate_eq_bands([0; 8]).is_ok());
        assert!(validate_eq_bands([-12, 0, 12, 0, 0, 0, 0, 0]).is_ok());
        assert!(validate_eq_bands([13, 0, 0, 0, 0, 0, 0, 0]).is_err());
        assert!(!default_paired_catalog().is_empty());
    }

    #[test]
    fn os_device_is_connected_handles_absent_and_disconnected_devices() {
        let list = vec![
            PairedAudioDevice {
                address: "b0-38-e2-6d-b5-c3".to_string(),
                name: "soundcore Q20i".to_string(),
                model: "A3004".to_string(),
                rssi: -99,
                is_paired: true,
                is_connected: false,
                is_soundcore: true,
                vendor: VendorKind::Soundcore,
            },
            PairedAudioDevice {
                address: "98-47-44-e9-22-a2".to_string(),
                name: "realme Buds T310".to_string(),
                model: "T310".to_string(),
                rssi: -41,
                is_paired: true,
                is_connected: true,
                is_soundcore: false,
                vendor: VendorKind::Realme,
            },
        ];
        assert!(!os_device_is_connected(&list, "B0:38:E2:6D:B5:C3"));
        assert!(os_device_is_connected(&list, "98:47:44:E9:22:A2"));
        // When macOS drops a disconnected device from pairedDevices entirely,
        // it must report offline rather than staying stuck on Connected.
        let without_t310 = &list[..1];
        assert!(!os_device_is_connected(without_t310, "98:47:44:E9:22:A2"));
    }
}

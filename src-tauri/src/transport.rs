use serde::{Deserialize, Serialize};
use std::sync::Mutex;

use crate::adapters::{EQ_BAND_COUNT, EQ_MAX_DB, EQ_MIN_DB};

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
}

/// Offline-first headset telemetry snapshot matching the Phase 2 IPC contract.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HeadsetTelemetry {
    pub battery: u8,
    pub charging: bool,
    pub anc_mode: String,
    pub eq_bands: [i8; EQ_BAND_COUNT],
    pub codec: String,
    pub link_state: String,
    pub device_name: String,
    pub device_model: String,
    pub firmware: String,
}

/// Trait abstracting platform-specific Bluetooth Classic RFCOMM transports.
///
/// Implementations stay behind `SoundcoreState(Mutex<Box<dyn HeadsetTransport>>)`
/// so real IOBluetooth packet I/O can drop in without changing IPC or UI layers.
pub trait HeadsetTransport: Send {
    fn list_paired_audio_devices(&self) -> Result<Vec<PairedAudioDevice>, String>;
    fn connect_headset(&mut self, address: &str) -> Result<HeadsetTelemetry, String>;
    fn disconnect_headset(&mut self) -> Result<(), String>;
    fn get_headset_telemetry(&self) -> Result<HeadsetTelemetry, String>;
    fn set_anc_mode(&mut self, mode: &str) -> Result<(), String>;
    fn set_eq_bands(&mut self, bands: [i8; EQ_BAND_COUNT]) -> Result<(), String>;
}

/// Managed Tauri state wrapping the active `HeadsetTransport`.
pub struct SoundcoreState {
    pub transport: Mutex<Box<dyn HeadsetTransport>>,
}

impl SoundcoreState {
    pub fn new() -> Self {
        Self {
            transport: Mutex::new(create_default_transport()),
        }
    }
}

impl Default for SoundcoreState {
    fn default() -> Self {
        Self::new()
    }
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
#[allow(dead_code)]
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
        },
        PairedAudioDevice {
            address: "E8:EE:CC:30:40:02".to_string(),
            name: "Soundcore Space Q45".to_string(),
            model: "A3040".to_string(),
            rssi: -48,
            is_paired: true,
            is_connected: true,
            is_soundcore: true,
        },
        PairedAudioDevice {
            address: "E8:EE:CC:39:47:03".to_string(),
            name: "Soundcore Liberty 4 NC".to_string(),
            model: "A3947".to_string(),
            rssi: -52,
            is_paired: true,
            is_connected: false,
            is_soundcore: true,
        },
        PairedAudioDevice {
            address: "E8:EE:CC:30:28:04".to_string(),
            name: "Soundcore Life Q30".to_string(),
            model: "A3028".to_string(),
            rssi: -61,
            is_paired: true,
            is_connected: false,
            is_soundcore: true,
        },
    ]
}

fn model_defaults(address: &str) -> (String, String, String, u8) {
    match address {
        "E8:EE:CC:30:04:01" | "q20i" => (
            "Soundcore Q20i".to_string(),
            "A3004".to_string(),
            "01.58".to_string(),
            76,
        ),
        "E8:EE:CC:39:47:03" | "liberty-4-nc" => (
            "Soundcore Liberty 4 NC".to_string(),
            "A3947".to_string(),
            "03.85".to_string(),
            90,
        ),
        "E8:EE:CC:30:28:04" | "life-q30" => (
            "Soundcore Life Q30".to_string(),
            "A3028".to_string(),
            "02.40".to_string(),
            68,
        ),
        _ => (
            "Soundcore Space Q45".to_string(),
            "A3040".to_string(),
            "04.06".to_string(),
            85,
        ),
    }
}

#[cfg(target_os = "macos")]
pub struct MacOsSoundcoreTransport {
    devices: Vec<PairedAudioDevice>,
    active_address: Option<String>,
    telemetry: HeadsetTelemetry,
}

#[cfg(target_os = "macos")]
impl MacOsSoundcoreTransport {
    /// Offline-first macOS RFCOMM adapter stub.
    ///
    /// TODO(Phase 2b — IOBluetooth RFCOMM I/O):
    /// - Query paired devices via `IOBluetoothDevice.pairedDevices()` using
    ///   `objc2` + `objc2-io-bluetooth` (or a small Swift static helper library).
    /// - Open an RFCOMM channel on SPP UUID `00001101-0000-1000-8000-00805f9b34fb`
    ///   (Soundcore Q20i / A3004 exposes a serial profile on channel 12–14 depending
    ///   on firmware; verify via SDP record query rather than hard-coding).
    /// - Follow `gmallios/SoundcoreManager` packet framing:
    ///   - Request state:   `build_soundcore_frame(0x01, 0x01, &[])`
    ///   - Set ANC mode:    `build_soundcore_frame(0x06, 0x81, &[mode_byte, custom_level])`
    ///     (`0x00` = ANC, `0x01` = Normal, `0x02` = Transparency; verify Q20i byte map)
    ///   - Set 8-band EQ:   `build_soundcore_frame(0x02, 0x81, &[preset_lo, preset_hi, ...gains])`
    ///     (each gain encoded as `(db_tenths + 120) as u8`, i.e. 0 dB = `120`)
    /// - Add `NSBluetoothAlwaysUsageDescription` to `Info.plist` for macOS TCC prompts.
    /// - Remember macOS requires Audio/RFCOMM entitlements when distributing signed `.dmg`s.
    pub fn new() -> Self {
        Self {
            devices: default_paired_catalog(),
            active_address: Some("E8:EE:CC:30:40:02".to_string()),
            telemetry: HeadsetTelemetry {
                battery: 85,
                charging: false,
                anc_mode: "normal".to_string(),
                eq_bands: [0; EQ_BAND_COUNT],
                codec: "LDAC · 96kHz (simulated)".to_string(),
                link_state: "connected".to_string(),
                device_name: "Soundcore Space Q45".to_string(),
                device_model: "A3040".to_string(),
                firmware: "04.06".to_string(),
            },
        }
    }

    fn resolve_address(&self, requested: &str) -> String {
        match requested {
            "q20i" => "E8:EE:CC:30:04:01".to_string(),
            "space-q45" => "E8:EE:CC:30:40:02".to_string(),
            "liberty-4-nc" => "E8:EE:CC:39:47:03".to_string(),
            "life-q30" => "E8:EE:CC:30:28:04".to_string(),
            other => other.to_string(),
        }
    }
}

#[cfg(target_os = "macos")]
impl HeadsetTransport for MacOsSoundcoreTransport {
    fn list_paired_audio_devices(&self) -> Result<Vec<PairedAudioDevice>, String> {
        // TODO: replace catalog with live `IOBluetoothDevice::pairedDevices()` scan.
        Ok(self.devices.clone())
    }

    fn connect_headset(&mut self, address: &str) -> Result<HeadsetTelemetry, String> {
        let resolved = self.resolve_address(address);
        let (name, model, firmware, battery) = model_defaults(&resolved);

        // TODO: open IOBluetoothRFCOMMChannel synchronously on a dedicated worker thread
        // and send initial state query `build_soundcore_frame(0x01, 0x01, &[])`.
        let _state_query = build_soundcore_frame(0x01, 0x01, &[]);

        for dev in &mut self.devices {
            dev.is_connected = dev.address == resolved;
        }
        self.active_address = Some(resolved);
        self.telemetry.device_name = name;
        self.telemetry.device_model = model;
        self.telemetry.firmware = firmware;
        self.telemetry.battery = battery;
        self.telemetry.link_state = "connected".to_string();

        Ok(self.telemetry.clone())
    }

    fn disconnect_headset(&mut self) -> Result<(), String> {
        // TODO: close active IOBluetoothRFCOMMChannel handle and release delegate.
        for dev in &mut self.devices {
            dev.is_connected = false;
        }
        self.active_address = None;
        self.telemetry.link_state = "disconnected".to_string();
        Ok(())
    }

    fn get_headset_telemetry(&self) -> Result<HeadsetTelemetry, String> {
        Ok(self.telemetry.clone())
    }

    fn set_anc_mode(&mut self, mode: &str) -> Result<(), String> {
        if self.telemetry.link_state != "connected" {
            return Err("Headset is disconnected".to_string());
        }
        let normalized = normalize_anc_mode(mode)?;

        // TODO: transmit `build_soundcore_frame(0x06, 0x81, &[mode_byte, 0x00])` over RFCOMM.
        let mode_byte = match normalized {
            "noiseCanceling" => 0x00,
            "normal" => 0x01,
            _ => 0x02,
        };
        let _packet = build_soundcore_frame(0x06, 0x81, &[mode_byte, 0x00]);

        self.telemetry.anc_mode = normalized.to_string();
        Ok(())
    }

    fn set_eq_bands(&mut self, bands: [i8; EQ_BAND_COUNT]) -> Result<(), String> {
        if self.telemetry.link_state != "connected" {
            return Err("Headset is disconnected".to_string());
        }
        validate_eq_bands(bands)?;

        // Encode gains using SoundcoreManager's offset-120 convention (0 dB -> 120).
        let mut payload = Vec::with_capacity(2 + EQ_BAND_COUNT);
        payload.extend_from_slice(&[0xfe, 0xfe]); // Custom EQ preset marker
        for gain in bands {
            let encoded = (i16::from(gain) * 10 + 120).clamp(0, 240) as u8;
            payload.push(encoded);
        }
        // TODO: transmit `_packet` over active IOBluetoothRFCOMMChannel.
        let _packet = build_soundcore_frame(0x02, 0x81, &payload);

        self.telemetry.eq_bands = bands;
        Ok(())
    }
}

#[cfg(not(target_os = "macos"))]
pub struct FallbackHeadsetTransport {
    telemetry: HeadsetTelemetry,
}

#[cfg(not(target_os = "macos"))]
impl FallbackHeadsetTransport {
    /// Non-macOS offline stub kept for cross-platform compilation and UI work.
    pub fn new() -> Self {
        Self {
            telemetry: HeadsetTelemetry {
                battery: 85,
                charging: false,
                anc_mode: "normal".to_string(),
                eq_bands: [0; EQ_BAND_COUNT],
                codec: "Simulated".to_string(),
                link_state: "disconnected".to_string(),
                device_name: "Soundcore Space Q45".to_string(),
                device_model: "A3040".to_string(),
                firmware: "04.06".to_string(),
            },
        }
    }
}

#[cfg(not(target_os = "macos"))]
impl HeadsetTransport for FallbackHeadsetTransport {
    fn list_paired_audio_devices(&self) -> Result<Vec<PairedAudioDevice>, String> {
        Ok(default_paired_catalog())
    }

    fn connect_headset(&mut self, address: &str) -> Result<HeadsetTelemetry, String> {
        let (name, model, firmware, battery) = model_defaults(address);
        self.telemetry.device_name = name;
        self.telemetry.device_model = model;
        self.telemetry.firmware = firmware;
        self.telemetry.battery = battery;
        self.telemetry.link_state = "connected".to_string();
        Ok(self.telemetry.clone())
    }

    fn disconnect_headset(&mut self) -> Result<(), String> {
        self.telemetry.link_state = "disconnected".to_string();
        Ok(())
    }

    fn get_headset_telemetry(&self) -> Result<HeadsetTelemetry, String> {
        Ok(self.telemetry.clone())
    }

    fn set_anc_mode(&mut self, mode: &str) -> Result<(), String> {
        let normalized = normalize_anc_mode(mode)?;
        self.telemetry.anc_mode = normalized.to_string();
        Ok(())
    }

    fn set_eq_bands(&mut self, bands: [i8; EQ_BAND_COUNT]) -> Result<(), String> {
        validate_eq_bands(bands)?;
        self.telemetry.eq_bands = bands;
        Ok(())
    }
}

#[cfg(target_os = "macos")]
fn create_default_transport() -> Box<dyn HeadsetTransport> {
    Box::new(MacOsSoundcoreTransport::new())
}

#[cfg(not(target_os = "macos"))]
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
    fn normalizes_anc_and_validates_eq() {
        assert_eq!(normalize_anc_mode("anc").unwrap(), "noiseCanceling");
        assert_eq!(normalize_anc_mode("normal").unwrap(), "normal");
        assert!(normalize_anc_mode("invalid").is_err());

        assert!(validate_eq_bands([0; 8]).is_ok());
        assert!(validate_eq_bands([-12, 0, 12, 0, 0, 0, 0, 0]).is_ok());
        assert!(validate_eq_bands([13, 0, 0, 0, 0, 0, 0, 0]).is_err());
    }
}

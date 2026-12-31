//! Read-only vendor driver stub for realme audio hardware (`realme Buds T310`).
//!
//! Intentionally refuses mutating EQ, ANC, and Dual Connections writes until
//! real `realme Buds T310` SDP/RFCOMM or BLE GATT characteristics are captured
//! via the read-only `probe_bluetooth_device` command and verified on hardware.

use crate::adapters::EQ_BAND_COUNT;

use super::{HeadsetTelemetry, HeadsetTransport, PairedAudioDevice, SecondaryDeviceStatus};

/// Canonical UI hardware image for `realme Buds T310`.
pub const DEFAULT_IMAGE_PATH: &str = "/devices/realme-t310.png";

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
}

#[allow(dead_code)]
impl RealmeDriver {
    pub fn new() -> Self {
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
        }
    }

    /// Populate OS-reported identity before calling `connect_headset` so
    /// `pmset -g accps` battery lookup targets the exact connected device name.
    pub fn configure(&mut self, name: &str, address: &str, model: &str) {
        let trimmed_addr = address.trim();
        if !trimmed_addr.is_empty() {
            self.address = Some(trimmed_addr.to_string());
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
        Ok(self.telemetry.clone())
    }

    fn disconnect_headset(&mut self) -> Result<(), String> {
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
}

//! Read-only vendor driver stub for realme audio hardware (`realme Buds T310`).
//!
//! Intentionally refuses mutating EQ, ANC, and Dual Connections writes until
//! real `realme Buds T310` SDP/RFCOMM or BLE GATT characteristics are captured
//! via the read-only `probe_bluetooth_device` command and verified on hardware.

use crate::adapters::EQ_BAND_COUNT;

use super::{HeadsetTelemetry, HeadsetTransport, PairedAudioDevice, SecondaryDeviceStatus};

/// Canonical UI hardware image for `realme Buds T310`.
pub const DEFAULT_IMAGE_PATH: &str = "/devices/realme-t310.png";

#[allow(dead_code)]
pub struct RealmeDriver {
    telemetry: HeadsetTelemetry,
}

#[allow(dead_code)]
impl RealmeDriver {
    pub fn new() -> Self {
        Self {
            telemetry: HeadsetTelemetry {
                battery: 0,
                charging: false,
                anc_mode: "normal".to_string(),
                eq_bands: [0; EQ_BAND_COUNT],
                codec: "realme Audio (read-only probe)".to_string(),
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
}

impl HeadsetTransport for RealmeDriver {
    fn list_paired_audio_devices(&self) -> Result<Vec<PairedAudioDevice>, String> {
        Ok(Vec::new())
    }

    fn connect_headset(&mut self, _address: &str) -> Result<HeadsetTelemetry, String> {
        self.telemetry.link_state = "connected".to_string();
        #[cfg(target_os = "macos")]
        if let Some((pct, charging)) =
            super::read_macos_accessory_battery(&self.telemetry.device_name)
        {
            self.telemetry.battery = pct;
            self.telemetry.charging = charging;
        }
        Ok(self.telemetry.clone())
    }

    fn disconnect_headset(&mut self) -> Result<(), String> {
        self.telemetry.link_state = "disconnected".to_string();
        self.telemetry.secondary_device = SecondaryDeviceStatus::default();
        Ok(())
    }

    fn get_headset_telemetry(&self) -> Result<HeadsetTelemetry, String> {
        #[cfg_attr(not(target_os = "macos"), allow(unused_mut))]
        let mut snapshot = self.telemetry.clone();
        #[cfg(target_os = "macos")]
        if let Some((pct, charging)) = super::read_macos_accessory_battery(&snapshot.device_name) {
            snapshot.battery = pct;
            snapshot.charging = charging;
        }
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

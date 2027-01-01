//! Honest read-only fallback driver for Bluetooth headsets without a registered
//! vendor RFCOMM/GATT protocol. Surfaces OS battery data where available and
//! refuses mutating EQ/ANC/multipoint writes rather than faking hardware state.

use crate::adapters::EQ_BAND_COUNT;

use super::{HeadsetTelemetry, HeadsetTransport, PairedAudioDevice, SecondaryDeviceStatus};

#[allow(dead_code)]
pub struct GenericBtDriver {
    address: Option<String>,
    telemetry: HeadsetTelemetry,
}

#[allow(dead_code)]
impl GenericBtDriver {
    pub fn new() -> Self {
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
                codec: "OS Bluetooth Audio (read-only)".to_string(),
                link_state: "disconnected".to_string(),
                device_name: String::new(),
                device_model: "BT".to_string(),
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
        }
    }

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
        if !trimmed_model.is_empty() {
            self.telemetry.device_model = trimmed_model.to_string();
        }
    }
}

impl HeadsetTransport for GenericBtDriver {
    fn list_paired_audio_devices(&self) -> Result<Vec<PairedAudioDevice>, String> {
        Ok(Vec::new())
    }

    fn connect_headset(&mut self, address: &str) -> Result<HeadsetTelemetry, String> {
        let trimmed = address.trim();
        if !trimmed.is_empty() {
            self.address = Some(trimmed.to_string());
        }
        self.telemetry.battery = 0;
        self.telemetry.charging = false;
        self.telemetry.link_state = "connected".to_string();
        self.telemetry.secondary_device = SecondaryDeviceStatus::default();
        self.telemetry.primary_host_name = super::read_host_name_cross_platform();
        #[cfg(target_os = "macos")]
        {
            if let Some((pct, charging)) =
                super::read_macos_accessory_battery(&self.telemetry.device_name)
            {
                self.telemetry.battery = pct;
                self.telemetry.battery_reported = true;
                self.telemetry.charging = charging;
            } else {
                self.telemetry.battery = 0;
                self.telemetry.battery_reported = false;
                self.telemetry.charging = false;
            }
        }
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
        if let Some((pct, charging)) = super::read_macos_accessory_battery(&snapshot.device_name) {
            snapshot.battery = pct;
            snapshot.battery_reported = true;
            snapshot.charging = charging;
        } else {
            snapshot.battery = 0;
            snapshot.battery_reported = false;
            snapshot.charging = false;
        }
        #[cfg(not(target_os = "macos"))]
        {
            snapshot.battery = 0;
            snapshot.battery_reported = false;
            snapshot.charging = false;
        }
        Ok(snapshot)
    }

    fn set_anc_mode(&mut self, _mode: &str) -> Result<(), String> {
        Err("ANC control is not supported for generic Bluetooth headsets".to_string())
    }

    fn set_eq_bands(&mut self, _bands: [i8; EQ_BAND_COUNT]) -> Result<(), String> {
        Err("EQ writes are not supported for generic Bluetooth headsets".to_string())
    }

    fn set_dual_connections(&mut self, _enabled: bool) -> Result<(), String> {
        Err("Dual Connections is not supported for generic Bluetooth headsets".to_string())
    }

    fn refresh_multipoint(&mut self) -> Result<SecondaryDeviceStatus, String> {
        Ok(SecondaryDeviceStatus::default())
    }

    fn active_transport_meta(&self) -> (&'static str, Option<u8>) {
        ("RFCOMM", None)
    }
}

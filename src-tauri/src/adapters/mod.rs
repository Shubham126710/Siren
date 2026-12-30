use serde::{Deserialize, Serialize};
use std::error::Error;
use std::fmt;

pub mod mock;
pub mod soundcore;

pub const EQ_BAND_COUNT: usize = 8;
pub const EQ_MIN_DB: i8 = -12;
pub const EQ_MAX_DB: i8 = 12;

/// Brand-agnostic snapshot of a headphone device returned to the frontend.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInfo {
    pub name: String,
    pub model: String,
    pub battery_left: u8,
    pub battery_right: u8,
    /// `None` for over-ear headphones that do not report a charging case battery.
    pub battery_case: Option<u8>,
    pub is_connected: bool,
    pub firmware: String,
}

/// Active ambient sound mode supported across headphone adapters.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum AncMode {
    NoiseCanceling,
    Transparency,
    Normal,
}

/// Unified error type across mock and hardware headphone adapters.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AdapterError {
    Disconnected,
    InvalidEqBands(String),
    UnknownDevice(String),
    // Reserved for stubbed and future hardware adapters (e.g. adapters::soundcore).
    #[allow(dead_code)]
    NotImplemented(&'static str),
    #[allow(dead_code)]
    Io(String),
}

impl fmt::Display for AdapterError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Disconnected => write!(f, "Headphones are disconnected"),
            Self::InvalidEqBands(msg) => write!(f, "Invalid EQ bands: {msg}"),
            Self::UnknownDevice(id) => write!(f, "Unknown device profile: {id}"),
            Self::NotImplemented(msg) => write!(f, "Not implemented: {msg}"),
            Self::Io(msg) => write!(f, "Device communication error: {msg}"),
        }
    }
}

impl Error for AdapterError {}

/// Common interface for controlling Bluetooth headphones regardless of vendor.
///
/// The UI and Tauri IPC layer depend only on this trait so swapping
/// `MockSoundcoreAdapter` for a real RFCOMM/BLE adapter requires no UI changes.
pub trait HeadphoneAdapter: Send {
    fn get_device_info(&self) -> Result<DeviceInfo, AdapterError>;
    fn get_anc_mode(&self) -> Result<AncMode, AdapterError>;
    fn set_anc_mode(&mut self, mode: AncMode) -> Result<(), AdapterError>;
    fn get_eq(&self) -> Result<Vec<i8>, AdapterError>;
    fn set_eq(&mut self, bands: Vec<i8>) -> Result<(), AdapterError>;
    fn toggle_connection(&mut self) -> Result<bool, AdapterError>;
    fn select_device(&mut self, _device_id: &str) -> Result<DeviceInfo, AdapterError> {
        Err(AdapterError::NotImplemented(
            "Device switching is not supported by this adapter",
        ))
    }
}

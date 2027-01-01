use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

use crate::adapters::EQ_BAND_COUNT;

const PROFILES_FILE: &str = "profiles.json";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OfflinePreset {
    pub id: String,
    pub label: String,
    pub description: String,
    pub bands: [i8; EQ_BAND_COUNT],
    #[serde(default)]
    pub is_custom: bool,
}

fn default_true() -> bool {
    true
}

fn default_sound_volume() -> u8 {
    55
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OfflineProfileStore {
    pub active_profile: String,
    #[serde(default)]
    pub active_preset_id: Option<String>,
    #[serde(default)]
    pub active_eq_bands: Option<[i8; EQ_BAND_COUNT]>,
    pub selected_device_address: String,
    pub presets: Vec<OfflinePreset>,
    #[serde(default = "default_true")]
    pub dual_connections: bool,
    #[serde(default)]
    pub experimental_writes: bool,
    #[serde(default = "default_true")]
    pub haptics_enabled: bool,
    #[serde(default = "default_true")]
    pub sound_enabled: bool,
    #[serde(default = "default_sound_volume")]
    pub sound_volume: u8,
}

impl Default for OfflineProfileStore {
    fn default() -> Self {
        Self {
            active_profile: "Studio Reference".to_string(),
            active_preset_id: None,
            active_eq_bands: None,
            selected_device_address: "E8:EE:CC:30:40:02".to_string(),
            presets: Vec::new(),
            dual_connections: true,
            experimental_writes: false,
            haptics_enabled: true,
            sound_enabled: true,
            sound_volume: 55,
        }
    }
}

fn profiles_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("Failed to resolve app data directory: {err}"))?;
    fs::create_dir_all(&dir)
        .map_err(|err| format!("Failed to create app data directory: {err}"))?;
    Ok(dir.join(PROFILES_FILE))
}

/// Load offline EQ profiles strictly from `app_data_dir()/profiles.json`.
pub fn load_profiles(app: &AppHandle) -> Result<OfflineProfileStore, String> {
    let path = profiles_path(app)?;
    if !path.exists() {
        return Ok(OfflineProfileStore::default());
    }
    let contents = fs::read_to_string(&path)
        .map_err(|err| format!("Failed to read profiles.json: {err}"))?;
    serde_json::from_str(&contents)
        .map_err(|err| format!("Failed to parse profiles.json: {err}"))
}

/// Atomically persist offline EQ profiles inside `app_data_dir()/profiles.json`.
pub fn save_profiles(app: &AppHandle, store: &OfflineProfileStore) -> Result<(), String> {
    let path = profiles_path(app)?;
    let tmp_path = path.with_extension("json.tmp");
    let serialized = serde_json::to_string_pretty(store)
        .map_err(|err| format!("Failed to serialize profiles: {err}"))?;
    fs::write(&tmp_path, serialized)
        .map_err(|err| format!("Failed to write temporary profiles file: {err}"))?;
    fs::rename(&tmp_path, &path)
        .map_err(|err| format!("Failed to finalize profiles.json: {err}"))?;
    Ok(())
}

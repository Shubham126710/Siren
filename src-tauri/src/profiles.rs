use serde::{Deserialize, Serialize};
use std::collections::HashMap;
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
    #[serde(default)]
    pub updated_at: Option<String>,
    #[serde(default)]
    pub deleted_at: Option<String>,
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
    #[serde(default = "default_true")]
    pub auto_sync_presets: bool,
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
            auto_sync_presets: true,
        }
    }
}

/// Pure Last-Write-Wins merge helper matching the frontend Firestore sync engine.
/// Keeps tombstones (`deleted_at.is_some()`) so offline deletions never resurrect.
#[allow(dead_code)]
pub fn merge_presets_lww(
    local: &[OfflinePreset],
    remote: &[OfflinePreset],
) -> (Vec<OfflinePreset>, Vec<OfflinePreset>) {
    let mut by_id: HashMap<String, OfflinePreset> = HashMap::new();
    let mut remote_map: HashMap<String, &OfflinePreset> = HashMap::new();

    for r in remote {
        remote_map.insert(r.id.clone(), r);
        by_id.insert(r.id.clone(), r.clone());
    }

    let mut to_push = Vec::new();
    for l in local {
        let local_ts = l.updated_at.as_deref().unwrap_or("");
        match remote_map.get(&l.id) {
            None => {
                to_push.push(l.clone());
                by_id.insert(l.id.clone(), l.clone());
            }
            Some(r) => {
                let remote_ts = r.updated_at.as_deref().unwrap_or("");
                if local_ts > remote_ts {
                    to_push.push(l.clone());
                    by_id.insert(l.id.clone(), l.clone());
                } else {
                    by_id.insert(r.id.clone(), (*r).clone());
                }
            }
        }
    }

    let mut merged: Vec<OfflinePreset> = by_id.into_values().collect();
    merged.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    (merged, to_push)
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

#[cfg(test)]
mod tests {
    use super::*;

    fn preset(id: &str, label: &str, updated: &str, deleted: Option<&str>) -> OfflinePreset {
        OfflinePreset {
            id: id.to_string(),
            label: label.to_string(),
            description: String::new(),
            bands: [0; 8],
            is_custom: true,
            updated_at: Some(updated.to_string()),
            deleted_at: deleted.map(|s| s.to_string()),
        }
    }

    #[test]
    fn lww_merge_handles_local_only_remote_only_and_tombstones() {
        let local = vec![
            preset("local-only", "Local", "2027-01-01T10:00:00Z", None),
            preset("shared-new-local", "New Local", "2027-01-01T12:00:00Z", None),
            preset(
                "deleted-local",
                "Deleted",
                "2027-01-01T13:00:00Z",
                Some("2027-01-01T13:00:00Z"),
            ),
        ];
        let remote = vec![
            preset("remote-only", "Remote", "2027-01-01T09:00:00Z", None),
            preset("shared-new-local", "Old Remote", "2027-01-01T11:00:00Z", None),
            preset("deleted-local", "Deleted", "2027-01-01T11:00:00Z", None),
        ];

        let (merged, to_push) = merge_presets_lww(&local, &remote);
        assert_eq!(merged.len(), 4);
        assert_eq!(to_push.len(), 3);
        let shared = merged.iter().find(|p| p.id == "shared-new-local").unwrap();
        assert_eq!(shared.label, "New Local");
        let del = merged.iter().find(|p| p.id == "deleted-local").unwrap();
        assert!(del.deleted_at.is_some());
    }
}

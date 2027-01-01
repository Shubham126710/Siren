use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

use crate::adapters::EQ_BAND_COUNT;

const PROFILES_FILE: &str = "profiles.json";
static PROFILES_IO_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DeviceLocationBreadcrumb {
    pub lat: f64,
    pub lon: f64,
    #[serde(default)]
    pub accuracy_m: Option<f64>,
    #[serde(default)]
    pub place_label: Option<String>,
}

impl DeviceLocationBreadcrumb {
    /// Validate geographic bounds before persisting any opt-in coordinates.
    pub fn is_valid(&self) -> bool {
        self.lat.is_finite()
            && self.lon.is_finite()
            && (-90.0..=90.0).contains(&self.lat)
            && (-180.0..=180.0).contains(&self.lon)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DeviceLastSeenRecord {
    pub device_id: String,
    pub timestamp: String,
    pub connection_state: String,
    pub transport: String,
    #[serde(default)]
    pub rfcomm_channel: Option<u8>,
    #[serde(default)]
    pub rssi_or_link_pct: Option<i16>,
    pub host_os: String,
    pub source: String,
    #[serde(default)]
    pub location: Option<DeviceLocationBreadcrumb>,
}

/// Normalize device IDs / MAC addresses for consistent `last_seen` map keying.
pub fn normalize_device_key(raw: &str) -> String {
    raw.trim()
        .to_ascii_lowercase()
        .replace([':', '-', ' '], "")
}

/// Convert UNIX epoch milliseconds to an ISO-8601 UTC string (`YYYY-MM-DDTHH:MM:SS.mmmZ`)
/// using Howard Hinnant's civil-from-days algorithm (zero external date crates).
pub fn format_iso8601_utc(epoch_ms: u64) -> String {
    let total_secs = epoch_ms / 1000;
    let millis = epoch_ms % 1000;
    let days = (total_secs / 86_400) as i64;
    let secs_of_day = total_secs % 86_400;
    let hour = secs_of_day / 3_600;
    let minute = (secs_of_day % 3_600) / 60;
    let second = secs_of_day % 60;

    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let mut y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    if m <= 2 {
        y += 1;
    }

    format!("{y:04}-{m:02}-{d:02}T{hour:02}:{minute:02}:{second:02}.{millis:03}Z")
}

pub fn now_iso8601_utc() -> String {
    let ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    format_iso8601_utc(ms)
}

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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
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
    #[serde(default = "default_true")]
    pub breadcrumbs_enabled: bool,
    #[serde(default)]
    pub location_opt_in: bool,
    #[serde(default)]
    pub last_seen: HashMap<String, DeviceLastSeenRecord>,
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
            breadcrumbs_enabled: true,
            location_opt_in: false,
            last_seen: HashMap::new(),
        }
    }
}

/// Merge `last_seen` maps keeping the newest ISO-8601 timestamp per device key so
/// UI autosaves never clobber breadcrumbs recorded directly by Rust commands.
pub fn merge_last_seen_maps(
    existing: &HashMap<String, DeviceLastSeenRecord>,
    incoming: &HashMap<String, DeviceLastSeenRecord>,
) -> HashMap<String, DeviceLastSeenRecord> {
    let mut out = existing.clone();
    for (k, v) in incoming {
        let key = normalize_device_key(k);
        match out.get(&key) {
            Some(prev) if prev.timestamp >= v.timestamp => {}
            _ => {
                out.insert(key, v.clone());
            }
        }
    }
    out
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
    let _guard = PROFILES_IO_LOCK
        .lock()
        .map_err(|_| "Profiles I/O lock poisoned".to_string())?;
    let path = profiles_path(app)?;
    if !path.exists() {
        return Ok(OfflineProfileStore::default());
    }
    let contents = fs::read_to_string(&path)
        .map_err(|err| format!("Failed to read profiles.json: {err}"))?;
    serde_json::from_str(&contents)
        .map_err(|err| format!("Failed to parse profiles.json: {err}"))
}

fn save_profiles_unlocked(path: &PathBuf, store: &OfflineProfileStore) -> Result<(), String> {
    let tmp_path = path.with_extension("json.tmp");
    let serialized = serde_json::to_string_pretty(store)
        .map_err(|err| format!("Failed to serialize profiles: {err}"))?;
    fs::write(&tmp_path, serialized)
        .map_err(|err| format!("Failed to write temporary profiles file: {err}"))?;
    fs::rename(&tmp_path, path)
        .map_err(|err| format!("Failed to finalize profiles.json: {err}"))?;
    Ok(())
}

/// Atomically persist offline EQ profiles inside `app_data_dir()/profiles.json`,
/// preserving newer `last_seen` breadcrumbs written by Rust commands.
pub fn save_profiles(app: &AppHandle, store: &OfflineProfileStore) -> Result<(), String> {
    let _guard = PROFILES_IO_LOCK
        .lock()
        .map_err(|_| "Profiles I/O lock poisoned".to_string())?;
    let path = profiles_path(app)?;
    let mut merged_store = store.clone();
    if path.exists() {
        if let Ok(contents) = fs::read_to_string(&path) {
            if let Ok(existing) = serde_json::from_str::<OfflineProfileStore>(&contents) {
                merged_store.last_seen =
                    merge_last_seen_maps(&existing.last_seen, &store.last_seen);
            }
        }
    }
    save_profiles_unlocked(&path, &merged_store)
}

/// Read the last-seen breadcrumb record for `device_id` (if any).
pub fn get_last_seen(
    app: &AppHandle,
    device_id: &str,
) -> Result<Option<DeviceLastSeenRecord>, String> {
    let store = load_profiles(app)?;
    let key = normalize_device_key(device_id);
    if key.is_empty() {
        return Ok(None);
    }
    Ok(store.last_seen.get(&key).cloned().or_else(|| {
        store
            .last_seen
            .values()
            .find(|rec| normalize_device_key(&rec.device_id) == key)
            .cloned()
    }))
}

/// Persist a single device breadcrumb honoring `breadcrumbs_enabled` and `location_opt_in`.
pub fn upsert_last_seen(
    app: &AppHandle,
    mut record: DeviceLastSeenRecord,
    allow_if_disabled: bool,
) -> Result<Option<DeviceLastSeenRecord>, String> {
    let _guard = PROFILES_IO_LOCK
        .lock()
        .map_err(|_| "Profiles I/O lock poisoned".to_string())?;
    let path = profiles_path(app)?;
    let mut store = if path.exists() {
        let contents = fs::read_to_string(&path)
            .map_err(|err| format!("Failed to read profiles.json: {err}"))?;
        serde_json::from_str(&contents)
            .map_err(|err| format!("Failed to parse profiles.json: {err}"))?
    } else {
        OfflineProfileStore::default()
    };

    if !store.breadcrumbs_enabled && !allow_if_disabled {
        return Ok(None);
    }

    // Strictly enforce location privacy opt-in and coordinate bounds.
    if !store.location_opt_in {
        record.location = None;
    } else if let Some(ref loc) = record.location {
        if !loc.is_valid() {
            return Err("Invalid location coordinates (lat must be [-90, 90], lon [-180, 180])".to_string());
        }
    }

    let key = normalize_device_key(&record.device_id);
    if key.is_empty() {
        return Err("Device ID is required to record a breadcrumb".to_string());
    }
    store.last_seen.insert(key, record.clone());
    save_profiles_unlocked(&path, &store)?;
    Ok(Some(record))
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

    #[test]
    fn breadcrumb_serialization_and_iso8601_formatting() {
        assert_eq!(format_iso8601_utc(0), "1970-01-01T00:00:00.000Z");
        assert_eq!(format_iso8601_utc(1_798_805_400_123), "2027-01-01T12:10:00.123Z");

        let rec = DeviceLastSeenRecord {
            device_id: "98:47:44:E9:22:A2".to_string(),
            timestamp: format_iso8601_utc(1_798_805_400_000),
            connection_state: "connected".to_string(),
            transport: "OPOv1".to_string(),
            rfcomm_channel: Some(6),
            rssi_or_link_pct: Some(100),
            host_os: "macos".to_string(),
            source: "manual".to_string(),
            location: Some(DeviceLocationBreadcrumb {
                lat: 28.6139,
                lon: 77.2090,
                accuracy_m: Some(12.5),
                place_label: Some("Desk".to_string()),
            }),
        };
        assert!(rec.location.as_ref().unwrap().is_valid());
        assert!(!(DeviceLocationBreadcrumb {
            lat: 91.0,
            lon: 0.0,
            accuracy_m: None,
            place_label: None,
        })
        .is_valid());

        let json = serde_json::to_string(&rec).unwrap();
        assert!(json.contains("\"rfcommChannel\":6"));
        assert!(json.contains("\"rssiOrLinkPct\":100"));
        assert!(json.contains("\"placeLabel\":\"Desk\""));
        let decoded: DeviceLastSeenRecord = serde_json::from_str(&json).unwrap();
        assert_eq!(decoded, rec);
    }

    #[test]
    fn merge_last_seen_keeps_newest_record_and_normalizes_keys() {
        let older = DeviceLastSeenRecord {
            device_id: "98:47:44:E9:22:A2".to_string(),
            timestamp: "2027-01-01T10:00:00.000Z".to_string(),
            connection_state: "disconnected".to_string(),
            transport: "OPOv1".to_string(),
            rfcomm_channel: Some(6),
            rssi_or_link_pct: None,
            host_os: "macos".to_string(),
            source: "disconnect".to_string(),
            location: None,
        };
        let newer = DeviceLastSeenRecord {
            timestamp: "2027-01-01T11:00:00.000Z".to_string(),
            connection_state: "connected".to_string(),
            source: "connect".to_string(),
            ..older.clone()
        };

        let mut existing = HashMap::new();
        existing.insert(normalize_device_key(&older.device_id), newer.clone());
        let mut incoming = HashMap::new();
        incoming.insert("98-47-44-e9-22-a2".to_string(), older);

        let merged = merge_last_seen_maps(&existing, &incoming);
        assert_eq!(merged.len(), 1);
        assert_eq!(merged["984744e922a2"].source, "connect");
    }

    #[test]
    fn profiles_defaults_are_privacy_first() {
        let store = OfflineProfileStore::default();
        assert!(store.breadcrumbs_enabled);
        assert!(!store.location_opt_in);
        assert!(store.last_seen.is_empty());

        // Legacy profiles.json missing the new fields must still parse cleanly.
        let legacy = r#"{
          "activeProfile": "Studio Reference",
          "selectedDeviceAddress": "B0:38:E2:6D:B5:C3",
          "presets": []
        }"#;
        let parsed: OfflineProfileStore = serde_json::from_str(legacy).unwrap();
        assert!(parsed.breadcrumbs_enabled);
        assert!(!parsed.location_opt_in);
        assert!(parsed.last_seen.is_empty());
    }
}

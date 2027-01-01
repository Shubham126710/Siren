//! Multi-vendor Bluetooth headset driver registry.
//!
//! Matches paired audio devices by SDP/RFCOMM UUID128 first, then Bluetooth
//! device name, then IEEE MAC OUI prefix, falling back honestly to `GenericBt`.

use serde::{Deserialize, Serialize};

use super::{normalize_mac_address, HeadsetTransport};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum VendorKind {
    Soundcore,
    Realme,
    GenericBt,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct VendorDriverDescriptor {
    pub vendor: VendorKind,
    pub display_name: &'static str,
    pub image_path: Option<&'static str>,
    pub supports_eq: bool,
    pub supports_anc: bool,
    pub supports_dual_connections: bool,
    pub supports_audio_locate: bool,
    pub supports_per_bud_ring: bool,
    pub probe_hint: &'static str,
}

pub const SOUNDCORE_UUID_PREFIX_HEX: &str = "0cf12d31fac34553bd80d6832e7b";

const SOUNDCORE_NAME_MARKERS: &[&str] = &[
    "soundcore",
    "anker",
    "q20i",
    "q30",
    "q45",
    "liberty 4",
    "space q",
    "life q",
];

const REALME_NAME_MARKERS: &[&str] = &["realme", "buds t310", "t310", "buds air"];

/// Known vendor IEEE MAC OUI prefixes (lowercase hex, no separators).
const SOUNDCORE_OUIS: &[&str] = &["e8eecc", "b038e2"];
const REALME_OUIS: &[&str] = &["984744"];

/// Match a paired Bluetooth device to a Siren vendor driver.
/// Priority: SDP/RFCOMM UUID128 -> Bluetooth device name -> MAC OUI -> GenericBt.
pub fn detect_vendor(name: &str, address: &str, sdp_uuids: &[&str]) -> VendorKind {
    for raw_uuid in sdp_uuids {
        let norm: String = raw_uuid
            .chars()
            .filter(|c| c.is_ascii_hexdigit())
            .map(|c| c.to_ascii_lowercase())
            .collect();
        if norm.starts_with(SOUNDCORE_UUID_PREFIX_HEX) {
            return VendorKind::Soundcore;
        }
    }

    let lower_name = name.trim().to_lowercase();
    if SOUNDCORE_NAME_MARKERS.iter().any(|m| lower_name.contains(m)) {
        return VendorKind::Soundcore;
    }
    if REALME_NAME_MARKERS.iter().any(|m| lower_name.contains(m)) {
        return VendorKind::Realme;
    }

    let norm_mac = normalize_mac_address(address);
    if norm_mac.len() >= 6 {
        let oui = &norm_mac[..6];
        if SOUNDCORE_OUIS.contains(&oui) {
            return VendorKind::Soundcore;
        }
        if REALME_OUIS.contains(&oui) {
            return VendorKind::Realme;
        }
    }

    VendorKind::GenericBt
}

pub fn descriptor_for(vendor: VendorKind) -> VendorDriverDescriptor {
    match vendor {
        VendorKind::Soundcore => VendorDriverDescriptor {
            vendor,
            display_name: "Soundcore (RFCOMM)",
            image_path: Some("/devices/q20i.png"),
            supports_eq: true,
            supports_anc: true,
            supports_dual_connections: true,
            supports_audio_locate: false,
            supports_per_bud_ring: false,
            probe_hint: "Uses vendor UUID128 0cf12d31-fac3-4553-bd80-d6832e7bXXXX over RFCOMM.",
        },
        VendorKind::Realme => VendorDriverDescriptor {
            vendor,
            display_name: "realme Audio (OPOv1 ch.6)",
            image_path: Some(super::realme::DEFAULT_IMAGE_PATH),
            supports_eq: false,
            supports_anc: true,
            supports_dual_connections: false,
            supports_audio_locate: false,
            supports_per_bud_ring: false,
            probe_hint: "Live verified OPOv1 ch.6: L/R battery, FW 1.1.0.45, paired hosts, ANC 0x0404/0x8404. Locate 0x0400 gated/unverified.",
        },
        VendorKind::GenericBt => VendorDriverDescriptor {
            vendor,
            display_name: "Generic Bluetooth Audio",
            image_path: None,
            supports_eq: false,
            supports_anc: false,
            supports_dual_connections: false,
            supports_audio_locate: false,
            supports_per_bud_ring: false,
            probe_hint: "No vendor control protocol registered — read-only OS telemetry only.",
        },
    }
}

pub fn all_driver_descriptors() -> Vec<VendorDriverDescriptor> {
    vec![
        descriptor_for(VendorKind::Soundcore),
        descriptor_for(VendorKind::Realme),
        descriptor_for(VendorKind::GenericBt),
    ]
}

/// Construct the matching `HeadsetTransport` driver for a given vendor kind.
#[allow(dead_code)]
pub fn create_transport_for_vendor(vendor: VendorKind) -> Box<dyn HeadsetTransport> {
    match vendor {
        VendorKind::Soundcore => super::create_default_transport(),
        VendorKind::Realme => Box::new(super::realme::RealmeDriver::new()),
        VendorKind::GenericBt => Box::new(super::generic_bt::GenericBtDriver::new()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_soundcore_by_uuid_name_and_oui() {
        assert_eq!(
            detect_vendor("Unknown Headset", "11:22:33:44:55:66", &["0cf12d31-fac3-4553-bd80-d6832e7b3004"]),
            VendorKind::Soundcore
        );
        assert_eq!(
            detect_vendor("soundcore Q20i", "11:22:33:44:55:66", &[]),
            VendorKind::Soundcore
        );
        assert_eq!(
            detect_vendor("Custom Name", "b0-38-e2-6d-b5-c3", &[]),
            VendorKind::Soundcore
        );
    }

    #[test]
    fn detects_realme_buds_t310_and_falls_back_to_generic() {
        assert_eq!(
            detect_vendor("realme Buds T310", "98-47-44-e9-22-a2", &[]),
            VendorKind::Realme
        );
        assert_eq!(
            detect_vendor("Paired Buds", "98:47:44:e9:22:a2", &[]),
            VendorKind::Realme
        );
        assert_eq!(
            detect_vendor("Sony WH-1000XM5", "aa:bb:cc:dd:ee:ff", &[]),
            VendorKind::GenericBt
        );
    }
}

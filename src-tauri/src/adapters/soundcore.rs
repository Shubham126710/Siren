use super::{AdapterError, AncMode, DeviceInfo, HeadphoneAdapter};

/// Placeholder adapter for real Soundcore Bluetooth Classic devices.
///
/// ## Planned RFCOMM / OpenSCQ30 Integration
/// Soundcore headphones (e.g. Space Q45 / A3040, Liberty series) communicate over
/// Bluetooth Classic **RFCOMM / SPP** rather than BLE GATT, so `btleplug` alone
/// cannot drive them.
///
/// When implementing this adapter:
/// 1. **Transport (macOS-first):**
///    - Open an RFCOMM channel to the paired Soundcore MAC address via macOS
///      `IOBluetooth` (e.g. `objc2` bindings or a small Swift helper bridge),
///      or platform-specific RFCOMM sockets on Linux/Windows.
///    - Maintain a dedicated reader/writer thread with a bounded command queue.
/// 2. **Packet Framing (OpenSCQ30-compatible):**
///    - Outbound header: `[0x08, 0xee, 0x00, 0x00, 0x00, <group>, <cmd>, <len_lo>, <len_hi>, ...payload, <checksum>]`
///    - Inbound header:  `[0x09, 0xff, ...]`
///    - Checksum: trailing 1-byte modular sum of the packet bytes preceding it.
/// 3. **Feature Payloads:**
///    - Device info / firmware / battery: request state packet (`0x01, 0x01`) and
///      parse left/right/case battery levels, firmware string, and model ID.
///    - Ambient sound mode: send ANC command group (`0x06, 0x81`) mapping
///      `AncMode::{NoiseCanceling, Transparency, Normal}` to model-specific bytes.
///    - 8-band EQ: encode each dB gain (typically offset by `+120` in 0.1 dB units)
///      and send the EQ update command (`0x02, 0x81` / preset variant per model).
/// 4. **Wiring:**
///    - Replace `MockSoundcoreAdapter::new()` in `src-tauri/src/lib.rs` with a
///      factory that selects `SoundcoreAdapter` when a real device is attached.
#[allow(dead_code)]
pub struct SoundcoreAdapter {
    // Future fields:
    // device_address: String,
    // rfcomm_channel: RfcommHandle,
    // cached_state: DeviceState,
}

impl SoundcoreAdapter {
    #[allow(dead_code)]
    pub fn new() -> Self {
        Self {}
    }
}

impl Default for SoundcoreAdapter {
    fn default() -> Self {
        Self::new()
    }
}

impl HeadphoneAdapter for SoundcoreAdapter {
    fn get_device_info(&self) -> Result<DeviceInfo, AdapterError> {
        Err(AdapterError::NotImplemented(
            "Soundcore RFCOMM state query not implemented yet",
        ))
    }

    fn get_anc_mode(&self) -> Result<AncMode, AdapterError> {
        Err(AdapterError::NotImplemented(
            "Soundcore RFCOMM ANC query not implemented yet",
        ))
    }

    fn set_anc_mode(&mut self, _mode: AncMode) -> Result<(), AdapterError> {
        Err(AdapterError::NotImplemented(
            "Soundcore RFCOMM ANC command not implemented yet",
        ))
    }

    fn get_eq(&self) -> Result<Vec<i8>, AdapterError> {
        Err(AdapterError::NotImplemented(
            "Soundcore RFCOMM EQ query not implemented yet",
        ))
    }

    fn set_eq(&mut self, _bands: Vec<i8>) -> Result<(), AdapterError> {
        Err(AdapterError::NotImplemented(
            "Soundcore RFCOMM EQ command not implemented yet",
        ))
    }

    fn toggle_connection(&mut self) -> Result<bool, AdapterError> {
        Err(AdapterError::NotImplemented(
            "Soundcore RFCOMM connect/disconnect not implemented yet",
        ))
    }
}

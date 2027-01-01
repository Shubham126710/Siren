//! Native Windows Bluetooth Classic RFCOMM transport via WinRT (`windows` crate).
//!
//! Mirrors `MacOsSoundcoreTransport` behind the shared `HeadsetTransport` trait:
//!   - Enumerates paired Classic Bluetooth devices via `DeviceInformation::FindAllAsyncAqsFilter`.
//!   - Resolves Soundcore's vendor UUID128 `0cf12d31-fac3-4553-bd80-d6832e7b3004` via
//!     `BluetoothDevice::GetRfcommServicesForIdAsync`, falling back to standard SPP
//!     `00001101-0000-1000-8000-00805f9b34fb` only when the vendor service is absent.
//!   - Connects over `StreamSocket` with `DataReader` / `DataWriter`.
//!   - Shares frame building, checksum verification, ANC/EQ encoding, `0x01 0x01` state
//!     decoding, and `0x0b 0x01` / `0x0b 0x84` multipoint logic with macOS.
//!   - Uses `SIREN_BT_DEBUG=1` for raw TX/RX hex and multipoint transition logs.

use std::time::{Duration, Instant};

use windows::core::{Interface, GUID};
use windows::Devices::Bluetooth::Rfcomm::{RfcommDeviceService, RfcommServiceId};
use windows::Devices::Bluetooth::{BluetoothConnectionStatus, BluetoothDevice};
use windows::Devices::Enumeration::DeviceInformation;
use windows::Foundation::{AsyncStatus, IAsyncInfo, IAsyncOperation};
use windows::Networking::Sockets::{SocketProtectionLevel, StreamSocket};
use windows::Storage::Streams::{DataReader, DataWriter, InputStreamOptions};

use crate::adapters::{EQ_BAND_COUNT, EQ_MAX_DB, EQ_MIN_DB};

use super::{
    anc_mode_to_byte, apply_soundcore_state_payload, bt_debug_enabled, build_soundcore_frame,
    detect_vendor, format_hex, infer_soundcore_model, log_bt_frame, normalize_anc_mode,
    normalize_mac_address, parse_dual_connections_packet, parse_soundcore_frame,
    pick_secondary_device, validate_eq_bands, DualConnectionEntry, HeadsetTelemetry,
    HeadsetTransport, PairedAudioDevice, SecondaryDeviceStatus,
};

/// Soundcore vendor RFCOMM UUID128 (verified on live Q20i `A3004` as channel 10 on macOS).
const SOUNDCORE_VENDOR_UUID128: u128 = 0x0cf12d31_fac3_4553_bd80_d6832e7b3004;
/// Standard Bluetooth Serial Port Profile fallback UUID128.
const SPP_FALLBACK_UUID128: u128 = 0x00001101_0000_1000_8000_00805f9b34fb;

fn format_mac_u64(addr: u64) -> String {
    let b = addr.to_be_bytes();
    format!(
        "{:02x}-{:02x}-{:02x}-{:02x}-{:02x}-{:02x}",
        b[2], b[3], b[4], b[5], b[6], b[7]
    )
}

fn parse_mac_u64(addr: &str) -> Result<u64, String> {
    let norm = normalize_mac_address(addr);
    if norm.len() != 12 {
        return Err(format!("Invalid Bluetooth MAC address: {addr}"));
    }
    u64::from_str_radix(&norm, 16)
        .map_err(|err| format!("Failed to parse Bluetooth MAC address '{addr}': {err}"))
}

fn is_soundcore_name(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower.contains("soundcore")
        || lower.contains("anker")
        || lower.contains("q20i")
        || lower.contains("q30")
        || lower.contains("q45")
        || lower.contains("liberty 4")
}

fn read_windows_host_name() -> Option<String> {
    std::env::var("COMPUTERNAME")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn wait_with_timeout<T: windows::core::RuntimeType>(
    op: &IAsyncOperation<T>,
    timeout: Duration,
) -> Result<Option<T>, String> {
    let info = op
        .cast::<IAsyncInfo>()
        .map_err(|err| format!("WinRT async cast failed: {err}"))?;
    let deadline = Instant::now() + timeout;

    loop {
        match info
            .Status()
            .map_err(|err| format!("WinRT async status error: {err}"))?
        {
            AsyncStatus::Started => {
                if Instant::now() >= deadline {
                    let _ = info.Cancel();
                    return Ok(None);
                }
                std::thread::sleep(Duration::from_millis(12));
            }
            AsyncStatus::Completed => {
                return op
                    .GetResults()
                    .map(Some)
                    .map_err(|err| format!("WinRT async result error: {err}"));
            }
            AsyncStatus::Canceled => return Ok(None),
            AsyncStatus::Error => {
                let code = info.ErrorCode().map(|c| c.0).unwrap_or_default();
                return Err(format!("WinRT async operation failed (HRESULT 0x{code:08x})"));
            }
            _ => return Ok(None),
        }
    }
}

struct ActiveWindowsLink {
    socket: StreamSocket,
    reader: DataReader,
    writer: DataWriter,
    // Keep service alive while socket is open.
    _service: RfcommDeviceService,
}

pub struct WindowsSoundcoreTransport {
    active_address: Option<String>,
    link: Option<ActiveWindowsLink>,
    telemetry: HeadsetTelemetry,
}

// WinRT handles in `ActiveWindowsLink` are accessed exclusively behind `SoundcoreState`'s `Mutex`.
unsafe impl Send for WindowsSoundcoreTransport {}

impl WindowsSoundcoreTransport {
    pub fn new() -> Self {
        Self {
            active_address: None,
            link: None,
            telemetry: HeadsetTelemetry {
                battery: 0,
                battery_reported: false,
                battery_left: None,
                battery_right: None,
                battery_case: None,
                charging: false,
                anc_mode: "normal".to_string(),
                eq_bands: [0; EQ_BAND_COUNT],
                codec: "WinRT RFCOMM (idle)".to_string(),
                link_state: "disconnected".to_string(),
                device_name: String::new(),
                device_model: "—".to_string(),
                firmware: "—".to_string(),
                dual_connections: true,
                secondary_device: SecondaryDeviceStatus::default(),
                primary_host_name: read_windows_host_name(),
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

    fn close_link(&mut self) {
        if let Some(link) = self.link.take() {
            let _ = link.reader.DetachStream();
            let _ = link.writer.DetachStream();
            let _ = link.socket.Close();
        }
        self.active_address = None;
        self.telemetry.link_state = "disconnected".to_string();
        self.telemetry.codec = "WinRT RFCOMM (idle)".to_string();
        self.set_secondary_device_logged(SecondaryDeviceStatus::default());
    }

    fn set_secondary_device_logged(&mut self, next: SecondaryDeviceStatus) {
        if self.telemetry.secondary_device != next {
            if bt_debug_enabled() {
                eprintln!(
                    "[siren-rfcomm-win] multipoint transition: {:?} -> {:?}",
                    self.telemetry.secondary_device, next
                );
            }
            self.telemetry.secondary_device = next;
        }
    }

    fn write_bytes(&mut self, data: &[u8]) -> Result<(), String> {
        let link = self
            .link
            .as_ref()
            .ok_or_else(|| "No active Windows RFCOMM socket".to_string())?;
        link.writer
            .WriteBytes(data)
            .map_err(|err| format!("RFCOMM write buffer failed: {err}"))?;
        let store_op: IAsyncOperation<u32> = link
            .writer
            .StoreAsync()
            .map_err(|err| format!("RFCOMM StoreAsync failed: {err}"))?
            .cast()
            .map_err(|err| format!("RFCOMM StoreAsync cast failed: {err}"))?;
        let _ = wait_with_timeout(&store_op, Duration::from_millis(2000))?
            .ok_or_else(|| "RFCOMM write timed out".to_string())?;
        Ok(())
    }

    fn read_bytes(&mut self, max_len: u32, timeout_ms: i32) -> Result<Option<Vec<u8>>, String> {
        let link = self
            .link
            .as_ref()
            .ok_or_else(|| "No active Windows RFCOMM socket".to_string())?;
        let load_op: IAsyncOperation<u32> = link
            .reader
            .LoadAsync(max_len)
            .map_err(|err| format!("RFCOMM LoadAsync failed: {err}"))?
            .cast()
            .map_err(|err| format!("RFCOMM LoadAsync cast failed: {err}"))?;
        let Some(read_count) =
            wait_with_timeout(&load_op, Duration::from_millis(timeout_ms.max(10) as u64))?
        else {
            return Ok(None);
        };
        if read_count == 0 {
            return Ok(None);
        }
        let mut buf = vec![0u8; read_count as usize];
        link.reader
            .ReadBytes(&mut buf)
            .map_err(|err| format!("RFCOMM ReadBytes failed: {err}"))?;
        Ok(Some(buf))
    }

    fn drain_stale_rx(&mut self) {
        for _ in 0..8 {
            match self.read_bytes(512, 25) {
                Ok(Some(rx)) => {
                    if bt_debug_enabled() {
                        eprintln!(
                            "[siren-rfcomm-win] drained stale RX ({} bytes): {}",
                            rx.len(),
                            format_hex(&rx)
                        );
                    }
                    if let Some(parsed) = parse_soundcore_frame(&rx) {
                        if parsed.group == 0x01 && parsed.cmd == 0x01 {
                            apply_soundcore_state_payload(&mut self.telemetry, &parsed.payload);
                        }
                    }
                }
                _ => break,
            }
        }
    }

    fn send_and_trace(
        &mut self,
        packet: &[u8],
        expected_group: u8,
        expected_cmd: u8,
        read_timeout_ms: i32,
    ) -> Result<Option<Vec<u8>>, String> {
        log_bt_frame("TX", packet);
        self.write_bytes(packet)?;

        let deadline = Instant::now() + Duration::from_millis(read_timeout_ms.max(200) as u64);
        loop {
            let remaining = deadline
                .saturating_duration_since(Instant::now())
                .as_millis() as i32;
            if remaining <= 0 {
                if bt_debug_enabled() {
                    eprintln!(
                        "[siren-rfcomm-win] RX timeout waiting for {expected_group:02x} {expected_cmd:02x} after {read_timeout_ms}ms"
                    );
                }
                return Ok(None);
            }

            match self.read_bytes(512, remaining)? {
                Some(rx) => {
                    log_bt_frame("RX", &rx);
                    if let Some(parsed) = parse_soundcore_frame(&rx) {
                        if parsed.group == 0x01 && parsed.cmd == 0x01 {
                            apply_soundcore_state_payload(&mut self.telemetry, &parsed.payload);
                        } else if parsed.group == 0x0b && parsed.cmd == 0x01 {
                            if let Some(pkt) = parse_dual_connections_packet(&parsed.payload) {
                                let next = pick_secondary_device(&pkt.devices, None);
                                self.set_secondary_device_logged(next);
                            }
                        }
                        if parsed.group == expected_group && parsed.cmd == expected_cmd {
                            return Ok(Some(rx));
                        }
                        continue;
                    }
                }
                None => return Ok(None),
            }
        }
    }

    fn query_dual_connections_devices(&mut self) {
        self.drain_stale_rx();

        let packet = build_soundcore_frame(0x0b, 0x01, &[]);
        log_bt_frame("TX", &packet);
        if self.write_bytes(&packet).is_err() {
            self.set_secondary_device_logged(SecondaryDeviceStatus::default());
            return;
        }

        let mut all_devices: Vec<DualConnectionEntry> = Vec::new();
        let mut received_valid_reply = false;
        let deadline = Instant::now() + Duration::from_millis(2000);

        loop {
            let remaining = deadline
                .saturating_duration_since(Instant::now())
                .as_millis() as i32;
            if remaining <= 0 {
                break;
            }
            match self.read_bytes(512, remaining.min(900)) {
                Ok(Some(rx)) => {
                    log_bt_frame("RX", &rx);
                    if let Some(parsed) = parse_soundcore_frame(&rx) {
                        if parsed.group == 0x01 && parsed.cmd == 0x01 {
                            apply_soundcore_state_payload(&mut self.telemetry, &parsed.payload);
                            continue;
                        }
                        if parsed.group == 0x0b && parsed.cmd == 0x01 {
                            if let Some(pkt) = parse_dual_connections_packet(&parsed.payload) {
                                received_valid_reply = true;
                                all_devices.extend(pkt.devices);
                                if pkt.current_packet_index >= pkt.total_packets {
                                    break;
                                }
                            } else {
                                break;
                            }
                        }
                    }
                }
                _ => break,
            }
        }

        if received_valid_reply {
            // Note: Windows local adapter MAC filtering can be wired once verified on live Win11 hardware.
            let next = pick_secondary_device(&all_devices, None);
            self.set_secondary_device_logged(next);
        } else {
            self.set_secondary_device_logged(SecondaryDeviceStatus::default());
        }
    }

    fn resolve_service(bt_device: &BluetoothDevice) -> Result<(RfcommDeviceService, &'static str), String> {
        let vendor_id = RfcommServiceId::FromUuid(GUID::from_u128(SOUNDCORE_VENDOR_UUID128))
            .map_err(|err| format!("Failed to construct Soundcore UUID128: {err}"))?;
        let op = bt_device
            .GetRfcommServicesForIdAsync(&vendor_id)
            .map_err(|err| format!("GetRfcommServicesForIdAsync failed: {err}"))?;
        if let Some(result) = wait_with_timeout(&op, Duration::from_secs(5))? {
            let services = result
                .Services()
                .map_err(|err| format!("Failed reading RFCOMM services: {err}"))?;
            if services.Size().unwrap_or(0) > 0 {
                let svc = services
                    .GetAt(0)
                    .map_err(|err| format!("Failed retrieving vendor RFCOMM service: {err}"))?;
                return Ok((svc, "soundcore-uuid128"));
            }
        }

        let spp_id = RfcommServiceId::FromUuid(GUID::from_u128(SPP_FALLBACK_UUID128))
            .map_err(|err| format!("Failed to construct SPP UUID128: {err}"))?;
        let spp_op = bt_device
            .GetRfcommServicesForIdAsync(&spp_id)
            .map_err(|err| format!("SPP GetRfcommServicesForIdAsync failed: {err}"))?;
        if let Some(result) = wait_with_timeout(&spp_op, Duration::from_secs(5))? {
            let services = result
                .Services()
                .map_err(|err| format!("Failed reading SPP services: {err}"))?;
            if services.Size().unwrap_or(0) > 0 {
                let svc = services
                    .GetAt(0)
                    .map_err(|err| format!("Failed retrieving SPP service: {err}"))?;
                return Ok((svc, "spp-fallback"));
            }
        }

        Err("No compatible Soundcore vendor or SPP RFCOMM service found on device".to_string())
    }
}

impl Drop for WindowsSoundcoreTransport {
    fn drop(&mut self) {
        self.close_link();
    }
}

impl HeadsetTransport for WindowsSoundcoreTransport {
    fn list_paired_audio_devices(&self) -> Result<Vec<PairedAudioDevice>, String> {
        let selector = BluetoothDevice::GetDeviceSelectorFromPairingState(true)
            .map_err(|err| format!("Bluetooth selector failed: {err}"))?;
        let find_op = DeviceInformation::FindAllAsyncAqsFilter(&selector)
            .map_err(|err| format!("FindAllAsyncAqsFilter failed: {err}"))?;
        let collection = wait_with_timeout(&find_op, Duration::from_secs(5))?
            .ok_or_else(|| "Timed out enumerating paired Bluetooth devices".to_string())?;

        let count = collection.Size().unwrap_or(0);
        let mut devices = Vec::with_capacity(count as usize);

        for i in 0..count {
            let Ok(info) = collection.GetAt(i) else {
                continue;
            };
            let Ok(id) = info.Id() else {
                continue;
            };
            let name = info.Name().map(|s| s.to_string_lossy()).unwrap_or_default();
            let bt_op = match BluetoothDevice::FromIdAsync(&id) {
                Ok(op) => op,
                Err(_) => continue,
            };
            let Ok(Some(bt_dev)) = wait_with_timeout(&bt_op, Duration::from_secs(3)) else {
                continue;
            };
            let addr_u64 = bt_dev.BluetoothAddress().unwrap_or(0);
            let is_connected = bt_dev
                .ConnectionStatus()
                .map(|s| s == BluetoothConnectionStatus::Connected)
                .unwrap_or(false);
            let is_soundcore = is_soundcore_name(&name);

            let address = format_mac_u64(addr_u64);
            let vendor = detect_vendor(&name, &address, &[]);
            devices.push(PairedAudioDevice {
                address,
                model: infer_soundcore_model(&name),
                name,
                rssi: 0,
                is_paired: true,
                is_connected,
                is_soundcore,
                vendor,
            });
        }

        if bt_debug_enabled() {
            if let Ok(json) = serde_json::to_string(&devices) {
                eprintln!("[siren-rfcomm-win] paired devices: {json}");
            }
        }
        Ok(devices)
    }

    fn connect_headset(&mut self, address: &str) -> Result<HeadsetTelemetry, String> {
        let trimmed = address.trim();
        if trimmed.is_empty() {
            return Err("Bluetooth MAC address is required".to_string());
        }
        let requested_norm = normalize_mac_address(trimmed);

        // Idempotent reuse if already connected to this exact address.
        if self.telemetry.link_state == "connected" && self.link.is_some() {
            if let Some(active) = self.active_address.as_deref() {
                if normalize_mac_address(active) == requested_norm {
                    let query = build_soundcore_frame(0x01, 0x01, &[]);
                    let _ = self.send_and_trace(&query, 0x01, 0x01, 1800);
                    self.query_dual_connections_devices();
                    return Ok(self.telemetry.clone());
                }
            }
        }

        self.close_link();

        let mac_u64 = parse_mac_u64(trimmed)?;
        let bt_op = BluetoothDevice::FromBluetoothAddressAsync(mac_u64)
            .map_err(|err| format!("FromBluetoothAddressAsync failed: {err}"))?;
        let bt_device = wait_with_timeout(&bt_op, Duration::from_secs(6))?
            .ok_or_else(|| format!("Timed out opening Bluetooth device {trimmed}"))?;

        let (service, service_kind) = Self::resolve_service(&bt_device)?;
        let host = service
            .ConnectionHostName()
            .map_err(|err| format!("ConnectionHostName failed: {err}"))?;
        let service_name = service
            .ConnectionServiceName()
            .map_err(|err| format!("ConnectionServiceName failed: {err}"))?;

        let socket = StreamSocket::new().map_err(|err| format!("StreamSocket::new failed: {err}"))?;
        let connect_action = socket
            .ConnectWithProtectionLevelAsync(
                &host,
                &service_name,
                SocketProtectionLevel::BluetoothEncryptionAllowNullAuthentication,
            )
            .map_err(|err| format!("StreamSocket connect failed: {err}"))?;
        let info = connect_action
            .cast::<IAsyncInfo>()
            .map_err(|err| format!("IAsyncInfo cast failed: {err}"))?;
        let deadline = Instant::now() + Duration::from_secs(6);
        loop {
            match info
                .Status()
                .map_err(|err| format!("Connect status failed: {err}"))?
            {
                AsyncStatus::Started => {
                    if Instant::now() >= deadline {
                        let _ = info.Cancel();
                        return Err("Timed out connecting Windows RFCOMM socket".to_string());
                    }
                    std::thread::sleep(Duration::from_millis(15));
                }
                AsyncStatus::Completed => {
                    connect_action
                        .GetResults()
                        .map_err(|err| format!("RFCOMM socket connect failed: {err}"))?;
                    break;
                }
                AsyncStatus::Canceled => {
                    return Err("RFCOMM socket connect canceled".to_string());
                }
                AsyncStatus::Error => {
                    let code = info.ErrorCode().map(|c| c.0).unwrap_or_default();
                    return Err(format!("RFCOMM socket connect error (HRESULT 0x{code:08x})"));
                }
                _ => return Err("RFCOMM socket connect ended unexpectedly".to_string()),
            }
        }

        let input = socket
            .InputStream()
            .map_err(|err| format!("InputStream failed: {err}"))?;
        let output = socket
            .OutputStream()
            .map_err(|err| format!("OutputStream failed: {err}"))?;
        let reader = DataReader::CreateDataReader(&input)
            .map_err(|err| format!("CreateDataReader failed: {err}"))?;
        reader
            .SetInputStreamOptions(InputStreamOptions::Partial)
            .map_err(|err| format!("SetInputStreamOptions failed: {err}"))?;
        let writer = DataWriter::CreateDataWriter(&output)
            .map_err(|err| format!("CreateDataWriter failed: {err}"))?;

        let device_name = bt_device
            .Name()
            .map(|s| s.to_string_lossy())
            .unwrap_or_default();
        self.telemetry.device_name = device_name.clone();
        self.telemetry.device_model = infer_soundcore_model(&device_name);
        self.telemetry.link_state = "connected".to_string();
        self.telemetry.codec = format!("Bluetooth Audio · RFCOMM ({service_kind})");
        self.telemetry.primary_host_name = read_windows_host_name();
        self.active_address = Some(trimmed.to_string());
        self.link = Some(ActiveWindowsLink {
            socket,
            reader,
            writer,
            _service: service,
        });

        let query = build_soundcore_frame(0x01, 0x01, &[]);
        let _ = self.send_and_trace(&query, 0x01, 0x01, 1800);
        self.query_dual_connections_devices();

        Ok(self.telemetry.clone())
    }

    fn disconnect_headset(&mut self) -> Result<(), String> {
        self.close_link();
        Ok(())
    }

    fn get_headset_telemetry(&self) -> Result<HeadsetTelemetry, String> {
        // Windows does not expose a shell-equivalent of macOS `pmset -g accps` for HFP;
        // rely strictly on the live Soundcore `0x01 0x01` payload until WinRT GATT/HFP is verified.
        Ok(self.telemetry.clone())
    }

    fn set_anc_mode(&mut self, mode: &str) -> Result<(), String> {
        if self.telemetry.link_state != "connected" || self.link.is_none() {
            return Err("No active RFCOMM connection — pair and connect a Soundcore headset first".to_string());
        }
        let normalized = normalize_anc_mode(mode)?;
        let mode_byte = anc_mode_to_byte(normalized)?;
        let packet = build_soundcore_frame(0x06, 0x81, &[mode_byte, 0x00]);
        self.send_and_trace(&packet, 0x06, 0x81, 1200)?;
        self.telemetry.anc_mode = normalized.to_string();
        Ok(())
    }

    fn set_eq_bands(&mut self, bands: [i8; EQ_BAND_COUNT]) -> Result<(), String> {
        if self.telemetry.link_state != "connected" || self.link.is_none() {
            return Err("No active RFCOMM connection — pair and connect a Soundcore headset first".to_string());
        }
        validate_eq_bands(bands)?;

        let mut payload = Vec::with_capacity(2 + EQ_BAND_COUNT);
        payload.extend_from_slice(&[0xfe, 0xfe]);
        for gain in bands {
            let encoded = (i16::from(gain) * 10 + 120)
                .clamp(i16::from(EQ_MIN_DB) * 10 + 120, i16::from(EQ_MAX_DB) * 10 + 120)
                as u8;
            payload.push(encoded);
        }
        let packet = build_soundcore_frame(0x02, 0x81, &payload);
        self.send_and_trace(&packet, 0x02, 0x81, 1200)?;
        self.telemetry.eq_bands = bands;
        Ok(())
    }

    fn set_dual_connections(&mut self, enabled: bool) -> Result<(), String> {
        if self.telemetry.link_state != "connected" || self.link.is_none() {
            return Err("No active RFCOMM connection — pair and connect a Soundcore headset first".to_string());
        }
        self.set_secondary_device_logged(SecondaryDeviceStatus::default());

        // Verified OpenSCQ30 dual connections toggle command (group 0x0b, cmd 0x84).
        let packet = build_soundcore_frame(0x0b, 0x84, &[u8::from(enabled)]);
        self.send_and_trace(&packet, 0x0b, 0x84, 1200)?;
        self.telemetry.dual_connections = enabled;

        if enabled {
            std::thread::sleep(Duration::from_millis(250));
            self.query_dual_connections_devices();
        }
        Ok(())
    }

    fn refresh_multipoint(&mut self) -> Result<SecondaryDeviceStatus, String> {
        if self.telemetry.link_state != "connected" || self.link.is_none() {
            self.set_secondary_device_logged(SecondaryDeviceStatus::default());
            return Ok(SecondaryDeviceStatus::default());
        }
        self.query_dual_connections_devices();
        Ok(self.telemetry.secondary_device.clone())
    }
}

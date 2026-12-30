import { invoke } from "@tauri-apps/api/core";
import type { AncMode, DeviceInfo, DeviceProfileId } from "../types/audio";

/**
 * Typed IPC boundary between the React UI and the Rust HeadphoneAdapter layer.
 * Components call only these wrappers and remain decoupled from vendor protocols.
 */
export function getDeviceInfo(): Promise<DeviceInfo> {
  return invoke<DeviceInfo>("get_device_info");
}

export function getAncMode(): Promise<AncMode> {
  return invoke<AncMode>("get_anc_mode");
}

export function setAncMode(mode: AncMode): Promise<void> {
  return invoke<void>("set_anc_mode", { mode });
}

export function getEq(): Promise<number[]> {
  return invoke<number[]>("get_eq");
}

export function setEq(bands: number[]): Promise<void> {
  return invoke<void>("set_eq", { bands });
}

export function toggleConnection(): Promise<boolean> {
  return invoke<boolean>("toggle_connection");
}

export function selectDevice(deviceId: DeviceProfileId): Promise<DeviceInfo> {
  return invoke<DeviceInfo>("select_device", { deviceId });
}

export function quitApp(): Promise<void> {
  return invoke<void>("quit_app");
}

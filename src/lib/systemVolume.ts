import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "./audioBridge";

export interface SystemVolumeState {
  volume: number;
  muted: boolean;
  available: boolean;
}

const UNAVAILABLE_STATE: SystemVolumeState = {
  volume: 0,
  muted: false,
  available: false,
};

export async function getSystemVolume(): Promise<SystemVolumeState> {
  if (!isTauriRuntime()) return UNAVAILABLE_STATE;
  try {
    return await invoke<SystemVolumeState>("get_system_volume");
  } catch {
    return UNAVAILABLE_STATE;
  }
}

export async function setSystemVolume(percent: number): Promise<SystemVolumeState> {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  if (!isTauriRuntime()) return UNAVAILABLE_STATE;
  return invoke<SystemVolumeState>("set_system_volume", { percent: clamped });
}

export async function toggleSystemMute(): Promise<SystemVolumeState> {
  if (!isTauriRuntime()) return UNAVAILABLE_STATE;
  return invoke<SystemVolumeState>("toggle_system_mute");
}

export async function nudgeSystemVolume(delta: number): Promise<SystemVolumeState> {
  const cur = await getSystemVolume();
  if (!cur.available) return cur;
  return setSystemVolume(cur.volume + delta);
}

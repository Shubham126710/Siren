import { invoke } from "@tauri-apps/api/core";
import type { AncMode, DeviceProfileId } from "../types/audio";

export type EqBands8 = [number, number, number, number, number, number, number, number];

export type VendorKind = "soundcore" | "realme" | "genericBt";

export interface PairedAudioDevice {
  address: string;
  name: string;
  model: string;
  rssi: number;
  isPaired: boolean;
  isConnected: boolean;
  isSoundcore: boolean;
  vendor?: VendorKind;
}

export interface SecondaryDeviceStatus {
  connected: boolean;
  name?: string | null;
  known?: boolean;
}

export interface PairedHostEntry {
  name: string;
  connected: boolean;
  isThisDevice: boolean;
}

export interface TouchBindingEntry {
  side: string;
  gesture: string;
  actionCode: number;
  actionLabel: string;
}

export interface PassiveTraceEvent {
  timestampMs: number;
  channel: number;
  uuid: string;
  direction: string;
  summary: string;
  hex: string;
}

export interface PassiveTraceSnapshot {
  enabled: boolean;
  deviceAddress?: string | null;
  fastPairChannel: number;
  fastPairUuid: string;
  fastPairStatus: string;
  vendorChannel: number;
  vendorUuid: string;
  vendorStatus: string;
  events: PassiveTraceEvent[];
}

export interface HostDspStatus {
  available: boolean;
  backend: string;
  status: string;
  active: boolean;
  configPath?: string | null;
  blackholeDetected?: boolean;
  auLabDetected?: boolean;
}

export interface ApoWriteResult {
  written: boolean;
  path?: string | null;
  timestamp: string;
  includeLine: string;
  reason?: string | null;
}

export async function writeEqualizerApoConfig(
  content: string,
  filename = "siren_realme_eq.txt",
): Promise<ApoWriteResult> {
  if (isTauriRuntime()) {
    return invoke<ApoWriteResult>("write_equalizer_apo_config", { content, filename });
  }
  return {
    written: false,
    path: null,
    timestamp: String(Math.floor(Date.now() / 1000)),
    includeLine: `Include: ${filename}`,
    reason: "Browser preview — downloaded file instead.",
  };
}

export interface Opov1ProbeReport {
  ch6Opened: boolean;
  helloAcked: boolean;
  batteryReply?: string | null;
  firmwareReply?: string | null;
  ancReply?: string | null;
  summary: string;
  trace: PassiveTraceSnapshot;
}

export interface RfcommContentionReport {
  checkedAtMs: number;
  targetAddress?: string | null;
  lingeringProcesses: string[];
  bluetoothLinkSummary: string;
  lastError?: string | null;
  recoveryHint: string;
}

export interface Opov1Colorway {
  code: number;
  name: string;
  accentHex: string;
  accentSecondaryHex?: string | null;
}

export interface DailyUsageBucket {
  date: string;
  listeningMinutes: number;
  sessions: number;
}

export interface BatteryDrainSample {
  timestamp: string;
  percent: number;
  charging: boolean;
}

export interface DeviceUsageStats {
  days: DailyUsageBucket[];
  drainSamples: BatteryDrainSample[];
  sessionCount: number;
  lastConnectAt?: string | null;
  lastDisconnectAt?: string | null;
}

export interface HeadsetTelemetry {
  battery: number;
  batteryReported?: boolean;
  batteryLeft?: number | null;
  batteryRight?: number | null;
  batteryCase?: number | null;
  charging: boolean;
  ancMode: AncMode;
  eqBands: EqBands8;
  codec: string;
  linkState: "connected" | "disconnected" | string;
  deviceName: string;
  deviceModel: string;
  firmware: string;
  dualConnections?: boolean;
  secondaryDevice?: SecondaryDeviceStatus;
  primaryHostName?: string | null;
  activeEqPresetId?: number | null;
  pairedHosts?: PairedHostEntry[];
  touchBindings?: TouchBindingEntry[];
  telemetryStale?: boolean;
  lastOpov1Error?: string | null;
  abilitiesBitmap?: number | null;
  inEarLeft?: boolean | null;
  inEarRight?: boolean | null;
  colorway?: Opov1Colorway | null;
  ancLevelByte?: number | null;
  switches?: Record<string, boolean>;
  volumeEnhancer?: boolean | null;
  customEqSlots?: number | null;
}

export interface OfflinePreset {
  id: string;
  label: string;
  description: string;
  bands: EqBands8;
  isCustom?: boolean;
  updatedAt?: string | null;
  deletedAt?: string | null;
}

export type LocateTarget = "both" | "left" | "right" | "case" | "headphone";

export interface DeviceLocationBreadcrumb {
  lat: number;
  lon: number;
  accuracyM?: number | null;
  placeLabel?: string | null;
}

export interface DeviceLastSeenRecord {
  deviceId: string;
  timestamp: string;
  connectionState: string;
  transport: string;
  rfcommChannel?: number | null;
  rssiOrLinkPct?: number | null;
  hostOs: string;
  source: string;
  location?: DeviceLocationBreadcrumb | null;
}

export interface LocateResult {
  status:
    | "acked"
    | "unsupported_on_fw"
    | "channel_busy"
    | "unsupported"
    | "offline"
    | "error"
    | string;
  target: string;
  message: string;
  rawResponseHex?: string | null;
  opcode?: string | null;
  rfcommChannel?: number | null;
}

export interface OfflineProfileStore {
  activeProfile: string;
  activePresetId?: string | null;
  activeEqBands?: EqBands8 | null;
  selectedDeviceAddress: string;
  presets: OfflinePreset[];
  dualConnections?: boolean;
  experimentalWrites?: boolean;
  hapticsEnabled?: boolean;
  soundEnabled?: boolean;
  soundVolume?: number;
  autoSyncPresets?: boolean;
  breadcrumbsEnabled?: boolean;
  locationOptIn?: boolean;
  lastSeen?: Record<string, DeviceLastSeenRecord>;
  lastColorway?: string | null;
  accentTintEnabled?: boolean;
  rememberedAncStrength?: number | null;
  ancCycleMask?: number | null;
  gestureBackup?: TouchBindingEntry[];
  usageStats?: DeviceUsageStats;
}

const PROFILE_STORAGE_KEY = "siren:offline-profiles:v1";

/** Detect whether we are running inside the Tauri desktop shell. */
export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function normalizeEqBands8(bands: readonly number[]): EqBands8 {
  return toEqBands8(bands);
}

function toEqBands8(bands: readonly number[]): EqBands8 {
  return [
    Math.round(bands[0] ?? 0),
    Math.round(bands[1] ?? 0),
    Math.round(bands[2] ?? 0),
    Math.round(bands[3] ?? 0),
    Math.round(bands[4] ?? 0),
    Math.round(bands[5] ?? 0),
    Math.round(bands[6] ?? 0),
    Math.round(bands[7] ?? 0),
  ];
}

const FALLBACK_DEVICES: PairedAudioDevice[] = [
  {
    address: "E8:EE:CC:30:04:01",
    name: "Soundcore Q20i",
    model: "A3004",
    rssi: -58,
    isPaired: true,
    isConnected: false,
    isSoundcore: true,
  },
  {
    address: "E8:EE:CC:30:40:02",
    name: "Soundcore Space Q45",
    model: "A3040",
    rssi: -48,
    isPaired: true,
    isConnected: true,
    isSoundcore: true,
  },
  {
    address: "E8:EE:CC:39:47:03",
    name: "Soundcore Liberty 4 NC",
    model: "A3947",
    rssi: -52,
    isPaired: true,
    isConnected: false,
    isSoundcore: true,
  },
  {
    address: "E8:EE:CC:30:28:04",
    name: "Soundcore Life Q30",
    model: "A3028",
    rssi: -61,
    isPaired: true,
    isConnected: false,
    isSoundcore: true,
  },
  {
    address: "98:47:44:E9:22:A2",
    name: "realme Buds T310",
    model: "T310",
    rssi: 0,
    isPaired: true,
    isConnected: false,
    isSoundcore: false,
  },
];

let fallbackTelemetry: HeadsetTelemetry = {
  battery: 85,
  charging: false,
  ancMode: "normal",
  eqBands: [0, 0, 0, 0, 0, 0, 0, 0],
  codec: "Browser fallback",
  linkState: "connected",
  deviceName: "Soundcore Space Q45",
  deviceModel: "A3040",
  firmware: "04.06",
  dualConnections: true,
  secondaryDevice: { connected: false, name: null, known: true },
  primaryHostName: "Browser Preview",
};

const ADDRESS_BY_PROFILE: Record<DeviceProfileId, string> = {
  q20i: "E8:EE:CC:30:04:01",
  "space-q45": "E8:EE:CC:30:40:02",
  "liberty-4-nc": "E8:EE:CC:39:47:03",
  "life-q30": "E8:EE:CC:30:28:04",
  "realme-t310": "98:47:44:E9:22:A2",
};

export function addressForProfile(profileId: DeviceProfileId): string {
  return ADDRESS_BY_PROFILE[profileId];
}

export async function listPairedAudioDevices(): Promise<PairedAudioDevice[]> {
  if (isTauriRuntime()) {
    return invoke<PairedAudioDevice[]>("list_paired_audio_devices");
  }
  return FALLBACK_DEVICES.map((d) => ({ ...d }));
}

export async function connectHeadset(address: string): Promise<HeadsetTelemetry> {
  if (isTauriRuntime()) {
    return invoke<HeadsetTelemetry>("connect_headset", { address });
  }
  const match =
    FALLBACK_DEVICES.find((d) => d.address === address) ?? FALLBACK_DEVICES[1];
  fallbackTelemetry = {
    ...fallbackTelemetry,
    deviceName: match.name,
    deviceModel: match.model,
    linkState: "connected",
  };
  return { ...fallbackTelemetry };
}

export async function disconnectHeadset(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("disconnect_headset");
    return;
  }
  fallbackTelemetry = { ...fallbackTelemetry, linkState: "disconnected" };
}

export async function getHeadsetTelemetry(): Promise<HeadsetTelemetry> {
  if (isTauriRuntime()) {
    return invoke<HeadsetTelemetry>("get_headset_telemetry");
  }
  return { ...fallbackTelemetry, eqBands: [...fallbackTelemetry.eqBands] as EqBands8 };
}

export async function setAncModeBridge(mode: AncMode | string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("set_anc_mode", { mode });
    return;
  }
  if (fallbackTelemetry.linkState !== "connected") {
    throw new Error("Headset is disconnected");
  }
  fallbackTelemetry = { ...fallbackTelemetry, ancMode: mode as AncMode };
}

export async function setEqBandsBridge(bands: readonly number[]): Promise<void> {
  const fixed = toEqBands8(bands);
  if (isTauriRuntime()) {
    await invoke<void>("set_eq_bands", { bands: fixed });
    return;
  }
  if (fallbackTelemetry.linkState !== "connected") {
    throw new Error("Headset is disconnected");
  }
  fallbackTelemetry = { ...fallbackTelemetry, eqBands: fixed };
}

export async function setDualConnectionsBridge(enabled: boolean): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("set_dual_connections", { enabled });
    return;
  }
  if (fallbackTelemetry.linkState !== "connected") {
    throw new Error("Headset is disconnected");
  }
  fallbackTelemetry = {
    ...fallbackTelemetry,
    dualConnections: enabled,
    secondaryDevice: { connected: false, name: null, known: true },
  };
}

export async function refreshMultipointBridge(): Promise<SecondaryDeviceStatus> {
  if (isTauriRuntime()) {
    return invoke<SecondaryDeviceStatus>("refresh_multipoint");
  }
  return fallbackTelemetry.secondaryDevice ?? { connected: false, name: null, known: true };
}

export async function getPassiveTraceStatus(): Promise<PassiveTraceSnapshot> {
  if (isTauriRuntime()) {
    return invoke<PassiveTraceSnapshot>("get_passive_trace_status");
  }
  return {
    enabled: false,
    deviceAddress: null,
    fastPairChannel: 5,
    fastPairUuid: "df21fe2c-2515-4fdb-8886-f12c4d67927c",
    fastPairStatus: "Disabled (browser preview)",
    vendorChannel: 6,
    vendorUuid: "0000079a-d102-11e1-9b23-00025b00a5a5",
    vendorStatus: "Write-gated (not opened)",
    events: [],
  };
}

export async function setPassiveTraceEnabled(enabled: boolean): Promise<PassiveTraceSnapshot> {
  if (isTauriRuntime()) {
    return invoke<PassiveTraceSnapshot>("set_passive_trace_enabled", { enabled });
  }
  return {
    enabled,
    deviceAddress: null,
    fastPairChannel: 5,
    fastPairUuid: "df21fe2c-2515-4fdb-8886-f12c4d67927c",
    fastPairStatus: enabled ? "Simulated (browser preview)" : "Disabled (browser preview)",
    vendorChannel: 6,
    vendorUuid: "0000079a-d102-11e1-9b23-00025b00a5a5",
    vendorStatus: "Write-gated (not opened)",
    events: [],
  };
}

export async function setExperimentalWritesBridge(enabled: boolean): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>("set_experimental_writes", { enabled });
  }
  return enabled;
}

export async function probeRealmeCh6(): Promise<Opov1ProbeReport> {
  if (isTauriRuntime()) {
    return invoke<Opov1ProbeReport>("probe_realme_ch6");
  }
  throw new Error("ch.6 OPOv1 probe is only available in the macOS desktop app");
}

export async function forceRealmeResdpReopen(): Promise<HeadsetTelemetry> {
  if (isTauriRuntime()) {
    return invoke<HeadsetTelemetry>("force_realme_resdp_reopen");
  }
  throw new Error("Force Re-SDP reopen is only available in the macOS desktop app");
}

export async function checkRfcommContention(
  address?: string | null,
): Promise<RfcommContentionReport> {
  if (isTauriRuntime()) {
    return invoke<RfcommContentionReport>("check_rfcomm_contention", {
      address: address ?? null,
    });
  }
  return {
    checkedAtMs: Date.now(),
    targetAddress: address ?? null,
    lingeringProcesses: [],
    bluetoothLinkSummary: "Browser Preview",
    lastError: null,
    recoveryHint: "Contention checks run inside the macOS desktop app.",
  };
}

export async function queryRealmeTouchBindings(): Promise<TouchBindingEntry[]> {
  if (isTauriRuntime()) {
    return invoke<TouchBindingEntry[]>("query_realme_touch_bindings");
  }
  throw new Error("Touch binding query is only available in the macOS desktop app");
}

export async function setRealmeTouchBinding(
  side: string,
  gesture: string,
  actionCode: number,
): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("set_realme_touch_binding", {
      side,
      gesture,
      actionCode,
    });
    return;
  }
  throw new Error("Touch binding remap is only available in the macOS desktop app");
}

export const OPOV1_SWITCH_ID = {
  game: 0x06,
  voice: 0x09,
  dual: 0x11,
  wind: 0x1a,
  spatial: 0x1b,
} as const;

export async function setRealmeSwitch(
  switchId: number,
  enabled: boolean,
): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("set_realme_switch", { switchId, enabled });
    return;
  }
  throw new Error("OPOv1 switches are only available in the macOS desktop app");
}

export async function setRealmeAncStrength(modeByte: number): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("set_realme_anc_strength", { modeByte });
    return;
  }
  throw new Error("OPOv1 ANC strength is only available in the macOS desktop app");
}

export async function setRealmeEqPreset(presetId: number): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("set_realme_eq_preset", { presetId });
    return;
  }
  throw new Error("OPOv1 EQ preset write is only available in the macOS desktop app");
}

export async function setRealmeVolEnhancer(enabled: boolean): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("set_realme_vol_enhancer", { enabled });
    return;
  }
  throw new Error("OPOv1 Volume Enhancer is only available in the macOS desktop app");
}

export async function setRealmeDualDeviceAction(
  hostName: string,
  connect: boolean,
): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("set_realme_dual_device_action", { hostName, connect });
    return;
  }
  throw new Error("OPOv1 dual-device action is only available in the macOS desktop app");
}

export async function getHostDspStatus(): Promise<HostDspStatus> {
  if (isTauriRuntime()) {
    return invoke<HostDspStatus>("get_host_dsp_status");
  }
  return {
    available: false,
    backend: "Browser Preview",
    status: "Host DSP unavailable in browser preview",
    active: false,
  };
}

export async function loadOfflineProfiles(): Promise<OfflineProfileStore> {
  if (isTauriRuntime()) {
    return invoke<OfflineProfileStore>("load_offline_profiles");
  }
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) {
      return {
        activeProfile: "Studio Reference",
        selectedDeviceAddress: ADDRESS_BY_PROFILE["space-q45"],
        presets: [],
      };
    }
    return JSON.parse(raw) as OfflineProfileStore;
  } catch {
    return {
      activeProfile: "Studio Reference",
      selectedDeviceAddress: ADDRESS_BY_PROFILE["space-q45"],
      presets: [],
    };
  }
}

export async function saveOfflineProfiles(store: OfflineProfileStore): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("save_offline_profiles", { store });
    return;
  }
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    const existing = raw ? (JSON.parse(raw) as Partial<OfflineProfileStore>) : {};
    const merged: OfflineProfileStore = {
      ...store,
      lastSeen: { ...(existing.lastSeen ?? {}), ...(store.lastSeen ?? {}) },
    };
    window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota issues in standalone browser fallback
  }
}

function normalizeBreadcrumbKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/[:\-\s]/g, "");
}

export async function getDeviceLastSeen(
  deviceId: string,
): Promise<DeviceLastSeenRecord | null> {
  if (isTauriRuntime()) {
    return invoke<DeviceLastSeenRecord | null>("get_device_last_seen", { deviceId });
  }
  const store = await loadOfflineProfiles();
  const key = normalizeBreadcrumbKey(deviceId);
  return store.lastSeen?.[key] ?? null;
}

export async function recordDeviceBreadcrumb(
  deviceId: string,
  source: "connect" | "poll" | "disconnect" | "manual",
  location?: DeviceLocationBreadcrumb | null,
): Promise<DeviceLastSeenRecord | null> {
  if (isTauriRuntime()) {
    return invoke<DeviceLastSeenRecord | null>("record_device_breadcrumb", {
      deviceId,
      source,
      location: location ?? null,
    });
  }
  const store = await loadOfflineProfiles();
  if (store.breadcrumbsEnabled === false && source !== "manual") {
    return null;
  }
  const safeLocation = store.locationOptIn ? location ?? null : null;
  const record: DeviceLastSeenRecord = {
    deviceId,
    timestamp: new Date().toISOString(),
    connectionState: fallbackTelemetry.linkState,
    transport: deviceId.toLowerCase().includes("98:47:44") ? "OPOv1" : "RFCOMM",
    rfcommChannel: deviceId.toLowerCase().includes("98:47:44") ? 6 : 10,
    rssiOrLinkPct: fallbackTelemetry.linkState === "connected" ? 88 : null,
    hostOs: "browser",
    source,
    location: safeLocation,
  };
  const key = normalizeBreadcrumbKey(deviceId);
  await saveOfflineProfiles({
    ...store,
    lastSeen: { ...(store.lastSeen ?? {}), [key]: record },
  });
  return record;
}

export async function triggerFindMyDevice(
  deviceId: string,
  target: LocateTarget,
): Promise<LocateResult> {
  if (isTauriRuntime()) {
    return invoke<LocateResult>("trigger_find_my_device", { deviceId, target });
  }
  return {
    status: "unsupported",
    target,
    message:
      "Browser preview cannot transmit RFCOMM / OPOv1 locate frames. Use the desktop app with hardware connected.",
    rawResponseHex: null,
    opcode: null,
    rfcommChannel: null,
  };
}

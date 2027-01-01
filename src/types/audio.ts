export type AppRoute = "cover" | "auth" | "onboarding" | "app";

export type HubTab =
  | "overview"
  | "equalizer"
  | "ambient"
  | "presets"
  | "devices"
  | "diagnostics"
  | "settings";

export type DeviceProfileId =
  | "space-q45"
  | "liberty-4-nc"
  | "life-q30"
  | "q20i"
  | "realme-t310";

export interface DeviceInfo {
  name: string;
  model: string;
  batteryLeft: number;
  batteryRight: number;
  batteryCase: number | null;
  batteryReported?: boolean;
  isConnected: boolean;
  firmware: string;
}

export type AncMode = "noiseCanceling" | "transparency" | "normal";

export interface MockDeviceMeta {
  id: DeviceProfileId;
  name: string;
  model: string;
  formFactor: "Over-Ear" | "Earbuds";
  batteryPreview: number;
  casePreview: number | null;
  firmware: string;
  signalLabel: string;
}

export interface EqPreset {
  id: string;
  label: string;
  description: string;
  bands: number[];
  isCustom?: boolean;
  updatedAt?: string | null;
  deletedAt?: string | null;
}

export interface AuthSession {
  email: string;
  name: string;
  provider: "email" | "google" | "guest";
  signedInAt: string;
}

export interface AmbientPreferences {
  ancStrength: number; // 1..=5
  windReduction: boolean;
}

export interface AppPreferences {
  autoConnect: boolean;
  sidebarCollapsed: boolean;
  inspectorOpen: boolean;
}

export interface TraceEntry {
  id: string;
  timestamp: string;
  command: string;
  detail: string;
  durationMs: number;
  status: "ok" | "error";
}

/** Canonical 8 ISO/octave center frequencies in Hz shared by UI & all DSP exporters. */
export const EQ_FREQUENCY_HZ = [63, 125, 250, 500, 1000, 2000, 4000, 8000] as const;

export const EQ_FREQUENCIES = [
  "63Hz",
  "125Hz",
  "250Hz",
  "500Hz",
  "1kHz",
  "2kHz",
  "4kHz",
  "8kHz",
] as const;

export const EQ_MIN_DB = -12;
export const EQ_MAX_DB = 12;
export const EQ_BAND_COUNT = EQ_FREQUENCY_HZ.length;
export const DEFAULT_EQ = [0, 0, 0, 0, 0, 0, 0, 0] as const;

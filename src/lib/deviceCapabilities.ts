import type { AncMode } from "../types/audio";

export type CapabilityAncMode = "anc" | "transparency" | "normal";

export type HardwareControlCategory =
  | "Playback"
  | "Calls"
  | "Noise Control"
  | "Power & Pairing";

export interface HardwareControlShortcut {
  category: HardwareControlCategory;
  action: string;
  gesture: string;
  notes?: string;
}

export interface DeviceBatteryHours {
  normal: number;
  anc: number;
  transparency: number;
}

export type SupportStatus = "verified" | "experimental" | "probe_only" | "fallback";

export type FeatureSupportLevel =
  | "verified"
  | "experimental"
  | "host_dsp"
  | "unsupported";

export interface FeatureSupportEntry {
  feature: string;
  level: FeatureSupportLevel;
  note: string;
}

export function formatFeatureLevel(level: FeatureSupportLevel): string {
  switch (level) {
    case "verified":
      return "VERIFIED";
    case "experimental":
      return "EXPERIMENTAL (OPT-IN)";
    case "host_dsp":
      return "HOST DSP";
    case "unsupported":
      return "UNSUPPORTED / PROBE";
  }
}

export interface DeviceCapabilities {
  modelId: string;
  displayName: string;
  vendorLabel: string;
  supportStatus: SupportStatus;
  ancModes: CapabilityAncMode[];
  supportsAncStrength: boolean;
  supportsWindNoiseReduction: boolean;
  supportsDualConnections: boolean;
  supportsAudioLocate: boolean;
  supportsPerBudRing: boolean;
  batteryHours: DeviceBatteryHours;
  controls: HardwareControlShortcut[];
  /** True when live hardware ANC switching is verified even if HW EQ remains host-DSP only. */
  supportsAncControl?: boolean;
  /** False when control gestures are unverified reference entries (e.g. PROBE ONLY hardware). */
  controlsVerified?: boolean;
  featureMatrix?: FeatureSupportEntry[];
}

export function canControlAnc(caps: DeviceCapabilities, experimentalWrites = false): boolean {
  return (
    caps.supportsAncControl === true ||
    supportsMutatingControls(caps.supportStatus) ||
    (caps.supportStatus === "probe_only" && experimentalWrites)
  );
}

export function formatSupportBadge(status: SupportStatus): string {
  switch (status) {
    case "verified":
      return "VERIFIED";
    case "experimental":
      return "EXPERIMENTAL";
    case "probe_only":
      return "PROBE ONLY";
    case "fallback":
      return "READ-ONLY";
  }
}

export function supportsMutatingControls(status: SupportStatus): boolean {
  return status === "verified" || status === "experimental";
}

export function isOpov1LiveCodec(codec: string | undefined): boolean {
  if (!codec) return false;
  const lower = codec.toLowerCase();
  return (
    lower.includes("opov1") &&
    !lower.includes("idle") &&
    !lower.includes("fallback")
  );
}

export interface Ch6LinkStatus {
  label:
    | "Connected"
    | "Standby / Reconnecting"
    | "Channel Busy — Held by Another Host"
    | "Offline";
  hint: string | null;
  isContention: boolean;
}

/** Honest 4-state classifier for vendor RFCOMM ch.6 / multipoint control links. */
export function classifyCh6LinkState(
  isConnected: boolean,
  isOpov1Live: boolean,
  isReopening: boolean,
  errorText: string | null | undefined,
): Ch6LinkStatus {
  if (!isConnected) {
    return { label: "Offline", hint: null, isContention: false };
  }
  if (isReopening) {
    return {
      label: "Standby / Reconnecting",
      hint: "Releasing stale handle and retrying ch.6…",
      isContention: false,
    };
  }
  if (isOpov1Live) {
    return { label: "Connected", hint: null, isContention: false };
  }
  const lower = (errorText ?? "").toLowerCase();
  const isContention =
    lower.includes("0xe00002bc") ||
    lower.includes("0xe00002d5") ||
    lower.includes("0xe00002d6") ||
    lower.includes("busy") ||
    lower.includes("in use") ||
    lower.includes("already open");
  if (isContention) {
    return {
      label: "Channel Busy — Held by Another Host",
      hint: "Close realme Link on your phone or toggle Bluetooth, then retry.",
      isContention: true,
    };
  }
  return {
    label: "Standby / Reconnecting",
    hint: errorText ? "Retrying with backoff or click Retry Link." : null,
    isContention: false,
  };
}

/**
 * Single source of truth for per-model hardware capabilities, battery ratings,
 * and physical button mappings. UI controls, Ambient Sound options, Devices
 * features, and Overview battery math all read from this registry.
 */
export const DEVICE_CAPABILITIES: Readonly<Record<string, DeviceCapabilities>> = {
  A3004: {
    modelId: "A3004",
    displayName: "soundcore Q20i",
    vendorLabel: "SOUNDCORE",
    supportStatus: "verified",
    ancModes: ["anc", "transparency", "normal"],
    supportsAncStrength: false,
    supportsWindNoiseReduction: false,
    supportsDualConnections: true,
    supportsAudioLocate: false,
    supportsPerBudRing: false,
    batteryHours: { normal: 60, anc: 40, transparency: 45 },
    controlsVerified: true,
    featureMatrix: [
      { feature: "Battery (Aggregate)", level: "verified", note: "macOS pmset + RFCOMM 0x01 0x01" },
      { feature: "ANC / Transparency", level: "verified", note: "RFCOMM ch.10 (0x06 0x81)" },
      { feature: "Equalizer (8-Band)", level: "verified", note: "HW RFCOMM ch.10 (0x02 0x81)" },
      { feature: "Touch / Button Map", level: "verified", note: "On-device physical buttons" },
      { feature: "Multipoint", level: "verified", note: "Live 0x0b 0x01 / 0x0b 0x84 polling" },
      { feature: "Find My", level: "unsupported", note: "Not exposed on A3004" },
    ],
    controls: [
      { category: "Playback", action: "Play / Pause", gesture: "Press Play ×1" },
      { category: "Playback", action: "Volume Up / Down", gesture: "Press Vol + / -" },
      { category: "Playback", action: "Next / Prev Track", gesture: "Hold Vol + / - 2s" },
      { category: "Playback", action: "BassUp Toggle", gesture: "Double-press Play" },
      { category: "Calls", action: "Answer / End Call", gesture: "Press Play ×1" },
      { category: "Calls", action: "Voice Assistant", gesture: "Hold Play 2s" },
      {
        category: "Noise Control",
        action: "Cycle ANC / Trans / Normal",
        gesture: "Press NC ×1",
      },
      { category: "Power & Pairing", action: "Power On / Off", gesture: "Hold Power 2s" },
      {
        category: "Power & Pairing",
        action: "Pair 2nd Device",
        gesture: "Double-press Power",
      },
      {
        category: "Power & Pairing",
        action: "Factory Reset",
        gesture: "Hold Power + Vol + 5s",
      },
    ],
  },
  A3040: {
    modelId: "A3040",
    displayName: "Soundcore Space Q45",
    vendorLabel: "SOUNDCORE",
    supportStatus: "experimental",
    ancModes: ["anc", "transparency", "normal"],
    supportsAncStrength: true,
    supportsWindNoiseReduction: true,
    supportsDualConnections: true,
    supportsAudioLocate: false,
    supportsPerBudRing: false,
    batteryHours: { normal: 65, anc: 50, transparency: 55 },
    controlsVerified: true,
    featureMatrix: [
      { feature: "Battery (Aggregate)", level: "experimental", note: "Unverified on A3040 hardware" },
      { feature: "ANC / Transparency", level: "experimental", note: "Soundcore RFCOMM (unverified)" },
      { feature: "Equalizer (8-Band)", level: "experimental", note: "Soundcore RFCOMM (unverified)" },
      { feature: "Multipoint", level: "experimental", note: "Unverified on A3040 hardware" },
    ],
    controls: [
      { category: "Playback", action: "Play / Pause", gesture: "Press Play ×1" },
      { category: "Playback", action: "Volume Up / Down", gesture: "Press Vol + / -" },
      { category: "Playback", action: "Next / Prev Track", gesture: "Hold Vol + / - 2s" },
      { category: "Calls", action: "Answer / End Call", gesture: "Press Play ×1" },
      { category: "Calls", action: "Reject Call / Voice Assistant", gesture: "Hold Play 2s" },
      {
        category: "Noise Control",
        action: "Cycle ANC / Transparency / Normal",
        gesture: "Press NC ×1",
      },
      {
        category: "Noise Control",
        action: "Toggle BassUp / Custom Button",
        gesture: "Press NC ×2",
        notes: "Configurable in app",
      },
      { category: "Power & Pairing", action: "Power On / Off", gesture: "Hold Power 2s" },
      {
        category: "Power & Pairing",
        action: "Enter Bluetooth Pairing Mode",
        gesture: "Hold Power 5s",
        notes: "From powered off",
      },
      {
        category: "Power & Pairing",
        action: "Factory Reset",
        gesture: "Hold Power + Vol + 5s",
      },
    ],
  },
  A3028: {
    modelId: "A3028",
    displayName: "Soundcore Life Q30",
    vendorLabel: "SOUNDCORE",
    supportStatus: "experimental",
    ancModes: ["anc", "transparency", "normal"],
    supportsAncStrength: true,
    supportsWindNoiseReduction: false,
    supportsDualConnections: true,
    supportsAudioLocate: false,
    supportsPerBudRing: false,
    batteryHours: { normal: 60, anc: 40, transparency: 45 },
    controlsVerified: true,
    featureMatrix: [
      { feature: "Battery (Aggregate)", level: "experimental", note: "Unverified on A3028 hardware" },
      { feature: "ANC / Transparency", level: "experimental", note: "Soundcore RFCOMM (unverified)" },
      { feature: "Equalizer (8-Band)", level: "experimental", note: "Soundcore RFCOMM (unverified)" },
      { feature: "Multipoint", level: "experimental", note: "Unverified on A3028 hardware" },
    ],
    controls: [
      { category: "Playback", action: "Play / Pause", gesture: "Press Play ×1" },
      { category: "Playback", action: "Volume Up / Down", gesture: "Press Vol + / -" },
      { category: "Playback", action: "Next / Prev Track", gesture: "Hold Vol + / - 2s" },
      { category: "Calls", action: "Answer / End Call", gesture: "Press Play ×1" },
      { category: "Noise Control", action: "Switch ANC / Normal", gesture: "Press NC ×1" },
      {
        category: "Noise Control",
        action: "Quick Transparency Mode",
        gesture: "Hold Right Earcup 1s",
      },
      { category: "Power & Pairing", action: "Power On / Off", gesture: "Hold Power 3s" },
      { category: "Power & Pairing", action: "Factory Reset", gesture: "Hold Power + Vol + 5s" },
    ],
  },
  A3947: {
    modelId: "A3947",
    displayName: "Soundcore Liberty 4 NC",
    vendorLabel: "SOUNDCORE",
    supportStatus: "experimental",
    ancModes: ["anc", "transparency", "normal"],
    supportsAncStrength: true,
    supportsWindNoiseReduction: true,
    supportsDualConnections: true,
    supportsAudioLocate: false,
    supportsPerBudRing: false,
    batteryHours: { normal: 10, anc: 8, transparency: 9 },
    controls: [],
    controlsVerified: false,
  },
  T310: {
    modelId: "T310",
    displayName: "realme Buds T310",
    vendorLabel: "REALME",
    supportStatus: "probe_only",
    ancModes: ["anc", "transparency", "normal"],
    supportsAncControl: true,
    supportsAncStrength: false,
    supportsWindNoiseReduction: false,
    supportsDualConnections: false,
    supportsAudioLocate: false,
    supportsPerBudRing: false,
    batteryHours: { normal: 9, anc: 6, transparency: 7 },
    controlsVerified: false,
    featureMatrix: [
      { feature: "Battery (L / R Buds)", level: "verified", note: "Live OPOv1 ch.6 0x0106 (L/R separate)" },
      { feature: "Firmware Version", level: "verified", note: "Live OPOv1 ch.6 0x0105 (1.1.0.45)" },
      { feature: "ANC / Transparency Write", level: "verified", note: "Live OPOv1 ch.6 0x0404 / 0x8404 status=0x00" },
      { feature: "Multipoint Host List", level: "verified", note: "Live OPOv1 ch.6 0x0112 (paired/active)" },
      { feature: "Active EQ Preset ID", level: "verified", note: "Live OPOv1 ch.6 0x010F (read-only)" },
      { feature: "Custom EQ Curve", level: "host_dsp", note: "0 custom HW slots · Equalizer APO / AU guide" },
      { feature: "Find My", level: "unsupported", note: "OPOv1 0x0400 gated · probe via Find My" },
    ],
    controls: [
      {
        category: "Playback",
        action: "Play / Pause",
        gesture: "Double-tap L / R",
        notes: "Unverified TWS reference",
      },
      {
        category: "Playback",
        action: "Next Track",
        gesture: "Triple-tap L / R",
        notes: "Unverified TWS reference",
      },
      {
        category: "Calls",
        action: "Answer / End Call",
        gesture: "Double-tap L / R",
        notes: "Unverified TWS reference",
      },
      {
        category: "Calls",
        action: "Reject Call",
        gesture: "Hold L / R 2s",
        notes: "Unverified TWS reference",
      },
      {
        category: "Noise Control",
        action: "Switch ANC / Transparency",
        gesture: "Hold L / R 2s",
        notes: "On-bud reference only — no live sync",
      },
      {
        category: "Power & Pairing",
        action: "Game Mode (Low Latency)",
        gesture: "Hold L + R 2s",
        notes: "Unverified TWS reference",
      },
      {
        category: "Power & Pairing",
        action: "Pairing Mode",
        gesture: "Hold Case / Both Buds",
        notes: "Unverified TWS reference",
      },
    ],
  },
};

/** Conservative safe fallback for unknown/unregistered Bluetooth models. */
const FALLBACK_CAPABILITIES: DeviceCapabilities = {
  modelId: "UNKNOWN",
  displayName: "Bluetooth Headset",
  vendorLabel: "MULTI-VENDOR AUDIO",
  supportStatus: "fallback",
  ancModes: ["normal"],
  supportsAncStrength: false,
  supportsWindNoiseReduction: false,
  supportsDualConnections: false,
  supportsAudioLocate: false,
  supportsPerBudRing: false,
  batteryHours: { normal: 40, anc: 30, transparency: 35 },
  controls: [],
  controlsVerified: false,
};

export function getDeviceCapabilities(modelId: string | undefined): DeviceCapabilities {
  if (!modelId) return FALLBACK_CAPABILITIES;
  return DEVICE_CAPABILITIES[modelId.trim().toUpperCase()] ?? FALLBACK_CAPABILITIES;
}

export function ancModeToCapability(mode: AncMode): CapabilityAncMode {
  return mode === "noiseCanceling" ? "anc" : mode;
}

/** Validate finite geographic coordinates and build a safe HTTPS Google Maps URL. */
export function buildSafeMapsUrl(lat: number, lon: number): string | null {
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return null;
  }
  const url = new URL("https://www.google.com/maps/search/");
  url.searchParams.set("api", "1");
  url.searchParams.set("query", `${lat.toFixed(6)},${lon.toFixed(6)}`);
  return url.toString();
}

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

export interface DeviceCapabilities {
  modelId: string;
  displayName: string;
  supportStatus: SupportStatus;
  ancModes: CapabilityAncMode[];
  supportsAncStrength: boolean;
  supportsWindNoiseReduction: boolean;
  supportsDualConnections: boolean;
  batteryHours: DeviceBatteryHours;
  controls: HardwareControlShortcut[];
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

/**
 * Single source of truth for per-model hardware capabilities, battery ratings,
 * and physical button mappings. UI controls, Ambient Sound options, Devices
 * features, and Overview battery math all read from this registry.
 */
export const DEVICE_CAPABILITIES: Readonly<Record<string, DeviceCapabilities>> = {
  A3004: {
    modelId: "A3004",
    displayName: "soundcore Q20i",
    supportStatus: "verified",
    ancModes: ["anc", "transparency", "normal"],
    supportsAncStrength: false,
    supportsWindNoiseReduction: false,
    supportsDualConnections: true,
    batteryHours: { normal: 60, anc: 40, transparency: 45 },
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
    supportStatus: "experimental",
    ancModes: ["anc", "transparency", "normal"],
    supportsAncStrength: true,
    supportsWindNoiseReduction: true,
    supportsDualConnections: true,
    batteryHours: { normal: 65, anc: 50, transparency: 55 },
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
    supportStatus: "experimental",
    ancModes: ["anc", "transparency", "normal"],
    supportsAncStrength: true,
    supportsWindNoiseReduction: false,
    supportsDualConnections: true,
    batteryHours: { normal: 60, anc: 40, transparency: 45 },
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
    supportStatus: "experimental",
    ancModes: ["anc", "transparency", "normal"],
    supportsAncStrength: true,
    supportsWindNoiseReduction: true,
    supportsDualConnections: true,
    batteryHours: { normal: 10, anc: 8, transparency: 9 },
    controls: [],
  },
  T310: {
    modelId: "T310",
    displayName: "realme Buds T310",
    supportStatus: "probe_only",
    ancModes: ["normal"],
    supportsAncStrength: false,
    supportsWindNoiseReduction: false,
    supportsDualConnections: false,
    batteryHours: { normal: 9, anc: 6, transparency: 7 },
    controls: [],
  },
};

/** Conservative safe fallback for unknown/unregistered Bluetooth models. */
const FALLBACK_CAPABILITIES: DeviceCapabilities = {
  modelId: "UNKNOWN",
  displayName: "Bluetooth Headset",
  supportStatus: "fallback",
  ancModes: ["normal"],
  supportsAncStrength: false,
  supportsWindNoiseReduction: false,
  supportsDualConnections: false,
  batteryHours: { normal: 40, anc: 30, transparency: 35 },
  controls: [],
};

export function getDeviceCapabilities(modelId: string | undefined): DeviceCapabilities {
  if (!modelId) return FALLBACK_CAPABILITIES;
  return DEVICE_CAPABILITIES[modelId.trim().toUpperCase()] ?? FALLBACK_CAPABILITIES;
}

export function ancModeToCapability(mode: AncMode): CapabilityAncMode {
  return mode === "noiseCanceling" ? "anc" : mode;
}

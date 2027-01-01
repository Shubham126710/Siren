import type { EqPreset, MockDeviceMeta } from "../types/audio";

export const MOCK_DEVICES: readonly MockDeviceMeta[] = [
  {
    id: "space-q45",
    name: "Soundcore Space Q45",
    model: "A3040",
    formFactor: "Over-Ear",
    batteryPreview: 85,
    casePreview: null,
    firmware: "04.06",
    signalLabel: "Strong · -48 dBm",
  },
  {
    id: "liberty-4-nc",
    name: "Soundcore Liberty 4 NC",
    model: "A3947",
    formFactor: "Earbuds",
    batteryPreview: 90,
    casePreview: 74,
    firmware: "03.85",
    signalLabel: "Strong · -52 dBm",
  },
  {
    id: "life-q30",
    name: "Soundcore Life Q30",
    model: "A3028",
    formFactor: "Over-Ear",
    batteryPreview: 68,
    casePreview: null,
    firmware: "02.40",
    signalLabel: "Nearby · -61 dBm",
  },
  {
    id: "q20i",
    name: "Soundcore Q20i",
    model: "A3004",
    formFactor: "Over-Ear",
    batteryPreview: 76,
    casePreview: null,
    firmware: "01.58",
    signalLabel: "Nearby · -58 dBm",
  },
  {
    id: "realme-t310",
    name: "realme Buds T310",
    model: "T310",
    formFactor: "Earbuds",
    batteryPreview: 0,
    casePreview: null,
    firmware: "—",
    signalLabel: "Probe pending",
  },
] as const;

export const BUILTIN_PRESETS: readonly EqPreset[] = [
  {
    id: "soundcore-signature",
    label: "Soundcore Signature",
    description: "Warm V-shaped lift tuned for everyday listening.",
    bands: [4, 2, 0, -1, 0, 1, 3, 4],
  },
  {
    id: "bass-booster",
    label: "Bass Booster",
    description: "Extended sub-bass punch with balanced upper mids.",
    bands: [6, 5, 3, 1, 0, 0, 0, 0],
  },
  {
    id: "vocal",
    label: "Vocal Clarity",
    description: "Brings dialogue, podcasts, and lead vocals forward.",
    bands: [-2, -1, 1, 4, 4, 2, 0, -1],
  },
  {
    id: "flat",
    label: "Studio Reference",
    description: "Neutral response with zero added coloration.",
    bands: [0, 0, 0, 0, 0, 0, 0, 0],
  },
  {
    id: "late-night",
    label: "Late Night",
    description: "Softened highs and gentle warmth for low-volume sessions.",
    bands: [2, 2, 1, 0, -1, -2, -3, -4],
  },
] as const;

export const ONBOARDING_PROFILES: readonly {
  id: string;
  presetId: string;
  label: string;
  tagline: string;
  bands: number[];
}[] = [
  {
    id: "deep-bass",
    presetId: "bass-booster",
    label: "Deep Bass",
    tagline: "Weighty low end for electronic, hip-hop, and cinema.",
    bands: [6, 5, 3, 1, 0, 0, 0, 0],
  },
  {
    id: "studio-reference",
    presetId: "flat",
    label: "Studio Reference",
    tagline: "Uncolored, faithful balance straight from the mix.",
    bands: [0, 0, 0, 0, 0, 0, 0, 0],
  },
  {
    id: "vocal-clarity",
    presetId: "vocal",
    label: "Vocal Clarity",
    tagline: "Crisp midrange focus for voices, acoustic, and calls.",
    bands: [-2, -1, 1, 4, 4, 2, 0, -1],
  },
  {
    id: "late-night",
    presetId: "late-night",
    label: "Late Night",
    tagline: "Relaxed treble roll-off tuned for quiet rooms.",
    bands: [2, 2, 1, 0, -1, -2, -3, -4],
  },
] as const;

export const REALME_REFERENCE_PRESETS: readonly EqPreset[] = [
  {
    id: "realme-original-sound",
    label: "Original Sound",
    description: "realme Link HW slot #0 reference.",
    bands: [0, 0, 0, 0, 0, 0, 0, 0],
  },
  {
    id: "realme-clear-vocals",
    label: "Clear Vocals",
    description: "realme Link HW slot #1 reference.",
    bands: [-1, 0, 1, 3, 3, 2, 0, 0],
  },
  {
    id: "realme-deep-bass",
    label: "Deep Bass",
    description: "realme Link HW slot #2 reference.",
    bands: [5, 4, 2, 0, 0, 0, 0, 0],
  },
  {
    id: "realme-serenade",
    label: "Serenade",
    description: "realme Link HW slot #3 reference.",
    bands: [-1, -1, 0, 2, 3, 2, 1, 0],
  },
] as const;

/** 8 curated Host-DSP / APO curves tuned specifically for realme Buds T310. */
export const REALME_CURATED_DSP_PRESETS: readonly EqPreset[] = [
  {
    id: "t310-fix",
    label: "T310 Fix",
    description: "Host DSP · tames mid-bass bloat and lifts upper-mid clarity.",
    bands: [-1, -1, 0, 2, 3, 2, 0, -1],
  },
  {
    id: "t310-poweramp-techno",
    label: "Poweramp Techno",
    description: "Host DSP · punchy sub/kick with crisp hi-hat air.",
    bands: [5, 4, 2, -1, 0, 2, 4, 4],
  },
  {
    id: "t310-clean-sub-bass",
    label: "Clean Sub-Bass",
    description: "Host DSP · deep low-end extension without muddying vocals.",
    bands: [6, 4, 1, 0, 0, 1, 1, 0],
  },
  {
    id: "t310-vocal-clarity",
    label: "Vocal Clarity",
    description: "Host DSP · forward dialogue and acoustic midrange focus.",
    bands: [-2, -1, 1, 4, 4, 2, 0, -1],
  },
  {
    id: "t310-rock-live",
    label: "Rock / Live",
    description: "Host DSP · energetic guitar bite and live cymbal snap.",
    bands: [4, 2, -1, 0, 1, 3, 4, 3],
  },
  {
    id: "t310-harman-inspired",
    label: "Harman-Inspired",
    description: "Host DSP · balanced warm bass shelf with smooth pinna gain.",
    bands: [3, 2, 0, -1, 1, 2, 2, 1],
  },
  {
    id: "t310-late-night-smooth",
    label: "Late-Night Smooth",
    description: "Host DSP · softened highs and warm lows for quiet listening.",
    bands: [2, 2, 1, 0, -1, -2, -3, -4],
  },
  {
    id: "t310-flat",
    label: "Flat",
    description: "Host DSP · neutral 0 dB baseline across all 8 bands.",
    bands: [0, 0, 0, 0, 0, 0, 0, 0],
  },
] as const;

/**
 * Scope displayed presets to the active vendor so Soundcore preset names
 * never leak onto non-Soundcore hardware (e.g. `realme Buds T310`).
 */
export function presetsForVendor(
  vendorLabel: string,
  customPresets: readonly EqPreset[],
): readonly EqPreset[] {
  if (vendorLabel === "REALME") {
    return [...REALME_REFERENCE_PRESETS, ...REALME_CURATED_DSP_PRESETS, ...customPresets];
  }
  if (vendorLabel === "SOUNDCORE") {
    return [...BUILTIN_PRESETS, ...customPresets];
  }
  return customPresets;
}

export function findMatchingPreset(
  bands: readonly number[],
  presets: readonly EqPreset[],
): EqPreset | null {
  return (
    presets.find(
      (preset) =>
        preset.bands.length === bands.length &&
        preset.bands.every((value, idx) => value === bands[idx]),
    ) ?? null
  );
}

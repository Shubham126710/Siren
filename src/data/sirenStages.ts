import type { ParticleAgentState } from "../components/ParticleAgent";

export type SirenStageId =
  | "connect"
  | "calibrate"
  | "eq"
  | "isolation"
  | "spatial"
  | "codec"
  | "sync";

export interface SirenStage {
  id: SirenStageId;
  index: string;
  label: string;
  subhead: string;
  /** Internal ParticleAgent WebGL shader uniform mapped under the hood. */
  shaderState: ParticleAgentState;
  /** Corresponding Onboarding panel index (0..3). */
  onboardingStep: number;
}

export const SIREN_STAGES: readonly SirenStage[] = [
  {
    id: "connect",
    index: "01",
    label: "Connect",
    subhead: "Establish link and query paired headset telemetry.",
    shaderState: "listening",
    onboardingStep: 0,
  },
  {
    id: "calibrate",
    index: "02",
    label: "Calibrate",
    subhead: "Map ear-cup seal and driver frequency baseline.",
    shaderState: "research",
    onboardingStep: 0,
  },
  {
    id: "eq",
    index: "03",
    label: "EQ",
    subhead: "Sculpt 8-band gain across 63Hz to 8kHz.",
    shaderState: "analyse",
    onboardingStep: 1,
  },
  {
    id: "isolation",
    index: "04",
    label: "Isolation",
    subhead: "Switch active canceling, transparency, or passive seal.",
    shaderState: "voice",
    onboardingStep: 2,
  },
  {
    id: "spatial",
    index: "05",
    label: "Spatial",
    subhead: "Shape binaural staging and head-tracked depth.",
    shaderState: "thinking",
    onboardingStep: 2,
  },
  {
    id: "codec",
    index: "06",
    label: "Codec",
    subhead: "Inspect Bluetooth transport, sample rate, and bitrate.",
    shaderState: "review",
    onboardingStep: 3,
  },
  {
    id: "sync",
    index: "07",
    label: "Sync",
    subhead: "Commit curves and ambient state via the Rust adapter.",
    shaderState: "speaking",
    onboardingStep: 3,
  },
] as const;

export function getStageById(id: SirenStageId): SirenStage {
  return SIREN_STAGES.find((stage) => stage.id === id) ?? SIREN_STAGES[0];
}

export type CoverSectionId = "spatial" | "devices" | "dsp" | "about";

export interface CoverSection {
  id: CoverSectionId;
  index: string;
  label: string;
  summary: string;
  /** Distinct ParticleAgent shader state mapped to each cover section. */
  shaderState: ParticleAgentState;
}

export const COVER_SECTIONS: readonly CoverSection[] = [
  {
    id: "spatial",
    index: "01",
    label: "Spatial",
    summary: "Live Bluetooth telemetry, verified ANC switching, and tactile desktop control.",
    shaderState: "thinking",
  },
  {
    id: "devices",
    index: "02",
    label: "Devices",
    summary: "Multi-vendor driver registry for native macOS & Windows audio hardware.",
    shaderState: "listening",
  },
  {
    id: "dsp",
    index: "03",
    label: "DSP & Export",
    summary: "Honest host-side EQ path when buds expose no custom hardware EQ slots.",
    shaderState: "analyse",
  },
  {
    id: "about",
    index: "04",
    label: "About",
    summary: "Built by Shubham Upadhyay · Tauri v2, Rust, React 19, and monochrome craft.",
    shaderState: "review",
  },
] as const;

export function getCoverSectionById(id: CoverSectionId): CoverSection {
  return COVER_SECTIONS.find((sec) => sec.id === id) ?? COVER_SECTIONS[0];
}

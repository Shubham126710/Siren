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

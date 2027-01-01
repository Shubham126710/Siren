import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "./audioBridge";

/** Matches `tauri-macos-haptics` v4+ numeric pattern mapping. */
export const HapticPattern = {
  Alignment: 0,
  LevelChange: 1,
  Generic: 2,
} as const;

export type HapticPatternValue =
  (typeof HapticPattern)[keyof typeof HapticPattern];

/** Matches `tauri-macos-haptics` v4+ numeric performance timing mapping. */
export const PerformanceTime = {
  Default: 0,
  Now: 1,
  DrawCompleted: 2,
} as const;

export type PerformanceTimeValue =
  (typeof PerformanceTime)[keyof typeof PerformanceTime];

let hapticsEnabledFlag = true;
let supportCache: boolean | null = null;
let supportProbe: Promise<boolean> | null = null;

export function setHapticsEnabled(enabled: boolean): void {
  hapticsEnabledFlag = enabled;
}

export function isHapticsEnabled(): boolean {
  return hapticsEnabledFlag;
}

/** Check platform Taptic Engine availability (always false outside macOS Tauri). */
export async function isSupported(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  if (supportCache !== null) return supportCache;
  if (!supportProbe) {
    supportProbe = invoke<boolean>("plugin:tauri-macos-haptics|is_supported")
      .then((ok) => {
        supportCache = ok === true;
        return supportCache;
      })
      .catch(() => {
        supportCache = false;
        return false;
      });
  }
  return supportProbe;
}

/** Perform native macOS Taptic Engine feedback. Safe no-op on Windows/Linux/browser. */
export async function perform(
  pattern: HapticPatternValue,
  performanceTime: PerformanceTimeValue = PerformanceTime.Now,
): Promise<void> {
  if (!hapticsEnabledFlag || !isTauriRuntime()) return;
  try {
    const supported = await isSupported();
    if (!supported) return;
    await invoke<void>("plugin:tauri-macos-haptics|perform", {
      pattern,
      performanceTime,
    });
  } catch {
    // Graceful no-op on unsupported hardware, Windows, or disabled permissions.
  }
}

export function hapticLevelChange(): void {
  void perform(HapticPattern.LevelChange, PerformanceTime.Now);
}

export function hapticAlignment(): void {
  void perform(HapticPattern.Alignment, PerformanceTime.Now);
}

export function hapticGeneric(): void {
  void perform(HapticPattern.Generic, PerformanceTime.Now);
}

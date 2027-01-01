import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "./audioBridge";

/** Matches `tauri-macos-haptics` v4+ & `NSHapticFeedbackPattern` numeric mapping. */
export const HapticPattern = {
  Alignment: 0,
  LevelChange: 1,
  Generic: 2,
} as const;

export type HapticPatternValue =
  (typeof HapticPattern)[keyof typeof HapticPattern];

/** Matches `tauri-macos-haptics` v4+ & `NSHapticFeedbackPerformanceTime`. */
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

/**
 * Trigger immediate macOS Taptic Engine feedback (`NSHapticFeedbackPerformanceTimeNow`)
 * directly on the AppKit main thread with zero pre-flight `await` delay so physical
 * trackpad vibrations fire reliably inside `onPointerDown`. Safe no-op on Windows/browser.
 */
export function performNow(
  pattern: HapticPatternValue,
  overrideEnabled = false,
): void {
  if ((!overrideEnabled && !hapticsEnabledFlag) || !isTauriRuntime()) return;
  if (supportCache === false) return;

  // Fire native main-thread AppKit command immediately (no awaiting isSupported()).
  void invoke<void>("trigger_haptic_now", { pattern }).catch(() => {
    // Fallback to tauri-macos-haptics plugin command if custom command unavailable.
    void invoke<void>("plugin:tauri-macos-haptics|perform", {
      pattern,
      performanceTime: PerformanceTime.Now,
    }).catch(() => {});
  });
}

/** Backwards-compatible async API that always defaults to immediate `Now` timing. */
export async function perform(
  pattern: HapticPatternValue,
  performanceTime: PerformanceTimeValue = PerformanceTime.Now,
): Promise<void> {
  if (!hapticsEnabledFlag || !isTauriRuntime()) return;
  if (performanceTime === PerformanceTime.Now) {
    performNow(pattern);
    return;
  }
  try {
    await invoke<void>("plugin:tauri-macos-haptics|perform", {
      pattern,
      performanceTime,
    });
  } catch {
    // Safe no-op on non-macOS or unsupported hardware.
  }
}

export function hapticLevelChange(): void {
  performNow(HapticPattern.LevelChange);
}

export function hapticAlignment(): void {
  performNow(HapticPattern.Alignment);
}

export function hapticGeneric(): void {
  performNow(HapticPattern.Generic);
}

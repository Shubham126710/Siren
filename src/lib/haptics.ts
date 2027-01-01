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

export interface HapticSupportInfo {
  supported: boolean;
  detail: string;
}

let hapticsEnabledFlag = true;
let supportCache: boolean | null = null;
let supportDetail = "Unchecked";
let supportProbe: Promise<boolean> | null = null;

export function setHapticsEnabled(enabled: boolean): void {
  hapticsEnabledFlag = enabled;
}

export function isHapticsEnabled(): boolean {
  return hapticsEnabledFlag;
}

/** Check platform Taptic Engine availability (surfaces real errors instead of swallowing). */
export async function probeSupport(): Promise<HapticSupportInfo> {
  if (!isTauriRuntime()) {
    return { supported: false, detail: "Browser preview (no native Taptic Engine)" };
  }
  try {
    const ok = await invoke<boolean>("plugin:tauri-macos-haptics|is_supported");
    supportCache = ok === true;
    supportDetail = supportCache
      ? "true (macOS NSHapticFeedbackManager available)"
      : "false (platform reported unsupported)";
    return { supported: supportCache, detail: supportDetail };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    supportCache = null;
    supportDetail = `plugin check error: ${msg}`;
    console.warn("[siren-haptics] is_supported failed:", msg);
    return { supported: false, detail: supportDetail };
  }
}

export async function isSupported(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  if (supportCache !== null) return supportCache;
  if (!supportProbe) {
    supportProbe = probeSupport().then((info) => info.supported);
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
  onResult?: (result: string) => void,
): void {
  if (!overrideEnabled && !hapticsEnabledFlag) return;
  if (!isTauriRuntime()) {
    onResult?.("skipped (browser preview)");
    return;
  }

  // Fire native main-thread AppKit command immediately (never gate behind async isSupported()).
  void invoke<string>("trigger_haptic_now", { pattern })
    .then((detail) => {
      onResult?.(detail);
    })
    .catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn("[siren-haptics] trigger_haptic_now failed:", msg);
      // Fallback to tauri-macos-haptics plugin command with Now timing.
      void invoke<void>("plugin:tauri-macos-haptics|perform", {
        pattern,
        performanceTime: PerformanceTime.Now,
      })
        .then(() => {
          onResult?.(`ok · plugin fallback (pattern=${pattern}, Now)`);
        })
        .catch((pluginErr) => {
          const pMsg = pluginErr instanceof Error ? pluginErr.message : String(pluginErr);
          console.warn("[siren-haptics] plugin perform failed:", pMsg);
          onResult?.(`error · ${msg} | fallback: ${pMsg}`);
        });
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
  } catch (err) {
    console.warn("[siren-haptics] perform failed:", err);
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

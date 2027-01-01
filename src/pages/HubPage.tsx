import { useEffect, useRef, useState } from "react";
import { PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { AmbientTab } from "../components/hub/AmbientTab";
import { DevicesTab } from "../components/hub/DevicesTab";
import { DiagnosticsTab } from "../components/hub/DiagnosticsTab";
import { EqualizerTab } from "../components/hub/EqualizerTab";
import { OverviewTab } from "../components/hub/OverviewTab";
import { PresetsTab } from "../components/hub/PresetsTab";
import { SettingsTab } from "../components/hub/SettingsTab";
import { Keycap, MacActionButton } from "../components/MacActionButton";
import { Sidebar } from "../components/Sidebar";
import { SirenLogo } from "../components/SirenLogo";
import { useApp } from "../context/AppContext";
import { formatListeningEstimate } from "../lib/battery";
import {
  classifyCh6LinkState,
  getDeviceCapabilities,
  isOpov1LiveCodec,
  supportsMutatingControls,
} from "../lib/deviceCapabilities";
import { TAB_TRANSITION } from "../lib/motion";
import type { HubTab } from "../types/audio";

const TAB_META: Record<HubTab, { index: string; label: string }> = {
  overview: { index: "01", label: "Overview" },
  equalizer: { index: "02", label: "Equalizer" },
  ambient: { index: "03", label: "Ambient Sound" },
  presets: { index: "04", label: "Presets" },
  devices: { index: "05", label: "Device" },
  diagnostics: { index: "06", label: "Diagnostics" },
  settings: { index: "07", label: "Settings" },
};

export function HubPage() {
  const {
    activeTab,
    error,
    clearError,
    device,
    telemetryCodec,
    telemetryStale,
    lastOpov1Error,
    isReopeningCh6,
    ancMode,
    charging,
    dualConnections,
    isEqBypassed,
    preferences,
    updatePreferences,
    navigate,
    setCommandPaletteOpen,
    setActiveModal,
    pressedKey,
  } = useApp();

  const meta = TAB_META[activeTab];
  const collapsed = preferences.sidebarCollapsed;
  const isConnected = device?.isConnected ?? false;
  const activeCaps = getDeviceCapabilities(device?.model);
  const canMutate = supportsMutatingControls(activeCaps.supportStatus);
  const isRealme = activeCaps.vendorLabel === "REALME";
  const ch6Status = isRealme
    ? classifyCh6LinkState(
        isConnected,
        isConnected && isOpov1LiveCodec(telemetryCodec) && !telemetryStale,
        isReopeningCh6,
        lastOpov1Error,
      )
    : null;
  const fwDisplay =
    device?.firmware && device.firmware !== "—" ? device.firmware : "—";
  const codecDisplay =
    telemetryCodec && !telemetryCodec.toLowerCase().includes("idle")
      ? telemetryCodec.split("·")[0]?.trim() || "Not reported"
      : "Not reported";
  const batteryPercent =
    device && isConnected && device.batteryReported !== false
      ? Math.round((device.batteryLeft + device.batteryRight) / 2)
      : null;
  const isLowBattery =
    isConnected && !charging && batteryPercent !== null && batteryPercent <= 20;
  const lowTier: 10 | 20 | null = !isLowBattery
    ? null
    : batteryPercent <= 10
      ? 10
      : 20;
  const lowEstimate = formatListeningEstimate({
    model: device?.model,
    batteryPercent: batteryPercent ?? 0,
    ancMode,
    isConnected,
    charging,
    dualConnections,
  });

  const [dismissedLowTier, setDismissedLowTier] = useState<10 | 20 | null>(null);
  const [batteryToast, setBatteryToast] = useState<string | null>(null);
  const lastNotifiedTierRef = useRef<10 | 20 | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (lowTier === null) {
      lastNotifiedTierRef.current = null;
      setDismissedLowTier(null);
      return;
    }

    const prevTier = lastNotifiedTierRef.current;
    // Notify once when crossing below 20%, and once more if dropping below 10%.
    if (prevTier === null || (prevTier === 20 && lowTier === 10)) {
      lastNotifiedTierRef.current = lowTier;
      const msg = `Low battery — ${batteryPercent}% remaining (~${lowEstimate}). Charge your ${
        device?.name ?? "headset"
      } soon.`;
      setBatteryToast(msg);

      if (
        typeof window !== "undefined" &&
        "Notification" in window &&
        Notification.permission === "granted"
      ) {
        try {
          new Notification("Siren — Low Battery", { body: msg });
        } catch {
          // Non-fatal in WKWebView contexts that block Web Notification API
        }
      }

      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setBatteryToast(null);
        toastTimerRef.current = null;
      }, 6500);
    }
  }, [batteryPercent, device?.name, lowEstimate, lowTier]);

  const showLowBatteryBanner = isLowBattery && dismissedLowTier !== lowTier;
  const isOverview = activeTab === "overview";
  const mainRef = useRef<HTMLElement>(null);

  // Dev-only layout guard: assert Overview never overflows vertically.
  useEffect(() => {
    if (!import.meta.env.DEV || !isOverview) return;
    const el = mainRef.current;
    if (!el) return;
    const check = () => {
      if (el.scrollHeight > el.clientHeight + 1) {
        console.warn(
          `[siren-layout] Overview overflow detected: scrollHeight=${el.scrollHeight} > clientHeight=${el.clientHeight}`,
        );
      }
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isOverview]);

  return (
    <div className="h-full w-full max-w-full flex flex-col bg-black text-[#f4f4f5] overflow-hidden">
      {/* Full-width top titlebar above sidebar & workspace — clears macOS traffic lights cleanly */}
      <header
        data-tauri-drag-region
        className="h-12 shrink-0 pl-[88px] pr-5 flex items-center justify-between border-b border-[#1c1c1f] bg-black"
      >
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => updatePreferences({ sidebarCollapsed: !collapsed })}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="w-7 h-7 flex items-center justify-center text-[#71717a] hover:text-[#f4f4f5] border border-transparent hover:border-[#1c1c1f] transition-colors cursor-pointer"
          >
            {collapsed ? (
              <PanelLeftOpen className="w-3.5 h-3.5" strokeWidth={1.6} />
            ) : (
              <PanelLeftClose className="w-3.5 h-3.5" strokeWidth={1.6} />
            )}
          </button>

          <span className="h-3 w-px bg-[#1c1c1f]" aria-hidden="true" />

          <SirenLogo size={20} priority />

          <div className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.1em]">
            <span className="text-[#52525b] tabular-nums">{meta.index}</span>
            <span className="text-[#3f3f46]">/</span>
            <span className="text-[#f4f4f5]">{meta.label}</span>
          </div>

          {activeTab === "overview" && (
            <MacActionButton
              label="Back"
              keycap="esc"
              keyActive={pressedKey === "esc"}
              onClick={() => navigate("onboarding")}
              className="h-7 px-2.5 text-[10.5px] ml-1"
            />
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            className="h-7 px-2 border border-[#1c1c1f] hover:border-[#52525b] inline-flex items-center gap-1.5 font-mono text-[10px] text-[#71717a] hover:text-[#f4f4f5] cursor-pointer"
          >
            <span className="hidden sm:inline">Command</span>
            <Keycap active={pressedKey === "⌘K"}>⌘K</Keycap>
          </button>
          <button
            type="button"
            onClick={() => setActiveModal("shortcuts")}
            className="h-7 px-2 border border-[#1c1c1f] hover:border-[#52525b] font-mono text-[10px] text-[#71717a] hover:text-[#f4f4f5] cursor-pointer"
            title="Keyboard Shortcuts (⌘/)"
          >
            ⌘/
          </button>
        </div>
      </header>

      {/* Sidebar & main content sit cleanly beneath the full-width titlebar */}
      <div className="flex-1 min-h-0 min-w-0 w-full max-w-full flex overflow-hidden">
        <Sidebar />

        <main
          ref={mainRef}
          className={`flex-1 min-h-0 h-full min-w-0 w-full max-w-full flex flex-col overflow-x-hidden bg-black ${
            isOverview
              ? "overflow-hidden overflow-y-hidden"
              : "siren-scroll siren-scroll-stable overflow-y-scroll"
          }`}
        >
          {error && (
            <div
              role="alert"
              className="shrink-0 px-6 py-2.5 border-b border-[#dc2626]/40 bg-black flex items-center justify-between gap-3 font-mono text-[11px] text-[#f4f4f5]"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <span className="w-1.5 h-1.5 rounded-full bg-[#dc2626] shrink-0" />
                <span className="truncate">{error}</span>
              </span>
              <button
                type="button"
                onClick={clearError}
                className="text-[#71717a] hover:text-[#f4f4f5] cursor-pointer"
                aria-label="Dismiss error"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.6} />
              </button>
            </div>
          )}

          {showLowBatteryBanner && (
            <div
              role="status"
              className="shrink-0 px-6 py-2 border-b border-[#3f2a0f] bg-[#0a0702] flex items-center justify-between gap-3 font-mono text-[10.5px] text-[#d4d4d8]"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <span className="w-1.5 h-1.5 bg-[#f59e0b] shrink-0" />
                <span className="truncate tabular-nums">
                  Low battery — {batteryPercent}% remaining (~{lowEstimate}). Charge your{" "}
                  {device?.name ?? "headset"} soon.
                </span>
              </span>
              <button
                type="button"
                onClick={() => setDismissedLowTier(lowTier)}
                className="text-[#71717a] hover:text-[#f4f4f5] cursor-pointer shrink-0"
                aria-label="Dismiss low battery warning"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.6} />
              </button>
            </div>
          )}

          <div
            className={`w-full max-w-full min-w-0 flex-1 overflow-x-hidden ${
              isOverview ? "h-full min-h-0 overflow-hidden" : ""
            }`}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={TAB_TRANSITION}
                className={`w-full max-w-full min-w-0 overflow-x-hidden ${
                  isOverview ? "h-full min-h-0 overflow-hidden" : "min-h-full"
                }`}
              >
                {activeTab === "overview" && <OverviewTab />}
                {activeTab === "equalizer" && <EqualizerTab />}
                {activeTab === "ambient" && <AmbientTab />}
                {activeTab === "presets" && <PresetsTab />}
                {activeTab === "devices" && <DevicesTab />}
                {activeTab === "diagnostics" && <DiagnosticsTab />}
                {activeTab === "settings" && <SettingsTab />}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>

      {/* Slim monospace status & shortcut strip (left sidebar is the single nav source) */}
      <footer className="h-9 shrink-0 border-t border-[#1c1c1f] bg-black px-5 flex items-center justify-between gap-4 font-mono text-[10px] tabular-nums">
        <div className="flex items-center gap-2 text-[#a1a1aa] min-w-0 truncate">
          <span
            className="w-1.5 h-1.5 shrink-0"
            style={{ backgroundColor: isConnected ? "#f4f4f5" : "#3f3f46" }}
          />
          <span className="truncate">
            {isConnected
              ? `${codecDisplay} · ${device?.model ?? "—"} · FW ${fwDisplay}${
                  ch6Status && ch6Status.label !== "Connected"
                    ? ` · ${ch6Status.label.toUpperCase()}`
                    : telemetryStale
                      ? " · STALE"
                      : ""
                }${canMutate && isEqBypassed ? " · BYPASSED" : ""}`
              : `OFFLINE · ${device?.model ?? "—"} · FW ${fwDisplay}`}
          </span>
        </div>

        <div className="hidden sm:flex items-center gap-3 text-[#52525b] shrink-0">
          <span>⌘K Commands</span>
          {canMutate ? (
            <>
              <span className="text-[#27272a]">·</span>
              <span>⌘⇧A ANC</span>
              <span className="text-[#27272a]">·</span>
              <span>⌘B Bypass</span>
            </>
          ) : (
            <>
              <span className="text-[#27272a]">·</span>
              <span>Read-only</span>
            </>
          )}
        </div>
      </footer>

      {batteryToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-5 bottom-12 z-40 max-w-[380px] px-4 py-3 border border-[#3f2a0f] bg-[#0a0a0c] flex items-start justify-between gap-3 font-mono text-[10.5px] text-[#f4f4f5]"
        >
          <span className="inline-flex items-start gap-2 min-w-0">
            <span className="w-1.5 h-1.5 mt-1.5 bg-[#f59e0b] shrink-0" />
            <span className="leading-relaxed tabular-nums">{batteryToast}</span>
          </span>
          <button
            type="button"
            onClick={() => setBatteryToast(null)}
            className="text-[#71717a] hover:text-[#f4f4f5] cursor-pointer shrink-0"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.6} />
          </button>
        </div>
      )}
    </div>
  );
}

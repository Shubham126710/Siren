import { PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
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
import type { HubTab } from "../types/audio";

const TAB_META: Record<HubTab, { index: string; label: string }> = {
  overview: { index: "01", label: "Overview" },
  equalizer: { index: "02", label: "Equalizer" },
  ambient: { index: "03", label: "Ambient Sound" },
  presets: { index: "04", label: "Presets" },
  devices: { index: "05", label: "Devices" },
  diagnostics: { index: "06", label: "Diagnostics" },
  settings: { index: "07", label: "Settings" },
};

export function HubPage() {
  const {
    activeTab,
    error,
    clearError,
    device,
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
      <div className="flex-1 min-h-0 min-w-0 flex overflow-hidden">
        <Sidebar />

        <main className="siren-scroll siren-scroll-stable flex-1 min-w-0 overflow-x-hidden overflow-y-auto bg-black">
          {error && (
            <div
              role="alert"
              className="px-6 py-2.5 border-b border-[#dc2626]/40 bg-black flex items-center justify-between gap-3 font-mono text-[11px] text-[#f4f4f5]"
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

          <div key={activeTab} className="siren-view-enter w-full min-w-0 min-h-full">
            {activeTab === "overview" && <OverviewTab />}
            {activeTab === "equalizer" && <EqualizerTab />}
            {activeTab === "ambient" && <AmbientTab />}
            {activeTab === "presets" && <PresetsTab />}
            {activeTab === "devices" && <DevicesTab />}
            {activeTab === "diagnostics" && <DiagnosticsTab />}
            {activeTab === "settings" && <SettingsTab />}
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
              ? `LDAC 96kHz · ${device?.model ?? "—"} · FW ${device?.firmware ?? "—"}${
                  isEqBypassed ? " · BYPASSED" : ""
                }`
              : `OFFLINE · ${device?.model ?? "—"} · FW ${device?.firmware ?? "—"}`}
          </span>
        </div>

        <div className="hidden sm:flex items-center gap-3 text-[#52525b] shrink-0">
          <span>⌘K Commands</span>
          <span className="text-[#27272a]">·</span>
          <span>⌘⇧A ANC</span>
          <span className="text-[#27272a]">·</span>
          <span>⌘B Bypass</span>
        </div>
      </footer>
    </div>
  );
}

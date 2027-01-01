import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Keycap } from "./MacActionButton";
import { useApp } from "../context/AppContext";
import { useAuth } from "../context/AuthContext";
import { getDeviceCapabilities, supportsMutatingControls } from "../lib/deviceCapabilities";
import { nudgeSystemVolume, toggleSystemMute } from "../lib/systemVolume";
import { MODAL_SPRING } from "../lib/motion";
import { DEFAULT_EQ } from "../types/audio";

interface CommandItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  action: () => void;
}

export function CommandPalette() {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    device,
    setActiveTab,
    navigate,
    cycleAncMode,
    toggleBypassEq,
    toggleConnection,
    switchDevice,
    openFindMyDevice,
    commitEq,
    cycleStage,
    toggleParticleStage,
    toggleWebglPaused,
    setActiveModal,
    exportProfile,
    replayOnboarding,
    signOut,
    quitSiren,
  } = useApp();
  const { signOut: authSignOut } = useAuth();

  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);

  const canMutate = supportsMutatingControls(
    getDeviceCapabilities(device?.model).supportStatus,
  );

  const items = useMemo<CommandItem[]>(
    () => [
      { id: "nav-overview", group: "View", label: "Overview", hint: "⌘1", action: () => { navigate("app"); setActiveTab("overview"); } },
      { id: "nav-device", group: "View", label: "Device", action: () => { navigate("app"); setActiveTab("devices"); } },
      { id: "nav-eq", group: "View", label: "EQ", hint: "⌘2", action: () => { navigate("app"); setActiveTab("equalizer"); } },
      { id: "nav-ambient", group: "View", label: "Isolation", hint: "⌘3", action: () => { navigate("app"); setActiveTab("ambient"); } },
      { id: "nav-presets", group: "View", label: "Profiles", hint: "⌘4", action: () => { navigate("app"); setActiveTab("presets"); } },
      { id: "nav-diag", group: "View", label: "Diagnostics", hint: "⌘5", action: () => { navigate("app"); setActiveModal("diagnostics"); } },
      { id: "nav-settings", group: "View", label: "Settings", hint: "⌘,", action: () => { navigate("app"); setActiveTab("settings"); } },
      ...(canMutate
        ? [
            { id: "audio-anc", group: "Audio", label: "Cycle ANC / Transparency / Normal", hint: "⌘⇧A", action: () => void cycleAncMode() },
            { id: "audio-bypass", group: "Audio", label: "Toggle Bypass EQ", hint: "⌘B", action: () => void toggleBypassEq() },
            { id: "audio-flat", group: "Audio", label: "Reset EQ to Flat", hint: "⌘0", action: () => void commitEq([...DEFAULT_EQ]) },
          ]
        : []),
      { id: "audio-conn", group: "Audio", label: "Connect / Disconnect Headphone", hint: "⌘N", action: () => void toggleConnection() },
      { id: "audio-vol-up", group: "Audio", label: "Volume Up (+5%)", action: () => { void nudgeSystemVolume(5).finally(() => window.dispatchEvent(new Event("siren:volume-changed"))); } },
      { id: "audio-vol-down", group: "Audio", label: "Volume Down (-5%)", action: () => { void nudgeSystemVolume(-5).finally(() => window.dispatchEvent(new Event("siren:volume-changed"))); } },
      { id: "audio-mute", group: "Audio", label: "Mute / Unmute System Audio", hint: "⌘M", action: () => { void toggleSystemMute().finally(() => window.dispatchEvent(new Event("siren:volume-changed"))); } },
      { id: "dev-q45", group: "Device", label: "Switch to Soundcore Space Q45", action: () => void switchDevice("space-q45") },
      { id: "dev-lib4", group: "Device", label: "Switch to Soundcore Liberty 4 NC", action: () => void switchDevice("liberty-4-nc") },
      { id: "dev-q30", group: "Device", label: "Switch to Soundcore Life Q30", action: () => void switchDevice("life-q30") },
      { id: "dev-q20i", group: "Device", label: "Switch to Soundcore Q20i", action: () => void switchDevice("q20i") },
      { id: "dev-t310", group: "Device", label: "Switch to realme Buds T310", action: () => void switchDevice("realme-t310") },
      { id: "dev-find-my", group: "Device", label: "Find My Device (Last Seen & Locate)", action: () => openFindMyDevice() },
      { id: "agent-cycle", group: "Stage", label: "Cycle Acoustic Stage", action: () => cycleStage() },
      { id: "agent-stage", group: "Stage", label: "Toggle Particle Stage", hint: "⌘P", action: () => toggleParticleStage() },
      { id: "agent-pause", group: "Stage", label: "Pause / Resume WebGL", action: () => toggleWebglPaused() },
      { id: "prof-export", group: "Profiles", label: "Export Profile JSON", action: () => exportProfile() },
      { id: "docs-shortcuts", group: "Docs", label: "Keyboard Shortcuts", hint: "⌘/", action: () => setActiveModal("shortcuts") },
      { id: "docs-diag", group: "Docs", label: "Adapter Diagnostics", action: () => setActiveModal("diagnostics") },
      { id: "docs-codec", group: "Docs", label: "Sample Rate & Codec Info", action: () => setActiveModal("codec") },
      { id: "sys-onboarding", group: "Session", label: "Replay Onboarding", action: () => replayOnboarding() },
      { id: "sys-signout", group: "Session", label: "Sign Out / Log Off", action: () => { void authSignOut().finally(() => signOut()); } },
      { id: "sys-quit", group: "App", label: "Quit Siren", hint: "⌘Q", action: () => void quitSiren() },
    ],
    [
      authSignOut,
      canMutate,
      commitEq,
      cycleAncMode,
      cycleStage,
      exportProfile,
      navigate,
      openFindMyDevice,
      replayOnboarding,
      quitSiren,
      setActiveModal,
      setActiveTab,
      signOut,
      switchDevice,
      toggleBypassEq,
      toggleConnection,
      toggleParticleStage,
      toggleWebglPaused,
    ],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q),
    );
  }, [items, query]);

  useEffect(() => {
    setCursor(0);
  }, [query, commandPaletteOpen]);

  const runItem = (item?: CommandItem) => {
    if (!item) return;
    setCommandPaletteOpen(false);
    setQuery("");
    item.action();
  };

  return (
    <AnimatePresence>
      {commandPaletteOpen && (
        <motion.div
          key="palette-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-50 bg-black/85 flex items-start justify-center pt-[12vh] px-4"
          onClick={() => setCommandPaletteOpen(false)}
        >
          <motion.div
            key="palette-dialog"
            role="dialog"
            aria-label="Quick Command Palette"
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.97 }}
            transition={MODAL_SPRING}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[540px] bg-black border border-[#2e2e33] flex flex-col"
          >
        <div className="h-11 px-4 border-b border-[#1c1c1f] flex items-center gap-3">
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a]">
            ⌘K
          </span>
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setCursor((c) => Math.min(filtered.length - 1, c + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setCursor((c) => Math.max(0, c - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                runItem(filtered[cursor]);
              } else if (e.key === "Escape") {
                e.preventDefault();
                setCommandPaletteOpen(false);
              }
            }}
            placeholder="Jump to view, toggle audio, switch device…"
            className="flex-1 bg-transparent text-[13px] text-[#f4f4f5] placeholder:text-[#52525b] focus:outline-none"
          />
          <Keycap>esc</Keycap>
        </div>

        <div className="siren-scroll max-h-[300px] overflow-y-auto divide-y divide-[#141417]">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center font-mono text-[11px] text-[#52525b]">
              No matching commands.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const active = idx === cursor;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setCursor(idx)}
                  onClick={() => runItem(item)}
                  className={`w-full px-4 py-2.5 flex items-center justify-between text-left transition-colors cursor-pointer ${
                    active ? "bg-[#0e0e11] text-[#f4f4f5]" : "text-[#a1a1aa]"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-16 font-mono text-[9.5px] uppercase tracking-[0.08em] text-[#52525b] shrink-0">
                      {item.group}
                    </span>
                    <span className="text-[12.5px] truncate">{item.label}</span>
                  </div>
                  {item.hint && <Keycap>{item.hint}</Keycap>}
                </button>
              );
            })
          )}
        </div>

        <div className="h-8 px-4 border-t border-[#1c1c1f] flex items-center justify-between font-mono text-[9.5px] text-[#52525b]">
          <span>↑↓ Navigate</span>
          <span>⏎ Execute</span>
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

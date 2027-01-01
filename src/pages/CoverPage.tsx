import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { openUrl } from "@tauri-apps/plugin-opener";
import { AnimatePresence, motion } from "motion/react";
import { Maximize2, Minimize2, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { AmbientConstellation } from "../components/AmbientConstellation";
import { Keycap, MacActionButton } from "../components/MacActionButton";
import { ParticleAgent } from "../components/ParticleAgent";
import { SirenLogo } from "../components/SirenLogo";
import { useApp } from "../context/AppContext";
import { useAuth } from "../context/AuthContext";
import {
  COVER_SECTIONS,
  getCoverSectionById,
  type CoverSectionId,
} from "../data/sirenStages";
import {
  isTauriRuntime,
  listPairedAudioDevices,
  type PairedAudioDevice,
} from "../lib/audioBridge";
import { DEVICE_CAPABILITIES, getDeviceCapabilities } from "../lib/deviceCapabilities";
import { INDICATOR_SPRING, TAB_TRANSITION } from "../lib/motion";
import { uiAudio } from "../lib/uiAudio";
import { APP_VERSION } from "../lib/version";

export function CoverPage() {
  const {
    navigate,
    setActiveTab,
    continueAsGuest,
    completeOnboarding,
    device,
    telemetryCodec,
    selectedDeviceId,
    activeStageId,
    setActiveStageId,
    showParticleStage,
    webglPaused,
    toggleWebglPaused,
    commandPaletteOpen,
    setCommandPaletteOpen,
    activeModal,
    pressedKey,
    flashKey,
  } = useApp();
  const { enterGuestMode, isAuthenticated, isLoading } = useAuth();

  const activeCaps = getDeviceCapabilities(
    device?.model ?? (selectedDeviceId === "realme-t310" ? "T310" : undefined),
  );
  const vendorLabel =
    activeCaps.vendorLabel !== "MULTI-VENDOR AUDIO"
      ? activeCaps.vendorLabel
      : selectedDeviceId === "realme-t310"
        ? "REALME"
        : device === null
          ? "MULTI-VENDOR AUDIO"
          : "MULTI-VENDOR AUDIO";
  const heroSubtitle =
    vendorLabel === "SOUNDCORE"
      ? "Precision acoustic control for desktop."
      : "Multi-vendor audio hub for desktop.";

  const [coverSectionId, setCoverSectionId] = useState<CoverSectionId>(() =>
    COVER_SECTIONS.some((s) => s.id === activeStageId)
      ? (activeStageId as CoverSectionId)
      : "spatial",
  );
  const section = getCoverSectionById(coverSectionId);
  const sectionIndex = COVER_SECTIONS.findIndex((item) => item.id === section.id);
  const [ambientSoundOn, setAmbientSoundOn] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pairedPreview, setPairedPreview] = useState<PairedAudioDevice[]>([]);

  // Populate 02 Devices from live runtime/OS paired audio state, plus known
  // registered models honestly tagged as "Not paired" when absent from OS pairing.
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    const pollPaired = () => {
      void listPairedAudioDevices()
        .then((list) => {
          if (!active) return;
          const audio = list.filter((d) => {
            const hay = `${d.name} ${d.model}`.toLowerCase();
            return (
              d.isSoundcore ||
              d.vendor === "soundcore" ||
              d.vendor === "realme" ||
              hay.includes("realme") ||
              hay.includes("soundcore") ||
              hay.includes("buds") ||
              hay.includes("q20") ||
              hay.includes("q30") ||
              hay.includes("q45") ||
              hay.includes("t310")
            );
          });
          setPairedPreview(audio);
        })
        .catch(() => {
          if (active) setPairedPreview([]);
        });
    };
    pollPaired();
    const timer = window.setInterval(pollPaired, 4000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [device?.name, device?.isConnected]);

  const previewRows = (() => {
    const rows: {
      key: string;
      name: string;
      model: string;
      meta: string;
      live: boolean;
      paired: boolean;
    }[] = [];
    const seen = new Set<string>();
    const markSeen = (name: string, model: string) => {
      seen.add(name.trim().toLowerCase());
      if (model.trim()) seen.add(model.trim().toLowerCase());
    };
    const isSeen = (name: string, model: string) =>
      seen.has(name.trim().toLowerCase()) ||
      (model.trim() !== "" && seen.has(model.trim().toLowerCase()));

    if (device?.name) {
      const codecPart = telemetryCodec
        ? telemetryCodec.split("·")[0]?.trim()
        : "";
      const meta = device.isConnected
        ? `${device.model} · Connected${codecPart && !codecPart.toLowerCase().includes("idle") && !codecPart.toLowerCase().includes("offline") ? ` · ${codecPart}` : ""}`
        : `${device.model} · Paired · Offline`;
      rows.push({
        key: `active-${device.model}-${device.name}`,
        name: device.name,
        model: device.model,
        meta,
        live: device.isConnected,
        paired: true,
      });
      markSeen(device.name, device.model);
    }

    const sortedPaired = [...pairedPreview].sort(
      (a, b) => Number(b.isConnected) - Number(a.isConnected),
    );
    for (const p of sortedPaired) {
      if (isSeen(p.name, p.model)) continue;
      rows.push({
        key: p.address,
        name: p.name,
        model: p.model,
        meta: `${p.model} · ${p.isConnected ? "Connected" : "Paired · Offline"}`,
        live: p.isConnected,
        paired: true,
      });
      markSeen(p.name, p.model);
    }

    // Ensure Siren's primary supported models (A3004 Q20i, T310 realme Buds T310)
    // remain honestly represented as "Not paired" when absent from OS pairing.
    for (const modelId of ["A3004", "T310"] as const) {
      const cap = DEVICE_CAPABILITIES[modelId];
      if (!cap || isSeen(cap.displayName, cap.modelId)) continue;
      rows.push({
        key: `known-${cap.modelId}`,
        name: cap.displayName,
        model: cap.modelId,
        meta: `${cap.modelId} · Not paired`,
        live: false,
        paired: false,
      });
      markSeen(cap.displayName, cap.modelId);
    }

    return rows;
  })();

  const openExternalUrl = async (url: string) => {
    uiAudio.playTick();
    if (isTauriRuntime()) {
      try {
        await openUrl(url);
        return;
      } catch {
        // Fallback outside Tauri or if opener fails
      }
    }
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const selectCoverSection = (id: CoverSectionId) => {
    setCoverSectionId(id);
    if (id === "spatial") setActiveStageId("spatial");
    else if (id === "devices") setActiveStageId("connect");
    else if (id === "dsp") setActiveStageId("eq");
    else setActiveStageId("codec");
  };

  const openHubDevices = () => {
    completeOnboarding("Studio Reference");
    setActiveTab("devices");
  };

  const openHubDsp = () => {
    completeOnboarding("Studio Reference");
    setActiveTab("equalizer");
  };

  // Fade ambient soundscape cleanly when unmounting CoverPage (e.g. entering Auth / Hub),
  // while leaving global tactile UI sounds active across the rest of the app.
  useEffect(() => {
    return () => {
      uiAudio.fadeOutAmbient();
    };
  }, []);

  const handleToggleAmbientSound = () => {
    const next = !ambientSoundOn;
    // Call resume() / ramp synchronously inside the click handler for WKWebView autoplay rules.
    const started = uiAudio.setAmbientEnabled(next);
    setAmbientSoundOn(next ? started : false);
  };

  const handlePrimaryAction = () => {
    if (isLoading) return;
    if (isAuthenticated) {
      setActiveTab("overview");
      navigate("app");
    } else {
      navigate("auth");
    }
  };

  // Return -> Get Started / Open Hub, Left/Right or 1–4 -> switch cover section & particle state
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (commandPaletteOpen || activeModal) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      if (event.key === "Enter") {
        event.preventDefault();
        if (isLoading) return;
        flashKey("⏎");
        handlePrimaryAction();
      } else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        const delta = event.key === "ArrowRight" ? 1 : -1;
        const next =
          COVER_SECTIONS[(sectionIndex + delta + COVER_SECTIONS.length) % COVER_SECTIONS.length];
        flashKey(event.key === "ArrowRight" ? "→" : "←");
        selectCoverSection(next.id);
      } else if (["1", "2", "3", "4"].includes(event.key)) {
        event.preventDefault();
        const next = COVER_SECTIONS[Number(event.key) - 1];
        if (next) {
          flashKey(event.key);
          selectCoverSection(next.id);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeModal,
    commandPaletteOpen,
    flashKey,
    isAuthenticated,
    isLoading,
    navigate,
    sectionIndex,
    setActiveTab,
  ]);

  const toggleFullscreen = async () => {
    try {
      const win = getCurrentWindow();
      const next = !(await win.isFullscreen());
      await win.setFullscreen(next);
      setIsFullscreen(next);
    } catch {
      setIsFullscreen((prev) => !prev);
    }
  };

  return (
    <div className="h-full w-full max-w-full flex flex-col bg-black text-[#f4f4f5] overflow-hidden">
      <header
        data-tauri-drag-region
        className="h-12 shrink-0 px-5 pl-[88px] flex items-center justify-between border-b border-[#1c1c1f]"
      >
        <div className="flex items-center gap-3">
          <div className="inline-flex items-center gap-2">
            <SirenLogo size={20} priority />
            <span className="text-[13px] font-medium tracking-[-0.01em] text-[#f4f4f5]">
              Siren
            </span>
          </div>
          <span className="h-3 w-px bg-[#1c1c1f]" aria-hidden="true" />
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a] tabular-nums">
            {section.index} · {section.label}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            className="h-7 px-2 border border-[#1c1c1f] hover:border-[#52525b] inline-flex items-center gap-1.5 font-mono text-[10px] text-[#71717a] hover:text-[#f4f4f5] transition-colors cursor-pointer"
          >
            <span>Commands</span>
            <Keycap active={pressedKey === "⌘K"}>⌘K</Keycap>
          </button>

          <button
            type="button"
            onClick={toggleWebglPaused}
            title={webglPaused ? "Resume WebGL" : "Pause WebGL"}
            aria-label={webglPaused ? "Resume WebGL" : "Pause WebGL"}
            className="w-7 h-7 flex items-center justify-center text-[#71717a] hover:text-[#f4f4f5] border border-transparent hover:border-[#1c1c1f] transition-colors cursor-pointer"
          >
            {webglPaused ? (
              <Play className="w-3.5 h-3.5" strokeWidth={1.6} />
            ) : (
              <Pause className="w-3.5 h-3.5" strokeWidth={1.6} />
            )}
          </button>

          <button
            type="button"
            onClick={handleToggleAmbientSound}
            aria-pressed={ambientSoundOn}
            title={ambientSoundOn ? "Ambient Sound: On" : "Ambient Sound: Off"}
            aria-label={ambientSoundOn ? "Ambient Sound: On" : "Ambient Sound: Off"}
            className={`w-7 h-7 flex items-center justify-center border transition-colors cursor-pointer ${
              ambientSoundOn
                ? "text-[#f4f4f5] border-[#3f3f46] bg-[#0a0a0c]"
                : "text-[#52525b] border-transparent hover:text-[#f4f4f5] hover:border-[#1c1c1f]"
            }`}
          >
            {ambientSoundOn ? (
              <Volume2 className="w-3.5 h-3.5" strokeWidth={1.6} />
            ) : (
              <VolumeX className="w-3.5 h-3.5" strokeWidth={1.6} />
            )}
          </button>

          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            title={isFullscreen ? "Exit fullscreen" : "Focus stage (⌘⌃F)"}
            aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
            className="w-7 h-7 flex items-center justify-center text-[#71717a] hover:text-[#f4f4f5] border border-transparent hover:border-[#1c1c1f] transition-colors cursor-pointer"
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" strokeWidth={1.6} />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" strokeWidth={1.6} />
            )}
          </button>
        </div>
      </header>

      <main className="relative flex-1 min-h-0 flex flex-col items-center justify-center bg-black overflow-hidden">
        {/* Ambient monochrome constellation visible across left/right flanks above #000000 */}
        <AmbientConstellation
          paused={webglPaused}
          section={section.id}
          className="pointer-events-none absolute inset-0 z-[1]"
        />

        {/* Layered depth hero stage: oversized white SIREN wordmark behind transparent WebGL bust */}
        <div className="relative z-10 w-full flex-1 min-h-0 max-h-[440px] flex items-center justify-center overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none select-none absolute inset-0 z-0 flex items-center justify-center px-4 sm:px-8"
          >
            <span className="-translate-y-10 font-display font-black uppercase leading-[0.84] tracking-[0.05em] pl-[0.05em] text-[clamp(4.8rem,25.5vw,26rem)] whitespace-nowrap text-white">
              SIREN
            </span>
          </div>

          {showParticleStage ? (
            <ParticleAgent
              state={section.shaderState}
              paused={webglPaused}
              followCursor={section.id === "spatial"}
              occludeBackdrop
              className="relative z-10 h-full w-full translate-y-7"
            />
          ) : (
            <div className="relative z-10 h-full w-full flex items-center justify-center">
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#71717a] bg-black px-3 py-1 border border-[#1c1c1f]">
                Stage hidden · Press ⌘P to restore
              </span>
            </div>
          )}
        </div>

        <div className="relative z-20 w-full max-w-[680px] shrink-0 px-6 pb-8 pt-3 flex flex-col items-center text-center">
          <div className="w-full h-[64px] min-h-[64px] max-h-[64px] overflow-hidden flex items-center justify-center">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={section.id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={TAB_TRANSITION}
                className="w-full h-full flex flex-col items-center justify-center"
              >
                {section.id === "spatial" && (
                  <>
                    <p className="text-[14.5px] font-normal text-[#d4d4d8] tracking-[-0.01em] leading-snug">
                      {heroSubtitle}
                    </p>
                    <p className="mt-2 font-mono text-[10.5px] uppercase tracking-[0.16em] text-[#8f8f96] tabular-nums">
                      MACOS · {vendorLabel} · V{APP_VERSION.toUpperCase()}
                    </p>
                  </>
                )}

                {section.id === "devices" && (
                  <div className="w-full max-w-[580px] h-[60px] border border-[#1c1c1f] bg-[#050506] px-4 flex items-center justify-between gap-4 text-left overflow-hidden">
                    <div className="min-w-0 max-h-[46px] overflow-y-auto siren-scroll font-mono text-[10px] space-y-1 pr-1">
                      {previewRows.length === 0 ? (
                        <>
                          <div className="text-[#f4f4f5] truncate">
                            No paired audio transport cached yet
                          </div>
                          <div className="text-[#52525b] truncate">
                            Open Hub to discover live Bluetooth hardware
                          </div>
                        </>
                      ) : (
                        previewRows.map((row) => (
                          <div
                            key={row.key}
                            className="flex items-center gap-1.5 min-w-0 truncate leading-tight"
                          >
                            <span
                              className="w-1.5 h-1.5 shrink-0"
                              style={{
                                backgroundColor: row.live
                                  ? "#f4f4f5"
                                  : row.paired
                                    ? "#52525b"
                                    : "#27272a",
                              }}
                            />
                            <span
                              className={
                                row.live
                                  ? "text-[#f4f4f5] truncate"
                                  : row.paired
                                    ? "text-[#a1a1aa] truncate"
                                    : "text-[#71717a] truncate"
                              }
                            >
                              {row.name}
                            </span>
                            <span className="text-[#52525b] truncate">
                              · {row.meta}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={openHubDevices}
                      className="h-7 px-2.5 border border-[#27272a] hover:border-[#f4f4f5] font-mono text-[9.5px] uppercase tracking-[0.06em] text-[#f4f4f5] shrink-0 cursor-pointer"
                    >
                      Open Hub
                    </button>
                  </div>
                )}

                {section.id === "dsp" && (
                  <div className="w-full max-w-[580px] h-[60px] border border-[#1c1c1f] bg-[#050506] px-4 flex items-center justify-between gap-4 text-left overflow-hidden">
                    <div className="min-w-0 font-mono text-[10px] space-y-1">
                      <div className="text-[#f4f4f5] uppercase tracking-[0.08em] truncate">
                        Host DSP &amp; Config Export
                      </div>
                      <div className="text-[#a1a1aa] truncate">
                        Equalizer APO (Windows) · BlackHole 2ch + AU Lab (macOS)
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={openHubDsp}
                      className="h-7 px-2.5 border border-[#27272a] hover:border-[#f4f4f5] font-mono text-[9.5px] uppercase tracking-[0.06em] text-[#f4f4f5] shrink-0 cursor-pointer"
                    >
                      Open DSP
                    </button>
                  </div>
                )}

                {section.id === "about" && (
                  <div className="w-full max-w-[580px] h-[60px] border border-[#1c1c1f] bg-[#050506] px-4 flex items-center justify-between gap-4 text-left font-mono text-[10px] overflow-hidden">
                    <div className="min-w-0 space-y-1">
                      <div className="text-[#f4f4f5] truncate">
                        Shubham Upadhyay{" "}
                        <span className="text-[#71717a]">· Siren v{APP_VERSION}</span>
                      </div>
                      <div className="text-[#71717a] truncate">
                        ⌘K Commands · ← → Switch · Tauri v2 + Rust
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void openExternalUrl("https://shubham-upadhyay.vercel.app/")}
                        className="h-7 px-2.5 border border-[#27272a] hover:border-[#f4f4f5] inline-flex items-center text-[9.5px] uppercase tracking-[0.06em] text-[#d4d4d8] hover:text-[#f4f4f5] shrink-0 cursor-pointer"
                      >
                        Portfolio
                      </button>
                      <button
                        type="button"
                        onClick={() => void openExternalUrl("https://github.com/Shubham126710/Siren")}
                        className="h-7 px-2.5 border border-[#27272a] hover:border-[#f4f4f5] inline-flex items-center text-[9.5px] uppercase tracking-[0.06em] text-[#d4d4d8] hover:text-[#f4f4f5] shrink-0 cursor-pointer"
                      >
                        GitHub
                      </button>
                    </div>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <MacActionButton
              label={
                isLoading
                  ? "Checking…"
                  : isAuthenticated
                    ? "Open Hub"
                    : "Get Started"
              }
              keycap={isLoading ? undefined : "⏎"}
              disabled={isLoading}
              variant="primary"
              keyActive={pressedKey === "⏎"}
              className="h-9 px-4"
              onClick={handlePrimaryAction}
            />

            {!isAuthenticated && (
              <MacActionButton
                label="Explore as Guest"
                disabled={isLoading}
                className="h-9 px-4"
                onClick={() => {
                  enterGuestMode();
                  continueAsGuest();
                }}
              />
            )}
          </div>
        </div>
      </main>

      {/* Purposeful 4-section cover navigation rail */}
      <footer className="h-11 shrink-0 border-t border-[#1c1c1f] bg-black px-4 overflow-x-auto siren-scroll">
        <nav
          aria-label="Siren cover sections"
          className="h-full flex items-center justify-center gap-1 min-w-max mx-auto"
        >
          {COVER_SECTIONS.map((item, idx) => {
            const active = item.id === section.id;
            return (
              <div key={item.id} className="flex items-center gap-1">
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    uiAudio.playTick();
                    selectCoverSection(item.id);
                  }}
                  className={`relative h-7 px-2.5 flex items-center gap-1.5 font-mono text-[10.5px] tracking-[0.04em] border transition-colors cursor-pointer ${
                    active
                      ? "text-[#f4f4f5] border-transparent"
                      : "text-[#52525b] border-transparent hover:text-[#a1a1aa]"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="cover-section-indicator"
                      transition={INDICATOR_SPRING}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 border border-[#f4f4f5]"
                    />
                  )}
                  <span
                    className={`text-[9.5px] tabular-nums ${
                      active ? "text-[#a1a1aa]" : "text-[#3f3f46]"
                    }`}
                  >
                    {item.index}
                  </span>
                  <span>{item.label}</span>
                </button>
                {idx < COVER_SECTIONS.length - 1 && (
                  <span aria-hidden="true" className="text-[#27272a] font-mono text-[10px]">
                    →
                  </span>
                )}
              </div>
            );
          })}
          <span className="ml-3 flex items-center gap-1">
            <Keycap active={pressedKey === "←"}>←</Keycap>
            <Keycap active={pressedKey === "→"}>→</Keycap>
            <Keycap>1–4</Keycap>
          </span>
        </nav>
      </footer>
    </div>
  );
}

import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Maximize2, Minimize2, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { AmbientConstellation } from "../components/AmbientConstellation";
import { Keycap, MacActionButton } from "../components/MacActionButton";
import { ParticleAgent } from "../components/ParticleAgent";
import { SirenLogo } from "../components/SirenLogo";
import { useApp } from "../context/AppContext";
import { getStageById, SIREN_STAGES } from "../data/sirenStages";
import { getDeviceCapabilities } from "../lib/deviceCapabilities";
import { uiAudio } from "../lib/uiAudio";
import { APP_VERSION } from "../lib/version";

export function CoverPage() {
  const {
    navigate,
    continueAsGuest,
    device,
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

  const stage = getStageById(activeStageId);
  const stageIndex = SIREN_STAGES.findIndex((item) => item.id === stage.id);
  const [ambientSoundOn, setAmbientSoundOn] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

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

  // Return -> Get Started, Left/Right or 1–7 -> switch Siren acoustic stage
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
        flashKey("⏎");
        navigate("auth");
      } else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        const delta = event.key === "ArrowRight" ? 1 : -1;
        const next =
          SIREN_STAGES[(stageIndex + delta + SIREN_STAGES.length) % SIREN_STAGES.length];
        flashKey(event.key === "ArrowRight" ? "→" : "←");
        setActiveStageId(next.id);
      } else if (["1", "2", "3", "4", "5", "6", "7"].includes(event.key)) {
        event.preventDefault();
        const next = SIREN_STAGES[Number(event.key) - 1];
        if (next) {
          flashKey(event.key);
          setActiveStageId(next.id);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeModal,
    commandPaletteOpen,
    flashKey,
    navigate,
    setActiveStageId,
    stageIndex,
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
            {stage.index} · {stage.label}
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
              state={stage.shaderState}
              paused={webglPaused}
              followCursor={stage.id === "connect"}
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
          <p className="text-[14.5px] font-normal text-[#d4d4d8] tracking-[-0.01em] leading-snug">
            {heroSubtitle}
          </p>
          <p className="mt-2 font-mono text-[10.5px] uppercase tracking-[0.16em] text-[#8f8f96] tabular-nums">
            MACOS · {vendorLabel} · V{APP_VERSION.toUpperCase()}
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <MacActionButton
              label="Get Started"
              keycap="⏎"
              variant="primary"
              keyActive={pressedKey === "⏎"}
              className="h-9 px-4"
              onClick={() => navigate("auth")}
            />

            <MacActionButton
              label="Explore as Guest"
              className="h-9 px-4"
              onClick={continueAsGuest}
            />
          </div>
        </div>
      </main>

      {/* Siren 7-stage acoustic workflow rail */}
      <footer className="h-11 shrink-0 border-t border-[#1c1c1f] bg-black px-4 overflow-x-auto siren-scroll">
        <nav
          aria-label="Siren acoustic workflow"
          className="h-full flex items-center justify-center gap-1 min-w-max mx-auto"
        >
          {SIREN_STAGES.map((item, idx) => {
            const active = item.id === stage.id;
            return (
              <div key={item.id} className="flex items-center gap-1">
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    uiAudio.playTick();
                    setActiveStageId(item.id);
                  }}
                  className={`h-7 px-2.5 flex items-center gap-1.5 font-mono text-[10.5px] tracking-[0.04em] border transition-colors cursor-pointer ${
                    active
                      ? "text-[#f4f4f5] border-[#f4f4f5]"
                      : "text-[#52525b] border-transparent hover:text-[#a1a1aa]"
                  }`}
                >
                  <span
                    className={`text-[9.5px] tabular-nums ${
                      active ? "text-[#a1a1aa]" : "text-[#3f3f46]"
                    }`}
                  >
                    {item.index}
                  </span>
                  <span>{item.label}</span>
                </button>
                {idx < SIREN_STAGES.length - 1 && (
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
            <Keycap>1–7</Keycap>
          </span>
        </nav>
      </footer>
    </div>
  );
}

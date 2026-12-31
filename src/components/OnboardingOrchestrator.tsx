import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { EqCurveSvg } from "./EqCurveSvg";
import { HardwareRender } from "./HardwareRender";
import { Keycap, MacActionButton } from "./MacActionButton";
import { ParticleAgent } from "./ParticleAgent";
import { SirenLogo } from "./SirenLogo";
import { useApp } from "../context/AppContext";
import { SIREN_STAGES } from "../data/sirenStages";
import { MOCK_DEVICES, ONBOARDING_PROFILES } from "../lib/presets";
import type { AncMode, DeviceProfileId } from "../types/audio";

export interface OnboardingOrchestratorProps {
  onComplete: (profileLabel: string) => void;
  onSkip: () => void;
  onBack: () => void;
}

const ANC_MODES: readonly { id: AncMode; label: string; detail: string }[] = [
  { id: "noiseCanceling", label: "Noise Canceling", detail: "Active attenuation" },
  { id: "transparency", label: "Transparency", detail: "Pass-through mics" },
  { id: "normal", label: "Normal", detail: "Passive isolation" },
];

const SPATIAL_MODES = [
  { id: "off", label: "Off", detail: "Direct stereo path" },
  { id: "fixed", label: "Fixed Stage", detail: "Centered binaural width" },
  { id: "tracked", label: "Head-Tracked", detail: "Dynamic horizontal anchor" },
] as const;

/**
 * Unified 7-step OnboardingOrchestrator:
 * - Single source of truth bottom rail (01 Connect .. 07 Sync)
 * - Clean hairline progress bar + tabular counter on right panel (no duplicate stepper)
 * - Real monochrome device renders in /public/devices/*.png
 * - Non-conflicting native macOS keycaps ([esc] Prev, [⏎] Next/Launch, [←][→][1–7])
 */
export function OnboardingOrchestrator({
  onComplete,
  onSkip,
  onBack,
}: OnboardingOrchestratorProps) {
  const {
    selectedDeviceId,
    switchDevice,
    isSwitchingDevice,
    ancMode,
    changeAncMode,
    isAncUpdating,
    commitEq,
    webglPaused,
    showParticleStage,
    commandPaletteOpen,
    activeModal,
    pressedKey,
    flashKey,
  } = useApp();

  const [stageIndex, setStageIndex] = useState(0);
  const [pairedId, setPairedId] = useState<DeviceProfileId>(selectedDeviceId);
  const [hoveredDeviceId, setHoveredDeviceId] = useState<DeviceProfileId | null>(null);
  const [selectedProfileId, setSelectedProfileId] = useState(
    ONBOARDING_PROFILES[1].id,
  );
  const [spatialMode, setSpatialMode] = useState<"off" | "fixed" | "tracked">("off");
  const [isApplyingProfile, setIsApplyingProfile] = useState(false);

  const stage = SIREN_STAGES[stageIndex];
  const progressPercent = ((stageIndex + 1) / SIREN_STAGES.length) * 100;

  const previewId = hoveredDeviceId ?? pairedId;
  const previewMeta =
    MOCK_DEVICES.find((item) => item.id === previewId) ?? MOCK_DEVICES[0];
  const pairedMeta =
    MOCK_DEVICES.find((item) => item.id === pairedId) ?? MOCK_DEVICES[0];
  const chosenProfile =
    ONBOARDING_PROFILES.find((item) => item.id === selectedProfileId) ??
    ONBOARDING_PROFILES[1];

  const goToIndex = useCallback((nextIndex: number) => {
    setStageIndex(Math.max(0, Math.min(SIREN_STAGES.length - 1, nextIndex)));
  }, []);

  // Native keyboard navigation: [⏎] Next/Launch, [esc] Prev exclusively, [←][→], [1–7]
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
        if (stageIndex < SIREN_STAGES.length - 1) goToIndex(stageIndex + 1);
        else onComplete(chosenProfile.label);
      } else if (event.key === "Escape") {
        event.preventDefault();
        flashKey("esc");
        if (stageIndex > 0) goToIndex(stageIndex - 1);
        else onBack();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        flashKey("→");
        goToIndex((stageIndex + 1) % SIREN_STAGES.length);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        flashKey("←");
        goToIndex((stageIndex - 1 + SIREN_STAGES.length) % SIREN_STAGES.length);
      } else if (["1", "2", "3", "4", "5", "6", "7"].includes(event.key)) {
        event.preventDefault();
        flashKey(event.key);
        goToIndex(Number(event.key) - 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeModal,
    chosenProfile.label,
    commandPaletteOpen,
    flashKey,
    goToIndex,
    onBack,
    onComplete,
    stageIndex,
  ]);

  const handlePair = async (id: DeviceProfileId) => {
    setPairedId(id);
    await switchDevice(id);
  };

  const handleProfile = async (id: string) => {
    setSelectedProfileId(id);
    const profile = ONBOARDING_PROFILES.find((item) => item.id === id);
    if (!profile) return;
    setIsApplyingProfile(true);
    await commitEq(profile.bands);
    setIsApplyingProfile(false);
  };

  return (
    <div className="h-full w-full max-w-full flex flex-col bg-black text-[#f4f4f5] overflow-hidden">
      {/* Top header */}
      <header
        data-tauri-drag-region
        className="h-12 shrink-0 px-5 pl-[88px] flex items-center justify-between border-b border-[#1c1c1f]"
      >
        <div className="flex items-center gap-3">
          <div className="inline-flex items-center gap-2">
            <SirenLogo size={20} priority />
            <span className="text-[13px] font-medium tracking-[-0.01em]">
              Setup
            </span>
          </div>
          <span className="h-3 w-px bg-[#1c1c1f]" aria-hidden="true" />
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a] tabular-nums">
            {stage.index} / 0{SIREN_STAGES.length} · {stage.label}
          </span>
        </div>

        {/* Quiet text Skip — no conflicting [esc] keycap */}
        <button
          type="button"
          onClick={onSkip}
          className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#52525b] hover:text-[#f4f4f5] transition-colors cursor-pointer"
        >
          Skip
        </button>
      </header>

      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* Left ParticleAgent stage (single mounted instance, minimal LIVE indicator only) */}
        <section className="lg:col-span-5 min-w-0 h-full border-b lg:border-b-0 lg:border-r border-[#1c1c1f] relative bg-black flex flex-col overflow-hidden">
          <div className="absolute top-3.5 left-5 z-10 inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a]">
            <span
              className="w-1.5 h-1.5"
              style={{ backgroundColor: webglPaused ? "#3f3f46" : "#f4f4f5" }}
            />
            <span>{webglPaused ? "Paused" : "Live"}</span>
          </div>

          <div className="flex-1 min-h-0">
            {showParticleStage ? (
              <ParticleAgent
                state={stage.shaderState}
                paused={webglPaused}
                followCursor={stage.id === "connect"}
                className="relative h-full w-full"
              />
            ) : (
              <div className="h-full flex items-center justify-center font-mono text-[10px] uppercase tracking-[0.1em] text-[#52525b]">
                Stage hidden (⌘P)
              </div>
            )}
          </div>
        </section>

        {/* Right setup panel — single hairline progress bar + counter */}
        <section className="lg:col-span-7 min-w-0 h-full flex flex-col justify-between bg-black overflow-hidden">
          {/* Progress hairline bar + tabular counter */}
          <div className="shrink-0">
            <div className="h-9 px-7 flex items-center justify-between border-b border-[#1c1c1f] font-mono text-[10px] uppercase tracking-[0.12em]">
              <span className="text-[#71717a]">{stage.label}</span>
              <span className="text-[#f4f4f5] tabular-nums">
                {stage.index} / 0{SIREN_STAGES.length}
              </span>
            </div>
            <div className="h-px w-full bg-[#1c1c1f]">
              <div
                className="h-full bg-[#f4f4f5] transition-[width] duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          {/* Step body */}
          <div className="siren-scroll flex-1 min-h-0 min-w-0 overflow-x-hidden overflow-y-auto px-7 py-5">
            <AnimatePresence mode="wait">
              <motion.div
                key={stage.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.13, ease: [0.22, 1, 0.36, 1] }}
              >
                {/* 01 CONNECT */}
                {stage.id === "connect" && (
                  <div>
                    {/* Real hardware preview aligned flush to vertical center of title block */}
                    <div className="h-[152px] w-full flex items-center justify-between gap-6 border-b border-[#1c1c1f] mb-4">
                      <div className="min-w-0 flex flex-col justify-center">
                        <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#52525b]">
                          {previewMeta.model} · {previewMeta.formFactor}
                        </div>
                        <h2 className="mt-1.5 text-[24px] font-medium tracking-[-0.025em] leading-[1.15] text-[#f4f4f5] truncate">
                          {previewMeta.name}
                        </h2>
                        <p className="mt-1.5 font-mono text-[10.5px] text-[#71717a] tabular-nums">
                          FW {previewMeta.firmware} · {previewMeta.signalLabel}
                        </p>
                      </div>

                      <div className="w-[144px] h-[132px] shrink-0 bg-black flex items-center justify-center">
                        <HardwareRender
                          deviceId={previewMeta.id}
                          name={previewMeta.name}
                          formFactor={previewMeta.formFactor}
                          className="w-full h-full"
                        />
                      </div>
                    </div>

                    <div className="mb-2 flex items-center justify-between">
                      <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a]">
                        Pair Hardware
                      </span>
                      <span className="font-mono text-[10px] text-[#52525b]">
                        Select to bind
                      </span>
                    </div>

                    {/* Tightened device rows with square indicator + inline thumbnail */}
                    <div
                      className="border-t border-[#1c1c1f]"
                      onMouseLeave={() => setHoveredDeviceId(null)}
                    >
                      {MOCK_DEVICES.map((device) => {
                        const active = device.id === pairedId;
                        return (
                          <button
                            key={device.id}
                            type="button"
                            onMouseEnter={() => setHoveredDeviceId(device.id)}
                            onFocus={() => setHoveredDeviceId(device.id)}
                            onBlur={() => setHoveredDeviceId(null)}
                            onClick={() => void handlePair(device.id)}
                            className={`relative w-full py-2.5 px-2.5 border border-t-0 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                              active
                                ? "z-10 -mt-px border-t border-neutral-600 bg-[#0a0a0c]"
                                : "border-transparent border-b-[#1c1c1f] hover:bg-[#050506]"
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span
                                className="w-1.5 h-1.5 shrink-0"
                                style={{
                                  backgroundColor: active ? "#f4f4f5" : "#27272a",
                                }}
                              />
                              <div className="w-8 h-8 shrink-0 bg-black border border-[#1c1c1f] p-0.5">
                                <HardwareRender
                                  deviceId={device.id}
                                  name={device.name}
                                  formFactor={device.formFactor}
                                  className="w-full h-full"
                                />
                              </div>
                              <div className="min-w-0">
                                <div className="text-[13px] font-medium text-[#f4f4f5] truncate leading-tight">
                                  {device.name}
                                </div>
                                <div className="font-mono text-[10px] text-[#52525b] tabular-nums mt-0.5">
                                  {device.model} · FW {device.firmware} · {device.formFactor}
                                </div>
                              </div>
                            </div>

                            <span className="font-mono text-[11px] tabular-nums text-[#a1a1aa] shrink-0">
                              {active && isSwitchingDevice
                                ? "binding…"
                                : `${device.batteryPreview}%`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 02 CALIBRATE */}
                {stage.id === "calibrate" && (
                  <div className="space-y-6">
                    <div>
                      <h2 className="text-[22px] font-medium tracking-[-0.025em] text-[#f4f4f5]">
                        Baseline calibration
                      </h2>
                      <p className="mt-1 font-mono text-[11px] text-[#71717a]">
                        {stage.subhead}
                      </p>
                    </div>
                    <div className="h-[180px] flex items-center justify-center border border-[#1c1c1f] bg-black p-4">
                      <HardwareRender
                        deviceId={pairedMeta.id}
                        name={pairedMeta.name}
                        formFactor={pairedMeta.formFactor}
                        className="w-full h-full max-w-[200px]"
                      />
                    </div>
                    <div className="divide-y divide-[#1c1c1f] border-t border-b border-[#1c1c1f] font-mono text-[11px]">
                      <Row label="SEAL INTEGRITY" value="OPTIMAL" />
                      <Row label="DRIVER BALANCE" value="0.0 dB L/R" />
                      <Row label="NOISE FLOOR" value="-94 dBFS" />
                    </div>
                  </div>
                )}

                {/* 03 EQ */}
                {stage.id === "eq" && (
                  <div>
                    <h2 className="text-[22px] font-medium tracking-[-0.025em] text-[#f4f4f5]">
                      Acoustic profile
                    </h2>
                    <p className="mt-1 font-mono text-[11px] text-[#71717a] mb-5">
                      {stage.subhead}
                    </p>
                    <div className="grid grid-cols-2 border-t border-l border-[#1c1c1f]">
                      {ONBOARDING_PROFILES.map((profile) => {
                        const active = profile.id === selectedProfileId;
                        return (
                          <button
                            key={profile.id}
                            type="button"
                            onClick={() => void handleProfile(profile.id)}
                            className={`p-4 border-r border-b border-[#1c1c1f] text-left transition-colors cursor-pointer ${
                              active ? "bg-[#0a0a0c]" : "hover:bg-[#050506]"
                            }`}
                          >
                            <div className="flex items-center justify-between mb-3">
                              <span className="text-[13px] font-medium text-[#f4f4f5]">
                                {profile.label}
                              </span>
                              <span
                                className="w-1.5 h-1.5"
                                style={{
                                  backgroundColor: active ? "#f4f4f5" : "#27272a",
                                }}
                              />
                            </div>
                            <div className="h-11">
                              <EqCurveSvg
                                bands={profile.bands}
                                width={220}
                                height={44}
                                paddingX={4}
                                paddingY={6}
                                showNodes={false}
                                muted={!active}
                                strokeWidth={1.35}
                              />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 04 ISOLATION */}
                {stage.id === "isolation" && (
                  <div>
                    <h2 className="text-[22px] font-medium tracking-[-0.025em] text-[#f4f4f5]">
                      Ambient isolation
                    </h2>
                    <p className="mt-1 font-mono text-[11px] text-[#71717a] mb-5">
                      {stage.subhead}
                    </p>
                    <div className="border-t border-[#1c1c1f]">
                      {ANC_MODES.map((item) => {
                        const active = ancMode === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            disabled={isAncUpdating}
                            onClick={() => void changeAncMode(item.id)}
                            className={`w-full py-4 px-3 border-b border-[#1c1c1f] flex items-center justify-between text-left transition-colors cursor-pointer disabled:opacity-45 ${
                              active ? "bg-[#0a0a0c]" : "hover:bg-[#050506]"
                            }`}
                          >
                            <div>
                              <div className="text-[13.5px] font-medium text-[#f4f4f5]">
                                {item.label}
                              </div>
                              <div className="font-mono text-[10.5px] text-[#52525b] mt-0.5">
                                {item.detail}
                              </div>
                            </div>
                            <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#a1a1aa]">
                              {active ? "Active" : "Select"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 05 SPATIAL */}
                {stage.id === "spatial" && (
                  <div>
                    <h2 className="text-[22px] font-medium tracking-[-0.025em] text-[#f4f4f5]">
                      Spatial staging
                    </h2>
                    <p className="mt-1 font-mono text-[11px] text-[#71717a] mb-5">
                      {stage.subhead}
                    </p>
                    <div className="border-t border-[#1c1c1f]">
                      {SPATIAL_MODES.map((item) => {
                        const active = spatialMode === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setSpatialMode(item.id)}
                            className={`w-full py-4 px-3 border-b border-[#1c1c1f] flex items-center justify-between text-left transition-colors cursor-pointer ${
                              active ? "bg-[#0a0a0c]" : "hover:bg-[#050506]"
                            }`}
                          >
                            <div>
                              <div className="text-[13.5px] font-medium text-[#f4f4f5]">
                                {item.label}
                              </div>
                              <div className="font-mono text-[10.5px] text-[#52525b] mt-0.5">
                                {item.detail}
                              </div>
                            </div>
                            <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#a1a1aa]">
                              {active ? "Active" : "Select"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 06 CODEC */}
                {stage.id === "codec" && (
                  <div>
                    <h2 className="text-[22px] font-medium tracking-[-0.025em] text-[#f4f4f5]">
                      Transport & codec
                    </h2>
                    <p className="mt-1 font-mono text-[11px] text-[#71717a] mb-5">
                      {stage.subhead}
                    </p>
                    <div className="border-t border-b border-[#1c1c1f] divide-y divide-[#1c1c1f] font-mono text-[11.5px]">
                      <Row label="DEVICE" value={pairedMeta.name} />
                      <Row label="CODEC" value="AAC (macOS Bluetooth)" />
                      <Row label="SAMPLE RATE" value="44.1 / 48 kHz (CoreAudio)" />
                      <Row label="BITRATE" value="~256 kbps (AAC VBR)" />
                      <Row label="TRANSPORT" value="IOBluetooth RFCOMM" />
                    </div>
                  </div>
                )}

                {/* 07 SYNC */}
                {stage.id === "sync" && (
                  <div>
                    <h2 className="text-[22px] font-medium tracking-[-0.025em] text-[#f4f4f5]">
                      Ready to sync
                    </h2>
                    <p className="mt-1 font-mono text-[11px] text-[#71717a] mb-5">
                      {stage.subhead}
                    </p>
                    <div className="border-t border-[#1c1c1f] divide-y divide-[#1c1c1f] font-mono text-[11.5px]">
                      <Row label="DEVICE" value={`${pairedMeta.name} · ${pairedMeta.batteryPreview}%`} />
                      <Row label="PROFILE" value={chosenProfile.label} />
                      <Row
                        label="ISOLATION"
                        value={ancMode === "noiseCanceling" ? "Noise Canceling" : ancMode}
                      />
                      <Row label="SPATIAL" value={spatialMode.toUpperCase()} />
                      <div className="pt-4 h-16">
                        <EqCurveSvg
                          bands={chosenProfile.bands}
                          width={460}
                          height={56}
                          paddingX={8}
                          paddingY={8}
                          showGrid
                          strokeWidth={1.4}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Active [esc] Back (Step 01) / Prev (Steps 02–07), [⏎] Next/Launch */}
          <div className="h-13 shrink-0 px-7 flex items-center justify-between border-t border-[#1c1c1f]">
            <MacActionButton
              label={stageIndex === 0 ? "Back" : "Prev"}
              keycap="esc"
              keyActive={pressedKey === "esc"}
              className="h-8 px-3 text-[11.5px]"
              onClick={() => (stageIndex === 0 ? onBack() : goToIndex(stageIndex - 1))}
            />

            {stageIndex < SIREN_STAGES.length - 1 ? (
              <MacActionButton
                label="Next Step"
                keycap="⏎"
                variant="primary"
                keyActive={pressedKey === "⏎"}
                disabled={isSwitchingDevice || isApplyingProfile || isAncUpdating}
                className="h-8 px-4 text-[11.5px]"
                onClick={() => goToIndex(stageIndex + 1)}
              />
            ) : (
              <MacActionButton
                label="Launch Workspace"
                keycap="⏎"
                variant="primary"
                keyActive={pressedKey === "⏎"}
                className="h-8 px-4 text-[11.5px]"
                onClick={() => onComplete(chosenProfile.label)}
              />
            )}
          </div>
        </section>
      </div>

      {/* Single-source-of-truth 7-step bottom rail */}
      <footer className="h-10 shrink-0 border-t border-[#1c1c1f] bg-black px-4 overflow-x-auto siren-scroll">
        <nav
          aria-label="Siren setup workflow"
          className="h-full flex items-center justify-center gap-1 min-w-max mx-auto"
        >
          {SIREN_STAGES.map((item, idx) => {
            const active = idx === stageIndex;
            return (
              <div key={item.id} className="flex items-center gap-1">
                <button
                  type="button"
                  aria-current={active ? "step" : undefined}
                  onClick={() => goToIndex(idx)}
                  className={`h-7 px-2.5 flex items-center gap-1.5 font-mono text-[10px] tracking-[0.05em] border transition-colors cursor-pointer ${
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
            <Keycap active={Boolean(pressedKey && ["1","2","3","4","5","6","7"].includes(pressedKey))}>
              1–7
            </Keycap>
          </span>
        </nav>
      </footer>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="py-2.5 flex items-center justify-between gap-4">
      <span className="text-[10px] tracking-[0.1em] text-[#52525b]">{label}</span>
      <span className="text-[#f4f4f5] tabular-nums text-right">{value}</span>
    </div>
  );
}

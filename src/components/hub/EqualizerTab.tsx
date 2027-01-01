import { useRef, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { AnimatePresence, motion } from "motion/react";
import { EqCurveSvg } from "../EqCurveSvg";
import { MacActionButton } from "../MacActionButton";
import { useApp } from "../../context/AppContext";
import { isTauriRuntime, writeEqualizerApoConfig } from "../../lib/audioBridge";
import { getDeviceCapabilities, supportsMutatingControls } from "../../lib/deviceCapabilities";
import {
  buildBandSummaryText,
  buildEqJsonText,
  buildEqualizerApoText,
  triggerBrowserDownload,
} from "../../lib/dspExport";
import { hapticAlignment, hapticLevelChange } from "../../lib/haptics";
import { INDICATOR_SPRING, TAB_TRANSITION } from "../../lib/motion";
import { uiAudio } from "../../lib/uiAudio";
import { findMatchingPreset, presetsForVendor } from "../../lib/presets";
import {
  DEFAULT_EQ,
  EQ_FREQUENCIES,
  EQ_MAX_DB,
  EQ_MIN_DB,
} from "../../types/audio";

function formatDb(value: number): string {
  return value > 0 ? `+${value}` : `${value}`;
}

export function EqualizerTab() {
  const {
    device,
    eqBands,
    activeEqPresetId,
    telemetryStale,
    selectedDspPresetId,
    setSelectedDspPresetId,
    customPresets,
    hostDsp,
    isEqUpdating,
    isEqBypassed,
    setEqDraft,
    commitEq,
    toggleBypassEq,
    saveCustomPreset,
    pressedKey,
  } = useApp();

  const isConnected = device?.isConnected ?? false;
  const caps = getDeviceCapabilities(device?.model);
  const canMutate = supportsMutatingControls(caps.supportStatus);
  const canWriteEq = isConnected && canMutate;
  const isRealme = caps.vendorLabel === "REALME";
  const displayedPresets = presetsForVendor(caps.vendorLabel, customPresets);
  const liveHwPreset =
    isRealme && activeEqPresetId !== null
      ? displayedPresets[activeEqPresetId] ?? null
      : null;
  const activePreset = canMutate
    ? findMatchingPreset(eqBands, displayedPresets)
    : displayedPresets.find((p) => p.id === selectedDspPresetId) ??
      liveHwPreset ??
      displayedPresets[0] ??
      null;
  const displayedBands = canMutate
    ? eqBands
    : activePreset
      ? [...activePreset.bands]
      : [0, 0, 0, 0, 0, 0, 0, 0];

  const [isSaving, setIsSaving] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [savedNotice, setSavedNotice] = useState(false);
  const [showMacGuide, setShowMacGuide] = useState(false);
  const [dspActionMsg, setDspActionMsg] = useState<string | null>(null);

  const openExternalLink = async (url: string) => {
    if (isTauriRuntime()) {
      try {
        await openUrl(url);
        return;
      } catch {
        // Fallback below
      }
    }
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const exportEqualizerApoConfig = async () => {
    const label = activePreset?.label ?? "Local DSP Profile";
    const content = buildEqualizerApoText(displayedBands, label);
    const res = await writeEqualizerApoConfig(content, "siren_realme_eq.txt");
    if (res.written && res.path) {
      setDspActionMsg(`Updated live APO config: ${res.path} (${new Date().toLocaleTimeString()})`);
      return;
    }
    triggerBrowserDownload("siren_realme_eq.txt", content);
    setDspActionMsg(
      `Downloaded siren_realme_eq.txt · Add "${res.includeLine}" to Equalizer APO config.txt`,
    );
  };

  const copyBandValues = async () => {
    const text = buildBandSummaryText(displayedBands, activePreset?.label ?? "Local DSP Profile");
    try {
      await navigator.clipboard.writeText(text);
      setDspActionMsg("Copied 8-band Freq / Gain / Q values to clipboard.");
    } catch {
      triggerBrowserDownload("siren_eq_bands.txt", text);
      setDspActionMsg("Clipboard unavailable — downloaded siren_eq_bands.txt instead.");
    }
  };

  const exportJsonCurve = () => {
    const text = buildEqJsonText(
      displayedBands,
      activePreset?.label ?? "Local DSP Profile",
      device?.model ?? "UNKNOWN",
    );
    triggerBrowserDownload("siren_eq_profile.json", text, "application/json;charset=utf-8");
    setDspActionMsg("Exported siren_eq_profile.json.");
  };

  const handleSave = () => {
    if (!presetName.trim()) return;
    saveCustomPreset(presetName, "Saved from Equalizer.", eqBands);
    setPresetName("");
    setIsSaving(false);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1600);
  };

  return (
    <div className="h-full w-full min-w-0 flex flex-col bg-black">
      {/* Header strip */}
      <div className="px-6 py-4 border-b border-[#1c1c1f] flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a] flex items-center gap-2 flex-wrap">
            <span>
              Parametric Surface ·{" "}
              {!canMutate
                ? activePreset
                  ? `${activePreset.label} (Local DSP)`
                  : "Host DSP"
                : activePreset
                  ? activePreset.label
                  : "Custom"}
              {isEqUpdating ? " · SYNCING" : ""}
            </span>
            <span className="px-1.5 py-0.5 border border-[#27272a] bg-[#0a0a0c] text-[8.5px] tracking-[0.1em] text-[#f4f4f5]">
              {canMutate ? "HW · RFCOMM" : "DSP"}
            </span>
          </p>
          <h2 className="mt-1 text-[20px] font-medium tracking-[-0.025em] text-[#f4f4f5]">
            {isRealme ? "Equalizer (Host DSP Profile)" : "8-Band Equalizer"}
          </h2>
        </div>

        {canMutate ? (
          <div className="flex items-center gap-2">
            <MacActionButton
              label={isEqBypassed ? "Bypassed" : "Bypass"}
              keycap="⌘B"
              variant={isEqBypassed ? "primary" : "ghost"}
              keyActive={pressedKey === "⌘B"}
              disabled={!canWriteEq}
              className="h-8 px-3 text-[11px]"
              onClick={() => void toggleBypassEq()}
            />
            <MacActionButton
              label="Flatten"
              keycap="⌘0"
              keyActive={pressedKey === "⌘0"}
              disabled={!canWriteEq}
              className="h-8 px-3 text-[11px]"
              onClick={() => void commitEq([...DEFAULT_EQ], "flat")}
            />
            <MacActionButton
              label={savedNotice ? "Saved" : "Save Preset"}
              keycap="⌘S"
              variant="primary"
              disabled={!canWriteEq}
              className="h-8 px-3 text-[11px]"
              onClick={() => {
                if (canWriteEq) setIsSaving((open) => !open);
              }}
            />
          </div>
        ) : (
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => void exportEqualizerApoConfig()}
              className="h-7 px-2.5 border border-[#27272a] hover:border-[#f4f4f5] font-mono text-[9.5px] uppercase tracking-[0.08em] text-[#d4d4d8] hover:text-[#f4f4f5] cursor-pointer"
            >
              Save / Update Live APO
            </button>
            <button
              type="button"
              onClick={() => setShowMacGuide((open) => !open)}
              className="h-7 px-2.5 border border-[#27272a] hover:border-[#f4f4f5] font-mono text-[9.5px] uppercase tracking-[0.08em] text-[#a1a1aa] hover:text-[#f4f4f5] cursor-pointer"
            >
              {showMacGuide ? "Hide Host DSP Setup" : "Host DSP Setup"}
            </button>
          </div>
        )}
      </div>

      {/* Inline flat save bar */}
      {isSaving && canWriteEq && (
        <div className="px-6 py-2.5 border-b border-[#1c1c1f] flex items-center gap-3 bg-[#050506]">
          <input
            type="text"
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleSave();
            }}
            placeholder="Preset name…"
            autoFocus
            className="flex-1 h-8 px-2.5 bg-black border border-[#1c1c1f] text-[12px] text-[#f4f4f5] placeholder:text-[#3f3f46] focus:border-[#f4f4f5] focus:outline-none"
          />
          <button
            type="button"
            onClick={handleSave}
            className="h-8 px-4 bg-[#f4f4f5] text-black font-mono text-[10.5px] uppercase tracking-[0.06em] cursor-pointer"
          >
            Commit
          </button>
          <button
            type="button"
            onClick={() => setIsSaving(false)}
            className="h-8 px-2 font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#71717a] hover:text-[#f4f4f5] cursor-pointer"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Flat underline preset strip */}
      <AnimatePresence initial={false}>
        {!canMutate && showMacGuide && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={TAB_TRANSITION}
            className="px-6 py-3.5 border-b border-[#1c1c1f] bg-[#070708] font-mono text-[10px] text-[#a1a1aa] space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[#f4f4f5] uppercase tracking-[0.08em]">
                Host DSP Setup ·{" "}
                {hostDsp?.blackholeDetected
                  ? "BlackHole Detected"
                  : hostDsp?.backend === "Equalizer APO" && hostDsp?.available
                    ? "Equalizer APO Detected"
                    : "Virtual Audio Driver Not Detected"}
              </span>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => void copyBandValues()}
                  className="h-6 px-2 border border-[#27272a] hover:border-[#f4f4f5] text-[9px] uppercase tracking-[0.06em] text-[#f4f4f5] cursor-pointer"
                >
                  Copy Band Values
                </button>
                <button
                  type="button"
                  onClick={exportJsonCurve}
                  className="h-6 px-2 border border-[#27272a] hover:border-[#f4f4f5] text-[9px] uppercase tracking-[0.06em] text-[#d4d4d8] cursor-pointer"
                >
                  Export .json
                </button>
                <button
                  type="button"
                  onClick={() => void exportEqualizerApoConfig()}
                  className="h-6 px-2 border border-[#27272a] hover:border-[#f4f4f5] text-[9px] uppercase tracking-[0.06em] text-[#d4d4d8] cursor-pointer"
                >
                  Export APO .txt
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <div className="border border-[#1c1c1f] bg-black p-2.5 space-y-1">
                <div className="text-[#f4f4f5]">01 · Install Driver / Host</div>
                <p className="text-[#71717a] leading-relaxed">
                  macOS:{" "}
                  <button
                    type="button"
                    onClick={() => void openExternalLink("https://existential.audio/blackhole/")}
                    className="underline hover:text-[#f4f4f5] cursor-pointer"
                  >
                    BlackHole 2ch
                  </button>{" "}
                  +{" "}
                  <button
                    type="button"
                    onClick={() => void openExternalLink("https://www.apple.com/apple-music/apple-digital-masters/")}
                    className="underline hover:text-[#f4f4f5] cursor-pointer"
                  >
                    AU Lab
                  </button>{" "}
                  (or eqMac). Windows:{" "}
                  <button
                    type="button"
                    onClick={() => void openExternalLink("https://sourceforge.net/projects/equalizerapo/")}
                    className="underline hover:text-[#f4f4f5] cursor-pointer"
                  >
                    Equalizer APO
                  </button>
                  .
                </p>
              </div>
              <div className="border border-[#1c1c1f] bg-black p-2.5 space-y-1">
                <div className="text-[#f4f4f5]">02 · Route System Output</div>
                <p className="text-[#71717a] leading-relaxed">
                  Set output to BlackHole 2ch in macOS Sound Settings, insert AUNBandEQ in AU Lab, and send AU Lab output to your headset.
                </p>
              </div>
              <div className="border border-[#1c1c1f] bg-black p-2.5 space-y-1">
                <div className="text-[#f4f4f5]">03 · Apply Curve</div>
                <p className="text-[#71717a] leading-relaxed">
                  Paste copied Freq / Gain / Q bands into AUNBandEQ, or add{" "}
                  <code className="text-[#f4f4f5]">Include: siren_realme_eq.txt</code> to APO config.txt.
                </p>
              </div>
            </div>

            {dspActionMsg && (
              <div className="text-[#d4d4d8] pt-1">{dspActionMsg}</div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      {!canMutate && !showMacGuide && dspActionMsg && (
        <div className="px-6 py-2 border-b border-[#1c1c1f] bg-[#070708] font-mono text-[10px] text-[#d4d4d8] flex items-center justify-between gap-2">
          <span>{dspActionMsg}</span>
          <button
            type="button"
            onClick={() => setDspActionMsg(null)}
            className="text-[#71717a] hover:text-[#f4f4f5] cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
      {!canMutate && (
        <div className="px-6 py-2 border-b border-[#1c1c1f] bg-[#050506] font-mono text-[10px] text-[#a1a1aa] flex items-center justify-between gap-4 flex-wrap">
          <span>
            <span className="uppercase tracking-[0.08em] text-[#f4f4f5]">DSP Path</span>
            {" · "}
            {hostDsp?.status ?? "Host DSP unavailable — no hardware ch.6 EQ writes sent."}
            {isRealme && activeEqPresetId !== null && (
              <>
                {" · "}
                <span className="text-[#f4f4f5]">
                  Active on Buds (0x010F #{activeEqPresetId}
                  {liveHwPreset ? ` · ${liveHwPreset.label}` : ""})
                </span>
              </>
            )}
          </span>
          <span className="uppercase tracking-[0.08em] text-[#52525b]">
            No HW Write
          </span>
        </div>
      )}
      <div className="px-6 min-w-0 border-b border-[#1c1c1f] flex items-center gap-1 overflow-x-auto siren-scroll">
        {displayedPresets.length === 0 ? (
          <div className="h-10 flex items-center font-mono text-[10px] uppercase tracking-[0.08em] text-[#52525b]">
            No vendor presets registered
          </div>
        ) : (
          displayedPresets.map((preset, idx) => {
            const isSelected = activePreset?.id === preset.id;
            const isLiveHwSlot =
              isRealme && activeEqPresetId !== null && idx === activeEqPresetId;
            return (
              <button
                key={preset.id}
                type="button"
                data-fx="custom"
                disabled={canMutate && (!canWriteEq || isEqUpdating)}
                onClick={() => {
                  if (canMutate) {
                    void commitEq([...preset.bands], preset.id);
                  } else {
                    if (selectedDspPresetId !== preset.id) {
                      hapticLevelChange();
                      uiAudio.playTick();
                    }
                    setSelectedDspPresetId(preset.id);
                  }
                }}
                className={`relative h-10 px-3 font-mono text-[10.5px] whitespace-nowrap transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  isSelected ? "text-[#f4f4f5]" : "text-[#52525b] hover:text-[#a1a1aa]"
                }`}
              >
                {preset.label}
                {isLiveHwSlot ? (
                  <span className="ml-1.5 px-1 py-0.5 border border-[#3f3f46] bg-[#0a0a0c] text-[8px] uppercase tracking-[0.08em] text-[#f4f4f5]">
                    {telemetryStale ? "Active · Cached" : "Active on Buds"}
                  </span>
                ) : (
                  !canMutate && (
                    <span className="ml-1.5 text-[8.5px] uppercase tracking-[0.08em] text-[#52525b]">
                      Host DSP
                    </span>
                  )
                )}
                {isSelected && (
                  <motion.span
                    layoutId="eq-preset-underline"
                    transition={INDICATOR_SPRING}
                    aria-hidden="true"
                    className="absolute left-0 right-0 bottom-0 h-px bg-[#f4f4f5]"
                  />
                )}
              </button>
            );
          })
        )}
      </div>

      {/* Main hairline-ruled spline canvas */}
      <div
        className={`flex-1 min-h-[290px] px-6 py-6 flex flex-col justify-between transition-opacity ${
          isConnected && canMutate ? "opacity-100" : "opacity-75"
        }`}
      >
        {/* Top dB values or explicit DSP preview status */}
        {canMutate ? (
          <div className="grid grid-cols-8 pl-8 mb-3">
            {displayedBands.map((value, idx) => (
              <div
                key={idx}
                className={`text-center font-mono text-[11px] tabular-nums ${
                  value === 0 ? "text-[#52525b]" : "text-[#f4f4f5]"
                }`}
              >
                {formatDb(value)}
              </div>
            ))}
          </div>
        ) : (
          <div className="pl-8 mb-3 flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.1em]">
            <span className="text-[#a1a1aa]">
              Local DSP Preview · {activePreset?.label ?? "Flat"} (not written to HW)
            </span>
            <span className="text-[#52525b]">
              {hostDsp?.backend ?? "Host DSP"} · Unavailable
            </span>
          </div>
        )}

        {/* Hairline SVG curve behind 8 precision sliders */}
        <div className="relative flex-1 min-h-[200px] pl-8">
          <div
            aria-hidden="true"
            className="absolute left-0 top-[16px] bottom-[16px] flex flex-col justify-between font-mono text-[9.5px] text-[#52525b] tabular-nums"
          >
            <span>+12</span>
            <span>+6</span>
            <span>0</span>
            <span>-6</span>
            <span>-12</span>
          </div>

          <div className="relative h-full w-full border border-[#1c1c1f] bg-black">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-[16px] bottom-[16px] flex flex-col justify-between"
            >
              {[0, 1, 2, 3, 4].map((line) => (
                <div
                  key={line}
                  className={
                    line === 2
                      ? "h-px w-full bg-[#2e2e33]"
                      : "h-px w-full bg-[#1c1c1f]"
                  }
                />
              ))}
            </div>

            <div className="pointer-events-none absolute inset-0">
              <EqCurveSvg
                bands={displayedBands}
                width={800}
                height={240}
                paddingX={50}
                paddingY={16}
                showNodes={false}
                strokeWidth={1.6}
                muted={!isConnected || !canMutate}
              />
            </div>

            <div className="relative z-10 h-full w-full grid grid-cols-8 py-[16px]">
              {EQ_FREQUENCIES.map((freq, index) => (
                <HairlineSliderColumn
                  key={freq}
                  frequency={freq}
                  value={displayedBands[index] ?? 0}
                  disabled={!canWriteEq}
                  onChange={(val) => {
                    const next = [...eqBands];
                    next[index] = val;
                    setEqDraft(next);
                  }}
                  onCommit={(val) => {
                    const next = [...eqBands];
                    next[index] = val;
                    void commitEq(next);
                  }}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Bottom frequency labels */}
        <div className="grid grid-cols-8 pl-8 mt-3">
          {EQ_FREQUENCIES.map((freq) => (
            <div
              key={freq}
              className="text-center font-mono text-[10.5px] tabular-nums text-[#71717a]"
            >
              {freq}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function HairlineSliderColumn({
  frequency,
  value,
  disabled,
  onChange,
  onCommit,
}: {
  frequency: string;
  value: number;
  disabled: boolean;
  onChange: (next: number) => void;
  onCommit: (next: number) => void;
}) {
  const railRef = useRef<HTMLDivElement>(null);
  const lastRef = useRef<number>(value);
  const [dragging, setDragging] = useState(false);

  const range = EQ_MAX_DB - EQ_MIN_DB;
  const percent = ((value - EQ_MIN_DB) / range) * 100;

  const valueFromY = (clientY: number) => {
    const rect = railRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return value;
    const ratio = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
    return Math.round(EQ_MIN_DB + ratio * range);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    const next = valueFromY(e.clientY);
    lastRef.current = next;
    onChange(next);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || disabled) return;
    const next = valueFromY(e.clientY);
    if (next !== lastRef.current) {
      if (next === 0 || next === EQ_MIN_DB || next === EQ_MAX_DB) {
        hapticAlignment();
        uiAudio.playSnap();
      }
      lastRef.current = next;
      onChange(next);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    onCommit(lastRef.current);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    let next = value;
    if (e.key === "ArrowUp" || e.key === "ArrowRight") next = Math.min(EQ_MAX_DB, value + 1);
    else if (e.key === "ArrowDown" || e.key === "ArrowLeft") next = Math.max(EQ_MIN_DB, value - 1);
    else if (e.key === "Home") next = EQ_MIN_DB;
    else if (e.key === "End") next = EQ_MAX_DB;
    else if (e.key === "0") next = 0;
    else return;

    e.preventDefault();
    if (next !== value) {
      if (next === 0 || next === EQ_MIN_DB || next === EQ_MAX_DB) {
        hapticAlignment();
        uiAudio.playSnap();
      } else {
        hapticLevelChange();
        uiAudio.playTick();
      }
      lastRef.current = next;
      onChange(next);
      onCommit(next);
    }
  };

  return (
    <div
      ref={railRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={`${frequency} equalizer band`}
      aria-orientation="vertical"
      aria-valuemin={EQ_MIN_DB}
      aria-valuemax={EQ_MAX_DB}
      aria-valuenow={value}
      aria-valuetext={`${formatDb(value)} dB`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleKeyDown}
      onDoubleClick={() => {
        if (disabled || value === 0) return;
        lastRef.current = 0;
        onChange(0);
        onCommit(0);
      }}
      className={`relative h-full w-full flex justify-center touch-none group ${
        disabled ? "cursor-not-allowed" : dragging ? "cursor-grabbing" : "cursor-pointer"
      }`}
    >
      <span
        aria-hidden="true"
        className={`h-full w-px transition-colors ${
          dragging ? "bg-[#52525b]" : "bg-[#1c1c1f] group-hover:bg-[#3f3f46]"
        }`}
      />
      <span
        aria-hidden="true"
        className="absolute left-1/2 -translate-x-1/2 translate-y-1/2 w-2.5 h-2.5 border transition-colors"
        style={{
          bottom: `${percent}%`,
          backgroundColor: dragging ? "#f4f4f5" : "#000000",
          borderColor: disabled ? "#3f3f46" : "#f4f4f5",
        }}
      />
    </div>
  );
}

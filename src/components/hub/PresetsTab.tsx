import { useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { EqCurveSvg } from "../EqCurveSvg";
import { useApp } from "../../context/AppContext";
import { getDeviceCapabilities, supportsMutatingControls } from "../../lib/deviceCapabilities";
import { hapticAlignment, hapticLevelChange } from "../../lib/haptics";
import { INDICATOR_SPRING, TAB_TRANSITION, TAP_SCALE } from "../../lib/motion";
import { uiAudio } from "../../lib/uiAudio";
import { findMatchingPreset, presetsForVendor } from "../../lib/presets";
import { formatSyncStatusLabel } from "../../lib/presetSync";
import {
  DEFAULT_EQ,
  EQ_FREQUENCIES,
  EQ_MAX_DB,
  EQ_MIN_DB,
} from "../../types/audio";

function clampBandDb(value: number): number {
  return Math.max(EQ_MIN_DB, Math.min(EQ_MAX_DB, Math.round(value)));
}

function formatDb(value: number): string {
  return value > 0 ? `+${value}` : `${value}`;
}

interface DraftCurveEditorProps {
  bands: number[];
  onChange: (next: number[]) => void;
}

/**
 * Inline, pointer-captured 8-band curve editor clamped strictly to [-12, +12] dB
 * (matching Rust `[i8; 8]` and Firestore security rules).
 */
function DraftCurveEditor({ bands, onChange }: DraftCurveEditorProps) {
  const areaRef = useRef<HTMLDivElement>(null);
  const draggingIdxRef = useRef<number | null>(null);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const lastValRef = useRef<number | null>(null);

  const setBandFromClientY = (bandIdx: number, clientY: number) => {
    const el = areaRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const padY = 12;
    const usable = Math.max(1, rect.height - padY * 2);
    const ratio = (clientY - rect.top - padY) / usable;
    const raw = EQ_MAX_DB - ratio * (EQ_MAX_DB - EQ_MIN_DB);
    const nextVal = clampBandDb(raw);
    if (lastValRef.current === nextVal && activeIdx === bandIdx) return;
    lastValRef.current = nextVal;
    uiAudio.playTick();
    if (nextVal === 0 || nextVal === EQ_MIN_DB || nextVal === EQ_MAX_DB) {
      hapticAlignment();
    }
    const next = [...bands];
    next[bandIdx] = nextVal;
    onChange(next);
  };

  const handleNodePointerDown = (
    bandIdx: number,
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    draggingIdxRef.current = bandIdx;
    setActiveIdx(bandIdx);
    lastValRef.current = bands[bandIdx] ?? 0;
    uiAudio.unlock();
    e.currentTarget.setPointerCapture(e.pointerId);
    setBandFromClientY(bandIdx, e.clientY);
  };

  const handleNodePointerMove = (
    bandIdx: number,
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (draggingIdxRef.current !== bandIdx) return;
    setBandFromClientY(bandIdx, e.clientY);
  };

  const finishDrag = (
    bandIdx: number,
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (draggingIdxRef.current !== bandIdx) return;
    draggingIdxRef.current = null;
    setActiveIdx(null);
    lastValRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if already released
    }
  };

  const handleKeyDown = (
    bandIdx: number,
    e: React.KeyboardEvent<HTMLDivElement>,
  ) => {
    const step = e.shiftKey ? 1 : 2;
    const cur = bands[bandIdx] ?? 0;
    let nextVal: number | null = null;
    if (e.key === "ArrowUp") nextVal = clampBandDb(cur + step);
    else if (e.key === "ArrowDown") nextVal = clampBandDb(cur - step);
    else if (e.key === "0" || e.key === "Backspace") nextVal = 0;
    if (nextVal === null) return;
    e.preventDefault();
    uiAudio.playTick();
    if (nextVal === 0 || nextVal === EQ_MIN_DB || nextVal === EQ_MAX_DB) {
      hapticAlignment();
    }
    const next = [...bands];
    next[bandIdx] = nextVal;
    onChange(next);
  };

  return (
    <div className="border border-[#1c1c1f] bg-black px-3 pt-2.5 pb-2 select-none">
      <div className="flex items-center justify-between font-mono text-[9px] text-[#52525b] mb-1.5 uppercase tracking-[0.08em]">
        <span>Drag nodes · ↑↓ ±2dB · Shift+↑↓ ±1dB</span>
        <span className="tabular-nums">+12 / 0 / -12 dB</span>
      </div>

      <div ref={areaRef} className="relative h-[132px] w-full">
        {/* Horizontal dB gridlines */}
        {[12, 6, 0, -6, -12].map((db) => {
          const pct = ((EQ_MAX_DB - db) / (EQ_MAX_DB - EQ_MIN_DB)) * 100;
          return (
            <span
              key={db}
              aria-hidden="true"
              className="pointer-events-none absolute left-0 right-0 h-px"
              style={{
                top: `calc(12px + (100% - 24px) * ${pct / 100})`,
                backgroundColor: db === 0 ? "#27272a" : "#141417",
              }}
            />
          );
        })}

        {/* Live monochrome SVG curve aligned with node columns */}
        <div className="pointer-events-none absolute inset-0">
          <EqCurveSvg
            bands={bands}
            width={640}
            height={132}
            paddingX={40}
            paddingY={12}
            showNodes={false}
            strokeWidth={1.5}
          />
        </div>

        {/* 8 interactive pointer-captured band columns with crisp square handles */}
        <div className="relative z-10 h-full grid grid-cols-8">
          {EQ_FREQUENCIES.map((freq, idx) => {
            const val = clampBandDb(bands[idx] ?? 0);
            const pct = ((EQ_MAX_DB - val) / (EQ_MAX_DB - EQ_MIN_DB)) * 100;
            const isDragging = activeIdx === idx;
            return (
              <div
                key={freq}
                role="slider"
                tabIndex={0}
                aria-label={`${freq} draft band gain`}
                aria-valuemin={EQ_MIN_DB}
                aria-valuemax={EQ_MAX_DB}
                aria-valuenow={val}
                aria-valuetext={`${formatDb(val)} dB`}
                data-fx="custom"
                onPointerDown={(e) => handleNodePointerDown(idx, e)}
                onPointerMove={(e) => handleNodePointerMove(idx, e)}
                onPointerUp={(e) => finishDrag(idx, e)}
                onPointerCancel={(e) => finishDrag(idx, e)}
                onKeyDown={(e) => handleKeyDown(idx, e)}
                className={`relative h-full touch-none focus:outline-none group ${
                  isDragging ? "cursor-grabbing" : "cursor-ns-resize"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`absolute left-1/2 -translate-x-1/2 -translate-y-1/2 border transition-transform duration-75 ${
                    isDragging
                      ? "w-3 h-3 bg-[#f4f4f5] border-[#f4f4f5] scale-110"
                      : "w-2.5 h-2.5 bg-black border-[#f4f4f5] group-hover:bg-[#f4f4f5] group-focus-visible:bg-[#f4f4f5]"
                  }`}
                  style={{
                    top: `calc(12px + (100% - 24px) * ${pct / 100})`,
                  }}
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* Band frequencies and live dB readouts */}
      <div className="grid grid-cols-8 pt-1.5 border-t border-[#141417] font-mono tabular-nums text-center">
        {EQ_FREQUENCIES.map((freq, idx) => {
          const val = clampBandDb(bands[idx] ?? 0);
          return (
            <div key={freq} className="leading-tight">
              <div
                className={`text-[10px] ${
                  activeIdx === idx ? "text-[#f4f4f5]" : val === 0 ? "text-[#52525b]" : "text-[#d4d4d8]"
                }`}
              >
                {formatDb(val)}
              </div>
              <div className="text-[9px] text-[#52525b] mt-0.5">{freq}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PresetsTab() {
  const {
    device,
    eqBands,
    activeEqPresetId,
    telemetryStale,
    selectedDspPresetId,
    setSelectedDspPresetId,
    customPresets,
    cloudSyncState,
    lastCloudSyncAt,
    isEqUpdating,
    commitEq,
    saveCustomPreset,
    deleteCustomPreset,
    setActiveTab,
  } = useApp();

  const isConnected = device?.isConnected ?? false;
  const caps = getDeviceCapabilities(device?.model);
  const canMutate = supportsMutatingControls(caps.supportStatus);
  const canWriteEq = isConnected && canMutate;
  const isRealme = caps.vendorLabel === "REALME";
  const displayedPresets = presetsForVendor(caps.vendorLabel, customPresets);
  const activePreset = canMutate ? findMatchingPreset(eqBands, displayedPresets) : null;
  const liveHwPreset =
    isRealme && activeEqPresetId !== null
      ? displayedPresets[activeEqPresetId] ?? null
      : null;

  const [showCreator, setShowCreator] = useState(false);
  const [isEditingCurve, setIsEditingCurve] = useState(false);
  const [draftBands, setDraftBands] = useState<number[]>(() => [...eqBands]);
  const [showMacGuide, setShowMacGuide] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  const openCreatorWithBands = (
    nextBands: readonly number[],
    nextName = "",
    nextDesc = "",
    openCurveEditor = false,
  ) => {
    setDraftBands(nextBands.map((b) => clampBandDb(b)));
    setName(nextName);
    setDescription(nextDesc);
    setIsEditingCurve(openCurveEditor);
    setShowCreator(true);
  };

  const exportEqualizerApoConfig = () => {
    const selectedPreset =
      displayedPresets.find((p) => p.id === selectedDspPresetId) ??
      liveHwPreset ??
      displayedPresets[0];
    const bands = selectedPreset?.bands ?? eqBands;
    const apoBands = [60, 230, 910, 3600, 7500, 14000];
    const gains = [
      bands[0] ?? 0,
      bands[2] ?? 0,
      bands[4] ?? 0,
      bands[5] ?? 0,
      bands[6] ?? 0,
      bands[7] ?? 0,
    ];
    const clamped = gains.map((g) => Math.max(-6, Math.min(6, g)).toFixed(1));
    const graphic = apoBands.map((hz, i) => `${hz} ${clamped[i]}`).join("; ");
    const content = [
      `# Written by Siren (${selectedPreset?.label ?? "Local DSP Profile"})`,
      `# Compatible with Equalizer APO (Windows) — place in C:\\Program Files\\EqualizerAPO\\config\\`,
      `GraphicEQ: ${graphic}`,
      "",
    ].join("\n");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "siren_realme_eq.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreate = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    saveCustomPreset(
      name,
      description || "Custom 8-band profile.",
      draftBands.map((b) => clampBandDb(b)),
    );
    setName("");
    setDescription("");
    setDraftBands([...eqBands]);
    setIsEditingCurve(false);
    setShowCreator(false);
  };

  return (
    <div className="min-h-full flex flex-col bg-black">
      <div className="px-6 py-4 border-b border-[#1c1c1f] flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a] tabular-nums">
            {canMutate
              ? "Local Library"
              : isRealme
                ? "OPOv1 0x010F · Live Readback + Host DSP"
                : `${caps.vendorLabel} · Host DSP`}{" "}
            · {String(displayedPresets.length).padStart(2, "0")} Profiles ·{" "}
            {formatSyncStatusLabel(cloudSyncState, lastCloudSyncAt)}
          </p>
          <h2 className="mt-1 text-[20px] font-medium tracking-[-0.025em] text-[#f4f4f5]">
            Presets
          </h2>
        </div>

        {canMutate ? (
          <button
            type="button"
            onClick={() => {
              if (showCreator) {
                setShowCreator(false);
                setIsEditingCurve(false);
              } else {
                openCreatorWithBands(eqBands);
              }
            }}
            className="h-8 px-3.5 bg-[#f4f4f5] text-black hover:bg-white font-mono text-[10.5px] uppercase tracking-[0.06em] font-medium transition-colors cursor-pointer"
          >
            {showCreator ? "Close" : "New Preset"}
          </button>
        ) : (
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={exportEqualizerApoConfig}
              className="h-7 px-2.5 border border-[#27272a] hover:border-[#f4f4f5] font-mono text-[9.5px] uppercase tracking-[0.08em] text-[#d4d4d8] hover:text-[#f4f4f5] cursor-pointer"
            >
              Export Equalizer APO
            </button>
            <button
              type="button"
              onClick={() => setShowMacGuide((open) => !open)}
              className="h-7 px-2.5 border border-[#27272a] hover:border-[#f4f4f5] font-mono text-[9.5px] uppercase tracking-[0.08em] text-[#a1a1aa] hover:text-[#f4f4f5] cursor-pointer"
            >
              {showMacGuide ? "Hide macOS Guide" : "macOS AU Guide"}
            </button>
          </div>
        )}
      </div>

      <AnimatePresence initial={false}>
        {!canMutate && showMacGuide && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={TAB_TRANSITION}
            className="px-6 py-3 border-b border-[#1c1c1f] bg-[#070708] font-mono text-[10px] text-[#a1a1aa] space-y-1"
          >
            <div className="text-[#f4f4f5] uppercase tracking-[0.08em]">
              macOS System-Wide EQ Setup (No Fake Active State)
            </div>
            <p>
              Route macOS output through{" "}
              <span className="text-[#f4f4f5]">BlackHole 2ch</span> +{" "}
              <span className="text-[#f4f4f5]">AU Lab</span> (AUNBandEQ), or use{" "}
              <span className="text-[#f4f4f5]">eqMac / SoundSource</span>. On Windows, drop{" "}
              <code className="text-[#f4f4f5]">siren_realme_eq.txt</code> into Equalizer APO&apos;s{" "}
              <code className="text-[#f4f4f5]">config/</code> folder.
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {!canMutate && (
        <div className="px-6 py-2 border-b border-[#1c1c1f] bg-[#050506] font-mono text-[10px] uppercase tracking-[0.08em] text-[#a1a1aa] flex items-center justify-between gap-4 flex-wrap">
          <span>
            {isRealme && activeEqPresetId !== null ? (
              <>
                <span className="text-[#f4f4f5]">
                  Active on Buds (0x010F){telemetryStale ? " · CACHED" : ""}:
                </span>{" "}
                #{activeEqPresetId}
                {liveHwPreset ? ` · ${liveHwPreset.label}` : ""}
                {" · "}
                <span className="text-[#71717a]">
                  0x0122 returned 0 custom HW slots (curves below are Host DSP)
                </span>
              </>
            ) : (
              "Host DSP curves · ch.6 offline (0x010F awaiting live readback)"
            )}
          </span>
          <span className="text-[#71717a]">Host DSP</span>
        </div>
      )}

      {showCreator && (
        <form
          onSubmit={handleCreate}
          className="px-6 py-5 border-b border-[#1c1c1f] bg-[#050506] space-y-4"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Preset name"
              autoFocus
              required
              className="h-9 px-3 bg-black border border-[#1c1c1f] text-[12.5px] text-[#f4f4f5] placeholder:text-[#3f3f46] focus:border-[#f4f4f5] focus:outline-none"
            />
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Description (optional)"
              className="h-9 px-3 bg-black border border-[#1c1c1f] text-[12.5px] text-[#f4f4f5] placeholder:text-[#3f3f46] focus:border-[#f4f4f5] focus:outline-none"
            />
          </div>

          {isEditingCurve ? (
            <DraftCurveEditor bands={draftBands} onChange={setDraftBands} />
          ) : (
            <button
              type="button"
              onClick={() => setIsEditingCurve(true)}
              title="Click to edit draft curve inline"
              className="w-full h-12 border border-[#1c1c1f] hover:border-[#3f3f46] bg-black px-2 block cursor-pointer transition-colors"
            >
              <EqCurveSvg
                bands={draftBands}
                width={600}
                height={48}
                paddingX={12}
                paddingY={8}
                showNodes
                strokeWidth={1.4}
              />
            </button>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                hapticLevelChange();
                setDraftBands([...DEFAULT_EQ]);
              }}
              className="h-8 px-3 border border-[#1c1c1f] hover:border-[#3f3f46] font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#71717a] hover:text-[#f4f4f5] cursor-pointer"
            >
              Flat
            </button>
            <button
              type="button"
              aria-pressed={isEditingCurve}
              onClick={() => setIsEditingCurve((open) => !open)}
              className={`h-8 px-3 border font-mono text-[10.5px] uppercase tracking-[0.06em] cursor-pointer ${
                isEditingCurve
                  ? "border-[#f4f4f5] bg-[#0a0a0c] text-[#f4f4f5]"
                  : "border-[#1c1c1f] hover:border-[#3f3f46] text-[#a1a1aa] hover:text-[#f4f4f5]"
              }`}
            >
              {isEditingCurve ? "Done Editing" : "Edit Curve"}
            </button>
            <button
              type="submit"
              className="h-8 px-4 bg-[#f4f4f5] text-black font-mono text-[10.5px] uppercase tracking-[0.06em] font-medium cursor-pointer"
            >
              Save
            </button>
          </div>
        </form>
      )}

      {/* Hairline-collapsed grid (zero rounding, zero shadows) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-px bg-[#1c1c1f] border-b border-[#1c1c1f]">
        {displayedPresets.map((preset, idx) => {
          const isLiveHwSlot =
            isRealme && activeEqPresetId !== null && idx === activeEqPresetId;
          const isDspSelected = !canMutate && selectedDspPresetId === preset.id;
          const isActive = activePreset?.id === preset.id || isLiveHwSlot;
          return (
            <div
              key={preset.id}
              className={`relative min-w-0 p-5 flex flex-col justify-between gap-4 transition-colors ${
                isActive ? "bg-[#0a0a0c]" : "bg-black"
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="presets-active-line"
                  transition={INDICATOR_SPRING}
                  aria-hidden="true"
                  className="absolute left-0 right-0 top-0 h-px bg-[#f4f4f5]"
                />
              )}

              <div>
                <div className="flex items-center justify-between font-mono text-[10px] mb-2">
                  <span className="text-[#52525b] tabular-nums">
                    {String(idx + 1).padStart(2, "0")}
                    {preset.isCustom ? " · CUSTOM" : isRealme ? ` · SLOT #${idx}` : ""}
                  </span>
                  <span
                    className={
                      isLiveHwSlot || isActive
                        ? "px-1.5 py-0.5 border border-[#3f3f46] bg-[#0a0a0c] text-[8.5px] uppercase tracking-[0.08em] text-[#f4f4f5]"
                        : "text-[#52525b] text-[9px] uppercase tracking-[0.08em]"
                    }
                  >
                    {isLiveHwSlot
                      ? telemetryStale
                        ? "ACTIVE ON BUDS · CACHED"
                        : "ACTIVE ON BUDS"
                      : isActive
                        ? "ACTIVE"
                        : isDspSelected
                          ? "DSP PREVIEW"
                          : !canMutate
                            ? "HOST DSP"
                            : ""}
                  </span>
                </div>

                <h3 className="text-[14px] font-medium text-[#f4f4f5] truncate">
                  {preset.label}
                </h3>
                <p className="text-[11.5px] text-[#71717a] mt-1 line-clamp-2 leading-snug">
                  {isLiveHwSlot
                    ? `Live hardware preset reported by T310 (0x010F eq_id=${activeEqPresetId}).`
                    : preset.description}
                </p>

                <div className="mt-4 h-12 border border-[#1c1c1f] bg-black px-1">
                  <EqCurveSvg
                    bands={preset.bands}
                    width={240}
                    height={46}
                    paddingX={8}
                    paddingY={7}
                    showNodes={false}
                    muted={!isActive && !isDspSelected}
                    strokeWidth={1.4}
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                {canMutate ? (
                  <motion.button
                    type="button"
                    whileTap={!canWriteEq || isEqUpdating || isActive ? undefined : TAP_SCALE}
                    disabled={!canWriteEq || isEqUpdating || isActive}
                    onClick={() => void commitEq([...preset.bands], preset.id)}
                    className={`flex-1 h-7 border font-mono text-[10px] uppercase tracking-[0.08em] transition-colors cursor-pointer disabled:cursor-not-allowed ${
                      isActive
                        ? "bg-[#f4f4f5] text-black border-[#f4f4f5]"
                        : "border-[#1c1c1f] text-[#a1a1aa] hover:border-[#f4f4f5] hover:text-[#f4f4f5] disabled:opacity-40"
                    }`}
                  >
                    {isActive ? "Applied" : "Apply"}
                  </motion.button>
                ) : (
                  <motion.button
                    type="button"
                    data-fx="custom"
                    whileTap={TAP_SCALE}
                    onClick={() => {
                      hapticLevelChange();
                      uiAudio.playTick();
                      setSelectedDspPresetId(preset.id);
                      setActiveTab("equalizer");
                    }}
                    className={`flex-1 h-7 border font-mono text-[10px] uppercase tracking-[0.08em] transition-colors cursor-pointer ${
                      isLiveHwSlot
                        ? "bg-[#f4f4f5] text-black border-[#f4f4f5] hover:bg-white"
                        : isDspSelected
                          ? "border-[#52525b] text-[#f4f4f5] bg-[#0a0a0c]"
                          : "border-[#1c1c1f] text-[#a1a1aa] hover:border-[#f4f4f5] hover:text-[#f4f4f5]"
                    }`}
                  >
                    {isLiveHwSlot ? "Active on Buds" : "Preview in DSP"}
                  </motion.button>
                )}

                <button
                  type="button"
                  disabled={!canMutate}
                  onClick={() =>
                    openCreatorWithBands(
                      preset.bands,
                      `${preset.label} Copy`,
                      preset.description,
                      true,
                    )
                  }
                  className="h-7 px-2.5 border border-[#1c1c1f] hover:border-[#3f3f46] font-mono text-[10px] uppercase text-[#71717a] hover:text-[#f4f4f5] cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  Dup
                </button>

                {preset.isCustom && (
                  <button
                    type="button"
                    onClick={() => deleteCustomPreset(preset.id)}
                    className="h-7 px-2.5 border border-[#1c1c1f] hover:border-[#dc2626] font-mono text-[10px] uppercase text-[#71717a] hover:text-[#dc2626] cursor-pointer"
                  >
                    Del
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

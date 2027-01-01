import { useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { EqCurveSvg } from "../EqCurveSvg";
import { useApp } from "../../context/AppContext";
import { getDeviceCapabilities, supportsMutatingControls } from "../../lib/deviceCapabilities";
import { hapticLevelChange } from "../../lib/haptics";
import { INDICATOR_SPRING, TAB_TRANSITION, TAP_SCALE } from "../../lib/motion";
import { uiAudio } from "../../lib/uiAudio";
import { findMatchingPreset, presetsForVendor } from "../../lib/presets";
import { formatSyncStatusLabel } from "../../lib/presetSync";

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
  const [showMacGuide, setShowMacGuide] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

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
    saveCustomPreset(name, description || "Custom 8-band profile.", eqBands);
    setName("");
    setDescription("");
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
            onClick={() => setShowCreator((open) => !open)}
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

          <div className="h-12 border border-[#1c1c1f] bg-black px-2">
            <EqCurveSvg
              bands={eqBands}
              width={600}
              height={48}
              paddingX={12}
              paddingY={8}
              showNodes
              strokeWidth={1.4}
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("equalizer")}
              className="h-8 px-3 border border-[#1c1c1f] hover:border-[#3f3f46] font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#a1a1aa] cursor-pointer"
            >
              Edit Curve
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
                    saveCustomPreset(
                      `${preset.label} Copy`,
                      preset.description,
                      preset.bands,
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

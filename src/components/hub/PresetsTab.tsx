import { useState, type FormEvent } from "react";
import { EqCurveSvg } from "../EqCurveSvg";
import { useApp } from "../../context/AppContext";
import { getDeviceCapabilities, supportsMutatingControls } from "../../lib/deviceCapabilities";
import { findMatchingPreset, presetsForVendor } from "../../lib/presets";

export function PresetsTab() {
  const {
    device,
    eqBands,
    activeEqPresetId,
    customPresets,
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

  const [showCreator, setShowCreator] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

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
      <div className="px-6 py-4 border-b border-[#1c1c1f] flex items-center justify-between gap-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a] tabular-nums">
            {canMutate ? "Local Library" : `${caps.vendorLabel} Reference`} ·{" "}
            {String(displayedPresets.length).padStart(2, "0")} Profiles
          </p>
          <h2 className="mt-1 text-[20px] font-medium tracking-[-0.025em] text-[#f4f4f5]">
            {canMutate ? "Presets" : "Presets (Reference Only)"}
          </h2>
        </div>

        <button
          type="button"
          disabled={!canMutate}
          onClick={() => setShowCreator((open) => !open)}
          className="h-8 px-3.5 bg-[#f4f4f5] text-black hover:bg-white font-mono text-[10.5px] uppercase tracking-[0.06em] font-medium transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
        >
          {showCreator ? "Close" : "New Preset"}
        </button>
      </div>

      {!canMutate && (
        <div className="px-6 py-2 border-b border-[#1c1c1f] bg-[#050506] font-mono text-[10px] uppercase tracking-[0.08em] text-[#a1a1aa] flex items-center justify-between gap-4 flex-wrap">
          <span>
            Local profile only · hardware writes disabled
            {caps.vendorLabel === "REALME"
              ? " — 0x0122 returned 0 custom HW slots on T310."
              : "."}
          </span>
          {isRealme && activeEqPresetId !== null && (
            <span className="text-[#f4f4f5]">
              Live HW 0x010F: #{activeEqPresetId}
            </span>
          )}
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
          const isActive = activePreset?.id === preset.id || isLiveHwSlot;
          return (
            <div
              key={preset.id}
              className={`relative min-w-0 p-5 flex flex-col justify-between gap-4 transition-colors ${
                isActive ? "bg-[#0a0a0c]" : "bg-black"
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 right-0 top-0 h-px bg-[#f4f4f5]"
                />
              )}

              <div>
                <div className="flex items-center justify-between font-mono text-[10px] mb-2">
                  <span className="text-[#52525b] tabular-nums">
                    {String(idx + 1).padStart(2, "0")}
                    {preset.isCustom ? " · CUSTOM" : ""}
                  </span>
                  <span className={isActive ? "text-[#f4f4f5]" : "text-[#52525b]"}>
                    {isLiveHwSlot
                      ? `LIVE HW #${activeEqPresetId}`
                      : isActive
                        ? "ACTIVE"
                        : !canMutate
                          ? "REFERENCE"
                          : ""}
                  </span>
                </div>

                <h3 className="text-[14px] font-medium text-[#f4f4f5] truncate">
                  {preset.label}
                </h3>
                <p className="text-[11.5px] text-[#71717a] mt-1 line-clamp-2 leading-snug">
                  {preset.description}
                </p>

                <div className="mt-4 h-12 border border-[#1c1c1f] bg-black px-1">
                  <EqCurveSvg
                    bands={preset.bands}
                    width={240}
                    height={46}
                    paddingX={8}
                    paddingY={7}
                    showNodes={false}
                    muted={!isActive}
                    strokeWidth={1.4}
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!canWriteEq || isEqUpdating || isActive}
                  onClick={() => void commitEq([...preset.bands], preset.id)}
                  className={`flex-1 h-7 border font-mono text-[10px] uppercase tracking-[0.08em] transition-colors cursor-pointer disabled:cursor-not-allowed ${
                    isActive
                      ? "bg-[#f4f4f5] text-black border-[#f4f4f5]"
                      : "border-[#1c1c1f] text-[#a1a1aa] hover:border-[#f4f4f5] hover:text-[#f4f4f5] disabled:opacity-40"
                  }`}
                >
                  {isActive ? "Applied" : canMutate ? "Apply" : "Read-only"}
                </button>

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

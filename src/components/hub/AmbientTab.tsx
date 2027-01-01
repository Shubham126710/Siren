import { useState } from "react";
import { motion } from "motion/react";
import { MacActionButton } from "../MacActionButton";
import { useApp } from "../../context/AppContext";
import {
  OPOV1_SWITCH_ID,
  setRealmeAncStrength,
  setRealmeSwitch,
} from "../../lib/audioBridge";
import { formatListeningEstimate } from "../../lib/battery";
import { hapticGeneric, hapticLevelChange } from "../../lib/haptics";
import { INDICATOR_SPRING, TAP_SCALE } from "../../lib/motion";
import { uiAudio } from "../../lib/uiAudio";
import {
  ancModeToCapability,
  canControlAnc,
  getDeviceCapabilities,
  isOpov1LiveCodec,
  supportsMutatingControls,
} from "../../lib/deviceCapabilities";
import type { AncMode } from "../../types/audio";

const MODES: readonly {
  id: AncMode;
  code: string;
  title: string;
  detail: string;
}[] = [
  {
    id: "noiseCanceling",
    code: "01",
    title: "Noise Canceling",
    detail:
      "Inverse-phase attenuation tuned for cabins, transit rumble, and desk acoustics.",
  },
  {
    id: "transparency",
    code: "02",
    title: "Transparency",
    detail:
      "Pass-through microphone routing for voices and environmental awareness.",
  },
  {
    id: "normal",
    code: "03",
    title: "Normal",
    detail:
      "Active processing disabled to maximize battery endurance and passive seal.",
  },
];

const STRENGTH_LABELS = [
  "Light",
  "Balanced",
  "Commute",
  "Deep",
  "Max",
] as const;

const ACTIVE_MODE_LABELS: Record<AncMode, string> = {
  noiseCanceling: "Noise Canceling",
  transparency: "Transparency",
  normal: "Normal · Passive",
};

export function AmbientTab() {
  const {
    device,
    telemetryCodec,
    ancMode,
    charging,
    dualConnections,
    experimentalWrites,
    opov1Switches,
    setOpov1SwitchLocal,
    rememberedAncStrength,
    setRememberedAncStrength,
    ancCycleMask,
    setAncCycleMask,
    isAncUpdating,
    changeAncMode,
    cycleAncMode,
    ambientPrefs,
    updateAmbientPrefs,
    pressedKey,
  } = useApp();

  const [opov1Msg, setOpov1Msg] = useState<string | null>(null);
  const [opov1Busy, setOpov1Busy] = useState(false);

  const handleSetT310Strength = async (byte: number, label: string) => {
    setRememberedAncStrength(byte);
    if (!isConnected || !experimentalWrites) {
      setOpov1Msg(`Saved ${label} (0x${byte.toString(16).padStart(2, "0")}) locally — unlock Exp ch.6 writes to transmit.`);
      return;
    }
    setOpov1Busy(true);
    setOpov1Msg(null);
    try {
      await setRealmeAncStrength(byte);
      hapticLevelChange();
      setOpov1Msg(`ACK 0x8404 OK · ANC strength → ${label}`);
    } catch (err) {
      setOpov1Msg(err instanceof Error ? err.message : String(err));
    } finally {
      setOpov1Busy(false);
    }
  };

  const handleToggleT310Switch = async (key: "wind" | "voice", switchId: number, label: string) => {
    const next = !opov1Switches[key];
    if (!isConnected || !experimentalWrites) {
      setOpov1Msg(`${label} (0x${switchId.toString(16).padStart(2, "0")}) requires Exp ch.6 writes unlocked.`);
      return;
    }
    setOpov1Busy(true);
    setOpov1Msg(null);
    try {
      await setRealmeSwitch(switchId, next);
      setOpov1SwitchLocal(key, next);
      hapticGeneric();
      setOpov1Msg(`ACK 0x8403 OK · ${label} ${next ? "ON" : "OFF"}`);
    } catch (err) {
      setOpov1Msg(err instanceof Error ? err.message : String(err));
    } finally {
      setOpov1Busy(false);
    }
  };

  const toggleMaskBit = (bit: number) => {
    const next = ancCycleMask ^ bit;
    if (next === 0) return; // keep at least one mode in cycle
    hapticGeneric();
    setAncCycleMask(next);
  };

  const isConnected = device?.isConnected ?? false;
  const capabilities = getDeviceCapabilities(device?.model);
  const isOpov1Live = isConnected && isOpov1LiveCodec(telemetryCodec);
  const isWritable = supportsMutatingControls(capabilities.supportStatus);
  const isVerifiedAnc = capabilities.supportsAncControl === true && !isWritable;
  const isExperimentalAnc =
    !isVerifiedAnc && capabilities.supportStatus === "probe_only" && experimentalWrites;
  const canUseAncMatrix = canControlAnc(capabilities, experimentalWrites);
  const canControl = isConnected && canUseAncMatrix;
  const visibleModes =
    isExperimentalAnc || isVerifiedAnc
      ? MODES
      : MODES.filter((m) =>
          capabilities.ancModes.includes(ancModeToCapability(m.id)),
        );
  const strengthActive =
    capabilities.supportsAncStrength && ancMode === "noiseCanceling" && isConnected;
  const windActive = capabilities.supportsWindNoiseReduction && isConnected;
  const showTuningRows =
    capabilities.supportsAncStrength || capabilities.supportsWindNoiseReduction;
  const batteryKnown =
    isConnected && device !== null && device.batteryReported !== false;
  const batteryPercent = device
    ? Math.round((device.batteryLeft + device.batteryRight) / 2)
    : 0;
  const estBatteryLeft = batteryKnown
    ? formatListeningEstimate({
        model: device?.model,
        batteryPercent,
        ancMode,
        isConnected,
        charging,
        dualConnections: capabilities.supportsDualConnections && dualConnections,
      })
    : "Not reported";
  const ncControl = capabilities.controls.find(
    (ctrl) => ctrl.category === "Noise Control",
  );

  return (
    <div className="h-full flex flex-col bg-black">
      <div className="px-6 py-4 border-b border-[#1c1c1f] flex items-center justify-between gap-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a]">
            Acoustic Isolation Matrix
          </p>
          <h2 className="mt-1 text-[20px] font-medium tracking-[-0.025em] text-[#f4f4f5]">
            Ambient Sound
          </h2>
        </div>

        {canControl ? (
          <div className="flex items-center gap-2">
            {isExperimentalAnc && (
              <span className="h-7 px-2 border border-[#3f2a0f] bg-[#0a0702] inline-flex items-center font-mono text-[9px] uppercase tracking-[0.1em] text-[#fbbf24]">
                Experimental · ch.6
              </span>
            )}
            <MacActionButton
              label="Cycle Mode"
              keycap="⌘⇧A"
              keyActive={pressedKey === "⌘⇧A"}
              disabled={isAncUpdating}
              className="h-8 px-3 text-[11px]"
              onClick={() => void cycleAncMode()}
            />
          </div>
        ) : (
          <span className="h-7 px-2.5 border border-[#27272a] bg-[#0a0a0c] inline-flex items-center font-mono text-[9.5px] uppercase tracking-[0.1em] text-[#a1a1aa]">
            Read-only · {capabilities.supportStatus === "probe_only" ? "Probe Only" : "Unavailable"}
          </span>
        )}
      </div>

      {/* Hairline-ruled mode matrix filtered by device capabilities — never claim optimistic Normal on PROBE ONLY */}
      {canUseAncMatrix ? (
        <div
          className={`grid grid-cols-1 border-b border-[#1c1c1f] divide-y md:divide-y-0 md:divide-x divide-[#1c1c1f] ${
            !showTuningRows ? "flex-1 min-h-[250px]" : ""
          } ${
            visibleModes.length === 1
              ? "md:grid-cols-1"
              : visibleModes.length === 2
                ? "md:grid-cols-2"
                : "md:grid-cols-3"
          }`}
        >
          {visibleModes.map(({ id, code, title, detail }) => {
            const active = ancMode === id;
            return (
              <motion.button
                key={id}
                type="button"
                data-fx="custom"
                whileTap={canControl && !isAncUpdating ? TAP_SCALE : undefined}
                disabled={!canControl || isAncUpdating}
                onClick={() => {
                  if (!active) void changeAncMode(id);
                }}
                className={`relative p-6 flex flex-col justify-between text-left transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                  !showTuningRows ? "min-h-[250px]" : "min-h-[210px]"
                } ${active ? "bg-[#0a0a0c]" : "hover:bg-[#050506]"}`}
              >
                {active && (
                  <motion.span
                    layoutId="ambient-active-line"
                    transition={INDICATOR_SPRING}
                    aria-hidden="true"
                    className="absolute left-0 right-0 top-0 h-px bg-[#f4f4f5]"
                  />
                )}
                <div>
                  <div className="flex items-center justify-between mb-6 font-mono text-[10px] tabular-nums">
                    <span className={active ? "text-[#f4f4f5]" : "text-[#52525b]"}>
                      {code}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[#71717a]">
                      <span
                        className="w-1.5 h-1.5"
                        style={{
                          backgroundColor: active ? "#f4f4f5" : "#27272a",
                        }}
                      />
                      {active ? "ACTIVE" : "STANDBY"}
                    </span>
                  </div>

                  <h3 className="text-[16px] font-medium tracking-[-0.015em] text-[#f4f4f5]">
                    {title}
                  </h3>
                </div>

                <p className="text-[12px] leading-relaxed text-[#71717a] mt-6">
                  {detail}
                </p>
              </motion.button>
            );
          })}
        </div>
      ) : (
        <section className="flex-1 min-h-[250px] border-b border-[#1c1c1f] p-8 flex flex-col justify-center bg-black">
          <div className="max-w-[520px]">
            <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#52525b]">
              {capabilities.modelId} · {capabilities.supportStatus === "probe_only" ? "PROBE ONLY" : "READ-ONLY"}
            </p>
            <h3 className="mt-2 text-[22px] font-normal tracking-[-0.025em] text-[#f4f4f5]">
              Active Mode: Not reported
            </h3>
            <p className="mt-3 text-[12.5px] leading-relaxed text-[#71717a]">
              {capabilities.vendorLabel === "REALME"
                ? "Live ANC, Transparency, and Normal mode telemetry and switching are unverified on realme Buds T310. Use the realme Link app for verified control, or enable Experimental Writes (OPOv1 ch.6) in Settings / Diagnostics."
                : "Live ambient sound mode telemetry and switching are unavailable for this Bluetooth headset."}
            </p>
          </div>
        </section>
      )}

      {/* Capability-gated tuning rows — unsupported hardware toggles are omitted completely */}
      {showTuningRows ? (
        <div className="divide-y divide-[#1c1c1f]">
          {capabilities.supportsAncStrength && (
            <div className={`px-6 py-6 ${strengthActive ? "opacity-100" : "opacity-40"}`}>
              <div className="flex items-baseline justify-between mb-4 gap-4">
                <div>
                  <h3 className="text-[13px] font-medium text-[#f4f4f5]">
                    Attenuation Strength
                  </h3>
                  <p className="font-mono text-[10.5px] text-[#52525b] mt-0.5">
                    {ancMode === "noiseCanceling"
                      ? "Adjust active noise cancellation depth"
                      : "Enable Noise Canceling to adjust strength"}
                  </p>
                </div>
                <span className="font-mono text-[12px] tabular-nums text-[#f4f4f5]">
                  {ambientPrefs.ancStrength} / 5 · {STRENGTH_LABELS[ambientPrefs.ancStrength - 1]}
                </span>
              </div>

              <input
                type="range"
                min={1}
                max={5}
                step={1}
                disabled={!strengthActive}
                value={ambientPrefs.ancStrength}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  if (next !== ambientPrefs.ancStrength) {
                    hapticLevelChange();
                    uiAudio.playTick();
                  }
                  updateAmbientPrefs({ ancStrength: next });
                }}
                aria-label="Noise Cancellation Strength"
                className="hairline-range w-full"
              />

              <div className="flex justify-between mt-3 font-mono text-[10px] text-[#52525b] tabular-nums">
                {STRENGTH_LABELS.map((label, idx) => (
                  <span
                    key={label}
                    className={
                      ambientPrefs.ancStrength === idx + 1 ? "text-[#f4f4f5]" : undefined
                    }
                  >
                    0{idx + 1} {label}
                  </span>
                ))}
              </div>
            </div>
          )}

          {capabilities.supportsWindNoiseReduction && (
            <div className="px-6 py-5 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-[13px] font-medium text-[#f4f4f5]">
                  Wind Noise Reduction
                </h3>
                <p className="font-mono text-[10.5px] text-[#52525b] mt-0.5">
                  High-pass feedforward microphone attenuation
                </p>
              </div>

              <button
                type="button"
                role="switch"
                data-fx="custom"
                aria-checked={ambientPrefs.windReduction}
                disabled={!windActive}
                onClick={() => {
                  const next = !ambientPrefs.windReduction;
                  hapticGeneric();
                  uiAudio.playToggle(next);
                  updateAmbientPrefs({ windReduction: next });
                }}
                className={`h-8 px-3.5 border font-mono text-[10.5px] uppercase tracking-[0.08em] transition-colors cursor-pointer disabled:opacity-35 ${
                  ambientPrefs.windReduction
                    ? "bg-[#f4f4f5] text-black border-[#f4f4f5]"
                    : "bg-black text-[#71717a] border-[#1c1c1f] hover:border-[#3f3f46]"
                }`}
              >
                {ambientPrefs.windReduction ? "On" : "Off"}
              </button>
            </div>
          )}
        </div>
      ) : (
        <section className="shrink-0 bg-black">
          <div className="px-6 py-3 border-b border-[#1c1c1f] flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.12em]">
            <span className="text-[#71717a]">Hardware Acoustic Profile</span>
            <span className="text-[#52525b] tabular-nums">
              {capabilities.modelId} ·{" "}
              {isVerifiedAnc && isOpov1Live
                ? "VERIFIED · OPOv1 ch.6"
                : canControl
                  ? "FIXED HARDWARE MODES"
                  : "PROBE ONLY · READ-ONLY"}
            </span>
          </div>

          <div
            className={`grid grid-cols-1 gap-px bg-[#1c1c1f] ${
              isWritable || isVerifiedAnc ? "md:grid-cols-3" : "md:grid-cols-2"
            }`}
          >
            <div className="bg-black px-6 py-5 min-w-0">
              <div className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#52525b]">
                Active Mode
              </div>
              <div className="mt-1.5 text-[15px] font-medium tracking-[-0.015em] text-[#f4f4f5] truncate">
                {!isConnected
                  ? "—"
                  : isWritable || isVerifiedAnc
                    ? ACTIVE_MODE_LABELS[ancMode]
                    : "Not reported"}
              </div>
              <div className="mt-1 font-mono text-[10px] text-[#52525b]">
                {!isConnected
                  ? "Headset offline"
                  : isVerifiedAnc
                    ? "Verified via OPOv1 ch.6 (0x0404)"
                    : !isWritable && capabilities.vendorLabel === "REALME"
                      ? "Unverified on T310 — use the realme Link app for ANC/Transparency changes"
                      : `${device?.name ?? capabilities.displayName}`}
              </div>
            </div>

            <div className="bg-black px-6 py-5 min-w-0">
              <div className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#52525b]">
                Estimated Battery Left
              </div>
              <div className="mt-1.5 text-[15px] font-medium tracking-[-0.015em] text-[#f4f4f5] tabular-nums">
                {estBatteryLeft}
              </div>
              <div className="mt-1 font-mono text-[10px] text-[#52525b] tabular-nums">
                {!isConnected
                  ? "Reconnect to estimate"
                  : !batteryKnown
                    ? "Battery not reported by OS"
                    : `${batteryPercent}%${
                        capabilities.supportsDualConnections && dualConnections
                          ? " · Dual ON"
                          : ""
                      } · ${capabilities.batteryHours[ancModeToCapability(ancMode)]}h rated`}
              </div>
            </div>

            {(isWritable || isVerifiedAnc) && (
              <div className="bg-black px-6 py-5 min-w-0">
                <div className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#52525b]">
                  Physical Control
                </div>
                <div className="mt-1.5 flex items-center gap-2 min-w-0 flex-wrap">
                  {ncControl ? (
                    <>
                      <span className="text-[13px] text-[#a1a1aa] whitespace-nowrap">
                        Cycle modes on headset:
                      </span>
                      <kbd className="font-mono text-[10px] px-1.5 py-0.5 border border-[#27272a] bg-[#0a0a0c] text-[#f4f4f5] whitespace-nowrap shrink-0">
                        {ncControl.gesture}
                      </kbd>
                    </>
                  ) : (
                    <span className="text-[13px] text-[#71717a]">
                      Not mapped
                    </span>
                  )}
                </div>
                <div className="mt-1 font-mono text-[10px] text-[#52525b]">
                  Direct hardware toggle
                </div>
              </div>
            )}
          </div>

          {capabilities.vendorLabel === "REALME" && (
            <div className="border-t border-[#1c1c1f] px-6 py-4 space-y-3 bg-[#050506]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#71717a]">
                    OPOv1 ANC Depth & Switches (0x0404 / 0x0403)
                  </div>
                  <div className="font-mono text-[10px] text-[#52525b] mt-0.5">
                    Remembered strength &amp; cycle mask persist locally; writes require Exp ch.6 unlocked.
                  </div>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      [0x04, "Min 0x04"],
                      [0x10, "Mod 0x10"],
                      [0x08, "Max 0x08"],
                    ] as const
                  ).map(([byte, label]) => {
                    const active = rememberedAncStrength === byte;
                    return (
                      <button
                        key={byte}
                        type="button"
                        disabled={opov1Busy}
                        onClick={() => void handleSetT310Strength(byte, label)}
                        className={`h-6 px-2.5 border font-mono text-[9px] uppercase tracking-[0.06em] cursor-pointer disabled:opacity-40 ${
                          active
                            ? "bg-[#f4f4f5] text-black border-[#f4f4f5]"
                            : "bg-black text-[#a1a1aa] border-[#27272a] hover:border-[#f4f4f5]"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#141417]">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(opov1Switches.wind)}
                    disabled={opov1Busy}
                    onClick={() =>
                      void handleToggleT310Switch("wind", OPOV1_SWITCH_ID.wind, "Wind Reduction")
                    }
                    className={`h-6 px-2.5 border font-mono text-[9px] uppercase tracking-[0.06em] cursor-pointer disabled:opacity-40 ${
                      opov1Switches.wind
                        ? "bg-[#f4f4f5] text-black border-[#f4f4f5]"
                        : "bg-black text-[#71717a] border-[#27272a] hover:border-[#f4f4f5]"
                    }`}
                  >
                    Wind (0x1A): {opov1Switches.wind ? "On" : "Off"}
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(opov1Switches.voice)}
                    disabled={opov1Busy}
                    onClick={() =>
                      void handleToggleT310Switch("voice", OPOV1_SWITCH_ID.voice, "Voice Enhance")
                    }
                    className={`h-6 px-2.5 border font-mono text-[9px] uppercase tracking-[0.06em] cursor-pointer disabled:opacity-40 ${
                      opov1Switches.voice
                        ? "bg-[#f4f4f5] text-black border-[#f4f4f5]"
                        : "bg-black text-[#71717a] border-[#27272a] hover:border-[#f4f4f5]"
                    }`}
                  >
                    Voice (0x09): {opov1Switches.voice ? "On" : "Off"}
                  </button>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap font-mono text-[9px] uppercase tracking-[0.06em]">
                  <span className="text-[#52525b] mr-1">Cycle Mask:</span>
                  {(
                    [
                      [0x01, "Normal"],
                      [0x02, "Trans"],
                      [0x04, "ANC"],
                    ] as const
                  ).map(([bit, label]) => {
                    const on = (ancCycleMask & bit) !== 0;
                    return (
                      <button
                        key={bit}
                        type="button"
                        onClick={() => toggleMaskBit(bit)}
                        className={`h-5 px-2 border cursor-pointer ${
                          on
                            ? "border-[#f4f4f5] text-[#f4f4f5] bg-[#0a0a0c]"
                            : "border-[#1c1c1f] text-[#52525b] bg-black"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {opov1Msg && (
                <div className="font-mono text-[9.5px] text-[#a1a1aa]">{opov1Msg}</div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

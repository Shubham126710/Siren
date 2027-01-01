import { EqCurveSvg } from "../EqCurveSvg";
import { HardwareRender } from "../HardwareRender";
import { Keycap } from "../MacActionButton";
import { TickBatteryMeter } from "../TickBatteryMeter";
import { VolumeTickBar } from "../VolumeTickBar";
import { useApp } from "../../context/AppContext";
import { isTauriRuntime } from "../../lib/audioBridge";
import { formatListeningEstimate } from "../../lib/battery";
import {
  canControlAnc,
  formatSupportBadge,
  getDeviceCapabilities,
  isOpov1LiveCodec,
  supportsMutatingControls,
} from "../../lib/deviceCapabilities";
import { findMatchingPreset, MOCK_DEVICES } from "../../lib/presets";

function formatHours(percent: number, fullHours: number): string {
  const totalMinutes = Math.round((Math.max(0, percent) / 100) * fullHours * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

/**
 * Hardware-first Overview dashboard:
 * monumental battery numeral + studio monochrome product render on #000000,
 * sharp vertical tick-bar battery meters, and 3-column bottom telemetry strip.
 * Zero inspector clutter, zero ParticleAgent bust, zero glow or gradients.
 */
export function OverviewTab() {
  const {
    device,
    telemetryCodec,
    pairedRssi,
    selectedDeviceId,
    ancMode,
    eqBands,
    allPresets,
    charging,
    dualConnections,
    isLoading,
    isEqBypassed,
    isAncUpdating,
    cycleAncMode,
    setActiveTab,
    openFindMyDevice,
    ambientPrefs,
    pressedKey,
  } = useApp();

  if (isLoading) {
    return (
      <div className="h-full flex items-center justify-center bg-black">
        <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#52525b]">
          Reading hardware state…
        </span>
      </div>
    );
  }

  const isConnected = device?.isConnected ?? false;
  const batteryKnown =
    isConnected && device !== null && device.batteryReported !== false;
  const hasPerBudBattery =
    device !== null &&
    (device.batteryCase !== null || device.batteryLeft !== device.batteryRight);
  const deviceMeta = MOCK_DEVICES.find((item) => item.id === selectedDeviceId);
  const formFactor = deviceMeta?.formFactor ?? (hasPerBudBattery ? "Earbuds" : "Over-Ear");
  const headlineBattery = device
    ? Math.round((device.batteryLeft + device.batteryRight) / 2)
    : 0;
  const isLowBattery =
    batteryKnown && !charging && headlineBattery <= 20;
  const listeningEstimate = batteryKnown
    ? formatListeningEstimate({
        model: device?.model,
        batteryPercent: headlineBattery,
        ancMode,
        isConnected,
        charging,
        dualConnections,
      })
    : "Not reported";

  const meterKey = `${selectedDeviceId}-${isConnected}`;
  const activePreset = findMatchingPreset(eqBands, allPresets);
  const capabilities = getDeviceCapabilities(device?.model);
  const canMutate = supportsMutatingControls(capabilities.supportStatus);
  const canAnc = canControlAnc(capabilities);
  const isOpov1Live = isConnected && isOpov1LiveCodec(telemetryCodec);
  const supportBadge =
    capabilities.supportStatus !== "verified"
      ? isOpov1Live
        ? "OPOv1 LIVE"
        : formatSupportBadge(capabilities.supportStatus)
      : null;
  const ancLabel =
    ancMode === "noiseCanceling"
      ? capabilities.supportsAncStrength
        ? `Cancelling · Lvl ${ambientPrefs.ancStrength}/5`
        : "Noise Canceling"
      : ancMode === "transparency"
        ? "Transparency"
        : "Normal · Passive";

  const isTauri = isTauriRuntime();
  const channelMatch = telemetryCodec.match(/ch\.(\d+)/i);
  const liveCodecPrefix = telemetryCodec.split("·")[0]?.trim() || "";
  const connectionLine = !isConnected
    ? "Disconnected"
    : isTauri
      ? liveCodecPrefix && !liveCodecPrefix.toLowerCase().includes("idle")
        ? `Connected via ${liveCodecPrefix}`
        : "Connected · Codec not reported"
      : "Browser Preview";
  const hasRealRssi = pairedRssi !== null && pairedRssi < 0;
  const secondMeterLabel = isTauri && !hasRealRssi ? "Link" : "Signal";
  const secondMeterPercent = !isConnected
    ? 0
    : isTauri
      ? hasRealRssi
        ? Math.max(0, Math.min(100, Math.round((pairedRssi + 100) * 2)))
        : 100
      : selectedDeviceId === "space-q45"
        ? 88
        : selectedDeviceId === "liberty-4-nc"
          ? 82
          : selectedDeviceId === "q20i"
            ? 74
            : 68;
  const secondMeterEstimate = !isConnected
    ? "Offline"
    : isTauri
      ? hasRealRssi
        ? `${pairedRssi} dBm`
        : channelMatch
          ? `RFCOMM ch.${channelMatch[1]}`
          : "Connected"
      : deviceMeta?.signalLabel.split("·")[1]?.trim() ?? "—";

  return (
    <div className="h-full min-h-0 grid grid-rows-[minmax(0,1fr)_auto_minmax(104px,124px)] overflow-hidden overflow-y-hidden gap-0 bg-black">
      {/* Row 1: Compact Hero + Studio Hardware Render */}
      <section className="grid grid-cols-12 items-center border-b border-[#1c1c1f] px-6 py-2 min-h-0 min-w-0 overflow-hidden">
        <div className="col-span-6 min-w-0 min-h-0 overflow-hidden flex flex-col justify-center">
          <div className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#71717a] mb-2 inline-flex items-center gap-2 flex-wrap">
            <span
              className="w-1.5 h-1.5"
              style={{ backgroundColor: isConnected ? "#f4f4f5" : "#3f3f46" }}
            />
            <span>{device?.name ?? "No Device"}</span>
            {supportBadge && (
              <span className="px-1.5 py-0.5 border border-[#27272a] bg-[#0a0a0c] text-[9px] tracking-[0.1em] text-[#a1a1aa]">
                {supportBadge}
              </span>
            )}
            <button
              type="button"
              onClick={openFindMyDevice}
              className="px-1.5 py-0.5 border border-[#1c1c1f] hover:border-[#f4f4f5] bg-black text-[9px] tracking-[0.1em] text-[#a1a1aa] hover:text-[#f4f4f5] transition-colors cursor-pointer"
            >
              Locate
            </button>
          </div>

          <div className="flex items-end gap-3 flex-wrap">
            <div
              className={`text-[92px] leading-[0.88] font-light tracking-[-0.055em] tabular-nums ${
                batteryKnown ? "text-[#f4f4f5]" : "text-[#52525b]"
              }`}
            >
              {batteryKnown ? (
                <>
                  {headlineBattery}
                  <span className="text-[46px] text-[#71717a] ml-1 font-light">%</span>
                </>
              ) : (
                "—"
              )}
            </div>

            {isLowBattery && (
              <span className="mb-2 px-2 py-0.5 border border-[#78350f] bg-[#140d04] font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#fbbf24]">
                Low Battery
              </span>
            )}
          </div>

          <p className="mt-2.5 text-[12.5px] text-[#a1a1aa] tracking-[-0.01em] truncate">
            {formFactor === "Earbuds" ? "Earbuds" : "Headphones"} · {connectionLine}
            {isConnected && !batteryKnown ? " · Battery not reported" : ""}
          </p>
        </div>

        <div className="col-span-6 min-w-0 h-full min-h-0 flex items-center justify-center bg-black overflow-hidden py-1">
          <HardwareRender
            deviceId={selectedDeviceId}
            name={device?.name ?? "Bluetooth Headset"}
            formFactor={formFactor}
            className="w-full h-full max-h-[260px] max-w-[380px]"
          />
        </div>
      </section>

      {/* Row 2: Segmented Precision Battery, Link & Volume Meters (sharp 2px vertical ticks) */}
      <section className="shrink-0 px-6 py-0.5 border-b border-[#1c1c1f] divide-y divide-[#141417] min-w-0">
        {hasPerBudBattery ? (
          <>
            <TickBatteryMeter
              label="Left Bud"
              percent={device?.batteryLeft ?? 0}
              estimate={formatHours(device?.batteryLeft ?? 0, 7.5)}
              muted={!isConnected}
              alert={isConnected && !charging && (device?.batteryLeft ?? 0) <= 20}
              sequenceKey={meterKey}
            />
            <TickBatteryMeter
              label="Right Bud"
              percent={device?.batteryRight ?? 0}
              estimate={formatHours(device?.batteryRight ?? 0, 7.5)}
              muted={!isConnected}
              alert={isConnected && !charging && (device?.batteryRight ?? 0) <= 20}
              sequenceKey={meterKey}
            />
            {device?.batteryCase !== null && device?.batteryCase !== undefined && (
              <TickBatteryMeter
                label="Case"
                percent={device.batteryCase}
                estimate={formatHours(device.batteryCase, 36)}
                muted={!isConnected}
                sequenceKey={meterKey}
              />
            )}
          </>
        ) : (
          <>
            <TickBatteryMeter
              label="Battery"
              percent={batteryKnown ? headlineBattery : 0}
              estimate={batteryKnown ? listeningEstimate : "Not reported"}
              muted={!batteryKnown}
              alert={isLowBattery}
              sequenceKey={meterKey}
            />
            <TickBatteryMeter
              label={secondMeterLabel}
              percent={secondMeterPercent}
              estimate={secondMeterEstimate}
              muted={!isConnected}
              sequenceKey={meterKey}
            />
          </>
        )}
        <VolumeTickBar />
      </section>

      {/* Row 3: Grounded 3-Column Bottom Telemetry Strip */}
      <section className="min-h-0 grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#1c1c1f] overflow-hidden">
        {/* Cell 1: Listening Time Left */}
        <div className="px-6 py-3 flex flex-col justify-between bg-black min-h-0 min-w-0 overflow-hidden">
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a] truncate">
            Listening Time Left
          </span>
          <div className="min-w-0">
            <div
              className={`text-[28px] font-light tracking-[-0.03em] tabular-nums leading-none ${
                batteryKnown ? "text-[#f4f4f5]" : "text-[#52525b]"
              }`}
            >
              {batteryKnown ? listeningEstimate : "—"}
            </div>
            <p className="mt-1.5 font-mono text-[10px] text-[#52525b] truncate whitespace-nowrap">
              {!isConnected
                ? "Device offline"
                : !batteryKnown
                  ? "Battery not reported"
                  : charging
                    ? "Connected to power"
                    : `Based on ${device?.model ?? "model"} · ${
                        canMutate
                          ? ancMode === "noiseCanceling"
                            ? "ANC"
                            : ancMode === "transparency"
                              ? "Transparency"
                              : "Normal"
                          : "rated normal"
                      }${capabilities.supportsDualConnections && dualConnections ? " · Dual" : ""}`}
            </p>
          </div>
        </div>

        {/* Cell 2: Noise Mode + [⌘⇧A] */}
        <button
          type="button"
          disabled={!isConnected || !canAnc || isAncUpdating}
          onClick={() => void cycleAncMode()}
          className="px-6 py-3 flex flex-col justify-between text-left bg-black hover:bg-[#050506] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed min-h-0 min-w-0 overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 w-full min-w-0">
            <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a] truncate">
              Noise Mode
            </span>
            {canAnc ? (
              <Keycap active={pressedKey === "⌘⇧A"}>⌘⇧A</Keycap>
            ) : (
              <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-[#52525b] shrink-0">
                Read-only
              </span>
            )}
          </div>
          <div className="min-w-0">
            <div className="text-[20px] font-normal tracking-[-0.02em] text-[#f4f4f5] truncate">
              {!isConnected ? "—" : canAnc ? ancLabel : "Not reported"}
            </div>
            <p className="mt-1.5 font-mono text-[10px] text-[#52525b] truncate whitespace-nowrap">
              {!canAnc
                ? "Probe only · writes disabled"
                : isAncUpdating
                  ? "Updating…"
                  : "Click or press ⌘⇧A to cycle"}
            </p>
          </div>
        </button>

        {/* Cell 3: Active EQ Profile + flat hairline mini-curve */}
        <button
          type="button"
          onClick={() => setActiveTab("equalizer")}
          className="px-6 py-3 flex flex-col justify-between text-left bg-black hover:bg-[#050506] transition-colors cursor-pointer min-h-0 min-w-0 overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 w-full min-w-0">
            <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a] truncate">
              Active EQ Profile
            </span>
            <span className="font-mono text-[10px] text-[#52525b] shrink-0">
              {!canMutate ? "READ-ONLY" : isEqBypassed ? "BYPASSED" : "EDIT →"}
            </span>
          </div>

          <div className="w-full min-w-0">
            <div className="text-[16px] font-normal tracking-[-0.015em] text-[#f4f4f5] mb-1.5 truncate">
              {!canMutate
                ? "Not reported"
                : isEqBypassed
                  ? "Bypassed (Flat)"
                  : activePreset
                    ? activePreset.label
                    : "Custom"}
            </div>
            <div className="h-9 w-full border-t border-b border-[#1c1c1f]">
              <EqCurveSvg
                bands={canMutate ? eqBands : [0, 0, 0, 0, 0, 0, 0, 0]}
                width={260}
                height={34}
                paddingX={6}
                paddingY={5}
                showNodes={false}
                muted={!isConnected || isEqBypassed || !canMutate}
                strokeWidth={1.35}
              />
            </div>
          </div>
        </button>
      </section>
    </div>
  );
}

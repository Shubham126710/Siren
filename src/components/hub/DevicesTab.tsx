import { useEffect, useState } from "react";
import { HardwareRender } from "../HardwareRender";
import { useApp } from "../../context/AppContext";
import {
  isTauriRuntime,
  listPairedAudioDevices,
  type PairedAudioDevice,
} from "../../lib/audioBridge";
import {
  formatFeatureLevel,
  formatSupportBadge,
  getDeviceCapabilities,
  type HardwareControlCategory,
} from "../../lib/deviceCapabilities";
import { MOCK_DEVICES } from "../../lib/presets";
import type { DeviceProfileId } from "../../types/audio";

const CATEGORY_ORDER: readonly HardwareControlCategory[] = [
  "Playback",
  "Calls",
  "Noise Control",
  "Power & Pairing",
];

function inferProfileId(name: string, model: string): DeviceProfileId {
  const hay = `${name} ${model}`.toLowerCase();
  if (hay.includes("t310") || hay.includes("realme")) return "realme-t310";
  if (hay.includes("q20i") || hay.includes("a3004")) return "q20i";
  if (hay.includes("liberty 4") || hay.includes("a3947")) return "liberty-4-nc";
  if (hay.includes("q30") || hay.includes("a3028")) return "life-q30";
  return "space-q45";
}

export function DevicesTab() {
  const {
    device,
    primaryHost,
    selectedDeviceId,
    dualConnections,
    secondaryDevice,
    isDualUpdating,
    toggleDualConnections,
    isSwitchingDevice,
    isConnUpdating,
    switchDevice,
    toggleConnection,
  } = useApp();

  const [showPairHint, setShowPairHint] = useState(false);
  const [pairedSoundcore, setPairedSoundcore] = useState<PairedAudioDevice[]>([]);
  const isConnected = device?.isConnected ?? false;
  const secondaryConnected = secondaryDevice.connected;
  const secondaryKnown = secondaryDevice.known === true;
  const primaryLabel = !isConnected
    ? "Disconnected"
    : primaryHost?.trim()
      ? primaryHost.trim()
      : "Local Host · Connected";
  const secondaryLabel = secondaryDevice.name?.trim()
    ? `${secondaryDevice.name.trim()} · Connected`
    : "Secondary Host · Connected";
  const secondaryDisplay = !isConnected
    ? "Offline"
    : !dualConnections
      ? "Disabled"
      : isDualUpdating
        ? "Checking…"
        : secondaryConnected
          ? secondaryLabel
          : secondaryKnown
            ? "Ready to pair"
            : "Unknown (not reported)";

  useEffect(() => {
    if (secondaryConnected) setShowPairHint(false);
  }, [secondaryConnected]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    void listPairedAudioDevices()
      .then((list) => {
        if (active) {
          setPairedSoundcore(
            list.filter((d) => {
              const hay = `${d.name} ${d.model}`.toLowerCase();
              return (
                d.isSoundcore ||
                d.vendor === "soundcore" ||
                d.vendor === "realme" ||
                hay.includes("realme") ||
                hay.includes("t310")
              );
            }),
          );
        }
      })
      .catch(() => {
        // Keep active device visible even if enumeration fails transiently
      });
    return () => {
      active = false;
    };
  }, [device?.isConnected, device?.model]);

  const activeModel = device?.model ?? "UNKNOWN";
  const capabilities = getDeviceCapabilities(activeModel);
  const activeMeta = MOCK_DEVICES.find((m) => m.id === selectedDeviceId);
  const formFactor =
    device?.batteryCase !== null && device?.batteryCase !== undefined
      ? "Earbuds"
      : activeMeta?.formFactor ?? "Over-Ear";

  const liveBattery =
    device && isConnected && device.batteryReported !== false
      ? Math.round((device.batteryLeft + device.batteryRight) / 2)
      : null;
  const liveFirmware =
    device?.firmware && device.firmware !== "—" ? device.firmware : "—";
  const isUnverifiedControls = capabilities.controlsVerified === false;

  // Group controls strictly from registry in consistent category order
  const groupedControls = CATEGORY_ORDER.map((category) => ({
    category,
    items: capabilities.controls.filter((c) => c.category === category),
  })).filter((group) => group.items.length > 0);

  // Only show a secondary switcher when >1 Soundcore device is paired (or in browser demo mode).
  const switcherItems = isTauriRuntime()
    ? pairedSoundcore.length > 1
      ? pairedSoundcore.map((p) => ({
          id: inferProfileId(p.name, p.model),
          name: p.name,
          model: p.model,
          status: p.isConnected ? "CONNECTED" : "PAIRED",
        }))
      : []
    : MOCK_DEVICES.map((m) => ({
        id: m.id,
        name: m.name,
        model: m.model,
        status: m.id === selectedDeviceId ? (isConnected ? "CONNECTED" : "OFFLINE") : "DEMO",
      }));

  return (
    <div className="h-full min-h-0 w-full min-w-0 flex flex-col bg-black lg:overflow-hidden">
      {/* Header */}
      <div className="shrink-0 px-6 py-3 border-b border-[#1c1c1f] flex items-center justify-between gap-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a] tabular-nums">
            Active Hardware · {device?.model ?? "—"}
          </p>
          <h2 className="mt-0.5 text-[20px] font-medium tracking-[-0.025em] text-[#f4f4f5]">
            Devices
          </h2>
        </div>

        <button
          type="button"
          disabled={isConnUpdating}
          onClick={() => void toggleConnection()}
          className="h-8 px-3.5 border border-[#1c1c1f] hover:border-[#f4f4f5] font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#f4f4f5] inline-flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-40"
        >
          <span
            className="w-1.5 h-1.5"
            style={{ backgroundColor: isConnected ? "#f4f4f5" : "#3f3f46" }}
          />
          <span>{isConnected ? "Disconnect" : "Connect"}</span>
        </button>
      </div>

      {/* 2-Column Asymmetric Hardware Workspace */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(256px,288px)_1fr] divide-y lg:divide-y-0 lg:divide-x divide-[#1c1c1f] border-b border-[#1c1c1f] lg:overflow-hidden">
        {/* Left Column: Active Instrument Card */}
        <section className="p-4 lg:self-start flex flex-col gap-3.5 bg-black min-w-0 lg:border-b lg:border-[#1c1c1f]">
          <div>
            <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.1em] mb-2.5">
              <span className="text-[#52525b] tabular-nums">{activeModel}</span>
              <span className="inline-flex items-center gap-1.5 text-[#f4f4f5]">
                <span
                  className="w-1.5 h-1.5"
                  style={{ backgroundColor: isConnected ? "#f4f4f5" : "#3f3f46" }}
                />
                {isConnected ? "CONNECTED" : "OFFLINE"}
              </span>
            </div>

            <div className="h-[192px] w-full bg-black border border-[#1c1c1f] p-3 overflow-hidden flex items-center justify-center">
              <HardwareRender
                deviceId={selectedDeviceId}
                name={device?.name ?? capabilities.displayName}
                formFactor={formFactor}
                className="w-full h-full"
              />
            </div>

            <div className="mt-3.5">
              <h3 className="text-[18px] font-medium tracking-[-0.02em] text-[#f4f4f5] truncate">
                {device?.name ?? capabilities.displayName}
              </h3>
              <p className="mt-1 font-mono text-[10.5px] tabular-nums text-[#71717a]">
                {formFactor} · FW {liveFirmware} · {liveBattery !== null ? `${liveBattery}%` : "—"}
              </p>
            </div>
          </div>

          <div className="h-8 px-3 border border-[#1c1c1f] bg-[#070708] flex items-center justify-between font-mono text-[9.5px] uppercase tracking-[0.1em]">
            <span className="text-[#f4f4f5]">
              {formatSupportBadge(capabilities.supportStatus)}
            </span>
            <span className="text-[#52525b] tabular-nums">
              {isConnected ? "LIVE" : "STANDBY"}
            </span>
          </div>
        </section>

        {/* Right Column: Dual Connections + Hardware Controls (inner scroll only if short) */}
        <div className="flex flex-col divide-y divide-[#1c1c1f] min-w-0 min-h-0 bg-black lg:overflow-hidden">
          {capabilities.supportsDualConnections && (
            <section className="shrink-0 p-3.5 px-4 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#71717a]">
                    Multipoint Routing
                  </p>
                  <h3 className="mt-0.5 text-[15px] font-medium tracking-[-0.015em] text-[#f4f4f5]">
                    Dual Connections
                  </h3>
                  <p className="font-mono text-[10px] text-[#52525b] mt-0.5 truncate">
                    Two hosts linked (~0.92× battery)
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-nowrap">
                  <button
                    type="button"
                    disabled={!isConnected || !dualConnections}
                    onClick={() => setShowPairHint((open) => !open)}
                    className="h-7 px-2.5 border border-[#1c1c1f] hover:border-[#f4f4f5] font-mono text-[9.5px] uppercase tracking-[0.06em] text-[#d4d4d8] hover:text-[#f4f4f5] transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    {showPairHint
                      ? "Hide Guide"
                      : secondaryConnected
                        ? "Show Guide"
                        : "Connect Second Device"}
                  </button>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={dualConnections}
                    disabled={!isConnected || isDualUpdating}
                    onClick={() => void toggleDualConnections()}
                    className={`h-7 px-3 border font-mono text-[10px] uppercase tracking-[0.08em] transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                      dualConnections
                        ? "bg-[#f4f4f5] text-black border-[#f4f4f5]"
                        : "bg-black text-[#71717a] border-[#1c1c1f] hover:border-[#3f3f46]"
                    }`}
                  >
                    {isDualUpdating ? "…" : dualConnections ? "On" : "Off"}
                  </button>
                </div>
              </div>

              <div className="divide-y divide-[#1c1c1f] border border-[#1c1c1f] font-mono">
                <div className="bg-black px-3 py-2 flex items-center justify-between gap-4 min-w-0">
                  <span className="text-[9.5px] uppercase tracking-[0.1em] text-[#52525b] shrink-0">
                    Primary
                  </span>
                  <span
                    className="inline-flex items-center justify-end gap-1.5 text-[10.5px] text-[#f4f4f5] min-w-0"
                    title={primaryLabel}
                  >
                    <span
                      className="w-1.5 h-1.5 shrink-0"
                      style={{ backgroundColor: isConnected ? "#f4f4f5" : "#3f3f46" }}
                    />
                    <span className="truncate">{primaryLabel}</span>
                  </span>
                </div>

                <div className="bg-black px-3 py-2 flex items-center justify-between gap-4 min-w-0">
                  <span className="text-[9.5px] uppercase tracking-[0.1em] text-[#52525b] shrink-0">
                    Secondary
                  </span>
                  <span
                    title={secondaryDisplay}
                    className={`inline-flex items-center justify-end gap-1.5 text-[10.5px] min-w-0 ${
                      isConnected && dualConnections && secondaryConnected
                        ? "text-[#f4f4f5]"
                        : "text-[#a1a1aa]"
                    }`}
                  >
                    {isConnected && dualConnections && secondaryConnected && (
                      <span
                        className="w-1.5 h-1.5 shrink-0"
                        style={{ backgroundColor: "#f4f4f5" }}
                      />
                    )}
                    <span className="truncate">{secondaryDisplay}</span>
                  </span>
                </div>
              </div>

              {showPairHint && dualConnections && isConnected && (
                <div className="px-3.5 py-2 border border-[#1c1c1f] bg-[#050506] font-mono text-[10.5px] text-[#a1a1aa] leading-relaxed">
                  Double-press the power button on{" "}
                  <span className="text-[#f4f4f5]">{device?.name ?? "your headset"}</span>{" "}
                  while connected to enter secondary pairing mode.
                </div>
              )}
            </section>
          )}

          {/* Device-Specific Hardware Controls — compact 2-column grid, inner scroll only on short windows */}
          <section className="px-4 py-3.5 flex-1 min-w-0 min-h-0 flex flex-col lg:overflow-hidden">
            <div className="shrink-0 flex items-baseline justify-between gap-4 mb-2">
              <div className="min-w-0">
                <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#71717a] flex items-center gap-2 flex-wrap">
                  <span>On-Device Mappings · {activeModel}</span>
                  {isUnverifiedControls && (
                    <span className="px-1.5 py-0.5 border border-[#27272a] bg-[#0a0a0c] text-[8.5px] tracking-[0.1em] text-[#a1a1aa]">
                      REFERENCE ONLY · UNVERIFIED
                    </span>
                  )}
                </p>
                <h3 className="mt-0.5 text-[15px] font-medium tracking-[-0.015em] text-[#f4f4f5]">
                  {isUnverifiedControls ? "TWS Touch Controls" : "Hardware Controls"}
                </h3>
                {isUnverifiedControls && (
                  <p className="font-mono text-[9.5px] text-[#52525b] mt-0.5">
                    Read-only reference · no live write sync
                  </p>
                )}
              </div>
              <span className="font-mono text-[9.5px] tabular-nums text-[#52525b] shrink-0">
                {String(capabilities.controls.length).padStart(2, "0")} BINDINGS
              </span>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto siren-scroll pr-1 space-y-4">
              {capabilities.featureMatrix && capabilities.featureMatrix.length > 0 && (
                <div>
                  <div className="font-mono text-[9px] uppercase tracking-[0.12em] text-[#52525b] pb-1 border-b border-[#1c1c1f]">
                    Feature Support Matrix
                  </div>
                  <div className="divide-y divide-[#141417]">
                    {capabilities.featureMatrix.map((row) => (
                      <div
                        key={row.feature}
                        className="py-1.5 grid grid-cols-12 items-center gap-2 font-mono text-[10px] min-w-0"
                      >
                        <span className="col-span-4 text-[#f4f4f5] truncate">
                          {row.feature}
                        </span>
                        <span className="col-span-4">
                          <span
                            className={`px-1.5 py-0.5 border text-[8.5px] uppercase tracking-[0.08em] whitespace-nowrap ${
                              row.level === "verified"
                                ? "border-[#3f3f46] text-[#f4f4f5] bg-[#0a0a0c]"
                                : row.level === "experimental"
                                  ? "border-[#3f2a0f] text-[#fbbf24] bg-[#0a0702]"
                                  : row.level === "host_dsp"
                                    ? "border-[#27272a] text-[#d4d4d8] bg-[#070708]"
                                    : "border-[#1c1c1f] text-[#52525b] bg-black"
                            }`}
                          >
                            {formatFeatureLevel(row.level)}
                          </span>
                        </span>
                        <span
                          className="col-span-4 text-[#52525b] truncate text-right"
                          title={row.note}
                        >
                          {row.note}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {groupedControls.length === 0 ? (
                <div className="py-8 px-4 border border-[#1c1c1f] bg-black font-mono text-[11px] text-[#52525b] text-center">
                  No control map registered for this model.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3">
                  {groupedControls.map(({ category, items }) => (
                    <div key={category} className="min-w-0">
                      <div className="font-mono text-[9px] uppercase tracking-[0.12em] text-[#52525b] pb-1 border-b border-[#1c1c1f]">
                        {category}
                      </div>
                      <div className="divide-y divide-[#141417]">
                        {items.map((ctrl) => (
                          <div
                            key={`${category}-${ctrl.action}`}
                            className="py-1 flex items-center justify-between gap-2 min-w-0"
                          >
                            <span
                              className="text-[11.5px] text-[#d4d4d8] truncate min-w-0"
                              title={ctrl.notes ? `${ctrl.action} · ${ctrl.notes}` : ctrl.action}
                            >
                              {ctrl.action}
                            </span>
                            <kbd className="font-mono text-[9.5px] px-1.5 py-0.5 border border-[#27272a] bg-[#0a0a0c] text-[#f4f4f5] whitespace-nowrap shrink-0">
                              {ctrl.gesture}
                            </kbd>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Optional secondary device switcher (shown only when >1 Soundcore device is paired or in demo preview) */}
      {switcherItems.length > 0 && (
        <section className="shrink-0 px-6 py-3 bg-black flex flex-wrap items-center justify-between gap-3">
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#52525b]">
            {isTauriRuntime() ? "Other Paired Devices" : "Demo Hardware Switcher"}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {switcherItems.map((item) => {
              const active = item.id === selectedDeviceId;
              return (
                <button
                  key={`${item.id}-${item.model}`}
                  type="button"
                  disabled={active || isSwitchingDevice}
                  onClick={() => void switchDevice(item.id)}
                  className={`h-7 px-3 border font-mono text-[10px] uppercase tracking-[0.06em] transition-colors cursor-pointer disabled:cursor-not-allowed ${
                    active
                      ? "bg-[#f4f4f5] text-black border-[#f4f4f5]"
                      : "bg-black text-[#a1a1aa] border-[#1c1c1f] hover:border-[#f4f4f5] hover:text-[#f4f4f5]"
                  }`}
                >
                  {item.name.replace(/^soundcore\s+/i, "")} · {item.model}
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

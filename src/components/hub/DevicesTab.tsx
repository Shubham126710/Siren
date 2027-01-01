import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { HardwareRender } from "../HardwareRender";
import { FindMyDevicePanel } from "./FindMyDevicePanel";
import { useApp } from "../../context/AppContext";
import { hapticGeneric } from "../../lib/haptics";
import { TAP_SCALE } from "../../lib/motion";
import {
  isTauriRuntime,
  listPairedAudioDevices,
  OPOV1_SWITCH_ID,
  queryRealmeTouchBindings,
  setRealmeDualDeviceAction,
  setRealmeSwitch,
  setRealmeTouchBinding,
  type PairedAudioDevice,
  type TouchBindingEntry,
} from "../../lib/audioBridge";
import {
  classifyCh6LinkState,
  formatFeatureLevel,
  formatSupportBadge,
  getDeviceCapabilities,
  isOpov1LiveCodec,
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

const TOUCH_ACTION_OPTIONS: readonly { code: number; label: string }[] = [
  { code: 0x00, label: "None" },
  { code: 0x01, label: "Play / Pause" },
  { code: 0x04, label: "Voice Assistant" },
  { code: 0x05, label: "Previous Track" },
  { code: 0x06, label: "Next Track" },
  { code: 0x08, label: "Switch Noise Control" },
  { code: 0x0b, label: "Volume Up" },
  { code: 0x0c, label: "Volume Down" },
  { code: 0x11, label: "Game Mode" },
];

export function DevicesTab() {
  const {
    device,
    telemetryCodec,
    telemetryStale,
    lastOpov1Error,
    forceReopenCh6,
    isReopeningCh6,
    primaryHost,
    selectedDeviceId,
    dualConnections,
    secondaryDevice,
    pairedHosts,
    touchBindings,
    opov1Switches,
    setOpov1SwitchLocal,
    gestureBackup,
    setGestureBackup,
    passiveTrace,
    experimentalWrites,
    toggleExperimentalWrites,
    isDualUpdating,
    toggleDualConnections,
    isSwitchingDevice,
    isConnUpdating,
    switchDevice,
    toggleConnection,
    refreshPassiveTrace,
  } = useApp();

  const [showPairHint, setShowPairHint] = useState(false);
  const [matrixOpen, setMatrixOpen] = useState(false);
  const [liveBindings, setLiveBindings] = useState<TouchBindingEntry[] | null>(null);
  const [gestureBusy, setGestureBusy] = useState(false);
  const [gestureMsg, setGestureMsg] = useState<string | null>(null);
  const [gestureErr, setGestureErr] = useState<string | null>(null);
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
  const isRealme = capabilities.vendorLabel === "REALME";
  const isOpov1Live = isConnected && isOpov1LiveCodec(telemetryCodec) && !telemetryStale;
  const ch6ErrorText =
    lastOpov1Error ??
    (passiveTrace?.vendorStatus?.toLowerCase().includes("fail") ||
    passiveTrace?.vendorStatus?.toLowerCase().includes("0xe00002bc")
      ? passiveTrace.vendorStatus
      : null);
  const ch6Status = classifyCh6LinkState(
    isConnected,
    isOpov1Live,
    isReopeningCh6,
    ch6ErrorText,
  );
  const effectiveBindings =
    liveBindings && liveBindings.length > 0
      ? liveBindings
      : touchBindings.length > 0
        ? touchBindings
        : null;

  useEffect(() => {
    setLiveBindings(null);
    setGestureMsg(null);
    setGestureErr(null);
  }, [activeModel, isConnected]);

  const handleReadLiveGestures = async () => {
    setGestureBusy(true);
    setGestureErr(null);
    setGestureMsg(null);
    try {
      const rows = await queryRealmeTouchBindings();
      setLiveBindings(rows);
      setGestureMsg(
        rows.length > 0
          ? `Read ${rows.length} binding${rows.length === 1 ? "" : "s"} via 0x0108`
          : "T310 returned 0 bindings (0x8108)",
      );
    } catch (err) {
      setGestureErr(err instanceof Error ? err.message : String(err));
    } finally {
      setGestureBusy(false);
      void refreshPassiveTrace();
    }
  };

  const handleUnlockAndRead = async () => {
    setGestureBusy(true);
    setGestureErr(null);
    setGestureMsg(null);
    try {
      await toggleExperimentalWrites(true);
      const rows = await queryRealmeTouchBindings();
      setLiveBindings(rows);
      setGestureMsg(
        rows.length > 0
          ? `Unlocked · read ${rows.length} binding${rows.length === 1 ? "" : "s"} via 0x0108`
          : "Unlocked · T310 returned 0 bindings (0x8108)",
      );
    } catch (err) {
      setGestureErr(err instanceof Error ? err.message : String(err));
    } finally {
      setGestureBusy(false);
      void refreshPassiveTrace();
    }
  };

  const handleRemapGesture = async (
    side: string,
    gesture: string,
    actionCode: number,
  ) => {
    setGestureBusy(true);
    setGestureErr(null);
    setGestureMsg(null);
    try {
      await setRealmeTouchBinding(side, gesture, actionCode);
      const label =
        TOUCH_ACTION_OPTIONS.find((o) => o.code === actionCode)?.label ??
        `0x${actionCode.toString(16).padStart(2, "0")}`;
      setLiveBindings((prev) => {
        const current = prev ?? [];
        const exists = current.some(
          (b) => b.side === side && b.gesture === gesture,
        );
        if (exists) {
          return current.map((b) =>
            b.side === side && b.gesture === gesture
              ? { ...b, actionCode, actionLabel: label }
              : b,
          );
        }
        return [...current, { side, gesture, actionCode, actionLabel: label }];
      });
      hapticGeneric();
      setGestureMsg(`ACK 0x8401 OK · ${side} ${gesture} → ${label}`);
    } catch (err) {
      setGestureErr(err instanceof Error ? err.message : String(err));
    } finally {
      setGestureBusy(false);
      void refreshPassiveTrace();
    }
  };

  const handleToggleDualSwitch = async () => {
    const next = !opov1Switches.dual;
    setGestureBusy(true);
    setGestureErr(null);
    setGestureMsg(null);
    try {
      await setRealmeSwitch(OPOV1_SWITCH_ID.dual, next);
      setOpov1SwitchLocal("dual", next);
      hapticGeneric();
      setGestureMsg(`ACK 0x8403 OK · Dual Device (0x11) → ${next ? "ON" : "OFF"}`);
    } catch (err) {
      setGestureErr(err instanceof Error ? err.message : String(err));
    } finally {
      setGestureBusy(false);
    }
  };

  const handleHostAction = async (hostName: string, connect: boolean) => {
    setGestureBusy(true);
    setGestureErr(null);
    setGestureMsg(null);
    try {
      await setRealmeDualDeviceAction(hostName, connect);
      hapticGeneric();
      setGestureMsg(`ACK 0x840B OK · ${connect ? "Connect" : "Disconnect"} ${hostName}`);
    } catch (err) {
      setGestureErr(err instanceof Error ? err.message : String(err));
    } finally {
      setGestureBusy(false);
    }
  };

  const handleDisableAllGestures = async () => {
    const source = effectiveBindings ?? [];
    if (source.length === 0) {
      setGestureErr("Read live gestures (0x0108) before backing up and disabling.");
      return;
    }
    setGestureBackup(source);
    setGestureBusy(true);
    setGestureErr(null);
    setGestureMsg(null);
    try {
      for (const b of source) {
        if (b.actionCode !== 0x00) {
          await setRealmeTouchBinding(b.side, b.gesture, 0x00);
        }
      }
      setLiveBindings(source.map((b) => ({ ...b, actionCode: 0x00, actionLabel: "None" })));
      hapticGeneric();
      setGestureMsg(`Backed up ${source.length} bindings locally & disabled all gestures.`);
    } catch (err) {
      setGestureErr(err instanceof Error ? err.message : String(err));
    } finally {
      setGestureBusy(false);
    }
  };

  const handleRestoreGestures = async () => {
    if (gestureBackup.length === 0) return;
    setGestureBusy(true);
    setGestureErr(null);
    setGestureMsg(null);
    try {
      for (const b of gestureBackup) {
        await setRealmeTouchBinding(b.side, b.gesture, b.actionCode);
      }
      setLiveBindings([...gestureBackup]);
      hapticGeneric();
      setGestureMsg(`Restored ${gestureBackup.length} backed-up gesture bindings.`);
    } catch (err) {
      setGestureErr(err instanceof Error ? err.message : String(err));
    } finally {
      setGestureBusy(false);
    }
  };

  const matrixSummary = (() => {
    const rows = capabilities.featureMatrix ?? [];
    const verified = rows.filter((r) => r.level === "verified").length;
    const dsp = rows.filter((r) => r.level === "host_dsp").length;
    const exp = rows.filter((r) => r.level === "experimental").length;
    const unsupported = rows.filter((r) => r.level === "unsupported").length;
    return [
      verified > 0 ? `VERIFIED: ${verified}` : null,
      exp > 0 ? `EXP: ${exp}` : null,
      dsp > 0 ? `HOST DSP: ${dsp}` : null,
      unsupported > 0 ? `UNSUPPORTED: ${unsupported}` : null,
    ]
      .filter(Boolean)
      .join(" · ");
  })();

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
      <div className="shrink-0 px-6 py-2.5 border-b border-[#1c1c1f] flex items-center justify-between gap-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a] tabular-nums">
            Active Hardware · {device?.model ?? "—"}
          </p>
          <h2 className="mt-0.5 text-[19px] font-medium tracking-[-0.025em] text-[#f4f4f5]">
            Device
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

            <div className="h-[164px] w-full bg-black border border-[#1c1c1f] p-2.5 overflow-hidden flex items-center justify-center">
              <HardwareRender
                deviceId={selectedDeviceId}
                name={device?.name ?? capabilities.displayName}
                formFactor={formFactor}
                className="w-full h-full"
              />
            </div>

            <div className="mt-3">
              <h3 className="text-[17px] font-medium tracking-[-0.02em] text-[#f4f4f5] truncate">
                {device?.name ?? capabilities.displayName}
              </h3>
              <p className="mt-1 font-mono text-[10.5px] tabular-nums text-[#71717a]">
                {formFactor} · FW {liveFirmware} · {liveBattery !== null ? `${liveBattery}%` : "—"}
              </p>
            </div>
          </div>

          <div className="h-7 px-3 border border-[#1c1c1f] bg-[#070708] flex items-center justify-between font-mono text-[9.5px] uppercase tracking-[0.1em]">
            <span className="text-[#f4f4f5]">
              {isOpov1Live
                ? "VERIFIED · OPOv1"
                : formatSupportBadge(capabilities.supportStatus)}
            </span>
            <span className="text-[#52525b] tabular-nums">
              {isConnected ? (isOpov1Live ? "LIVE CH.6" : "STANDBY") : "OFFLINE"}
            </span>
          </div>
        </section>

        {/* Right Column: Dual Connections + Hardware Controls (inner scroll only if short) */}
        <div className="flex flex-col divide-y divide-[#1c1c1f] min-w-0 min-h-0 bg-black lg:overflow-hidden">
          {!capabilities.supportsDualConnections && (isRealme || pairedHosts.length > 0) && (
            <section className="shrink-0 px-4 py-2.5 space-y-1.5">
              <div className="flex items-baseline justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-[9px] uppercase tracking-[0.12em] text-[#71717a]">
                    Multipoint · OPOv1 0x0112
                  </p>
                  <h3 className="mt-0.5 text-[14px] font-medium tracking-[-0.015em] text-[#f4f4f5]">
                    Dual Connectivity (Multipoint)
                  </h3>
                </div>
                <span className="font-mono text-[9px] uppercase tracking-[0.08em] text-[#52525b] shrink-0 tabular-nums flex items-center gap-1.5">
                  {isRealme && experimentalWrites && (
                    <button
                      type="button"
                      disabled={gestureBusy}
                      onClick={() => void handleToggleDualSwitch()}
                      className={`h-5 px-2 border text-[8px] uppercase tracking-[0.06em] cursor-pointer disabled:opacity-40 ${
                        opov1Switches.dual
                          ? "bg-[#f4f4f5] text-black border-[#f4f4f5]"
                          : "bg-black text-[#a1a1aa] border-[#27272a] hover:border-[#f4f4f5]"
                      }`}
                    >
                      0x11: {opov1Switches.dual ? "On" : "Off"}
                    </button>
                  )}
                  {pairedHosts.length > 0 && telemetryStale && (
                    <span className="px-1.5 py-0.5 border border-[#3f2a0f] bg-[#0a0702] text-[8px] text-[#fbbf24]">
                      CACHED / STALE
                    </span>
                  )}
                  <span>
                    {pairedHosts.length > 0
                      ? `${pairedHosts.filter((h) => h.connected).length} Active · ${pairedHosts.length} Paired`
                      : ch6Status.label}
                  </span>
                </span>
              </div>

              {pairedHosts.length > 0 ? (
                <div className="space-y-1">
                  <div className="divide-y divide-[#141417] border border-[#1c1c1f] bg-black font-mono">
                    {pairedHosts.map((host) => (
                      <div
                        key={`${host.name}-${host.isThisDevice ? "this" : "peer"}`}
                        className="px-3 py-1 flex items-center justify-between gap-3 min-w-0"
                      >
                        <span className="inline-flex items-center gap-1.5 text-[10.5px] text-[#f4f4f5] min-w-0 truncate">
                          <span
                            className="w-1.5 h-1.5 shrink-0"
                            style={{
                              backgroundColor: host.connected ? "#f4f4f5" : "#3f3f46",
                            }}
                          />
                          <span className="truncate">{host.name}</span>
                        </span>
                        <span className="text-[9px] uppercase tracking-[0.08em] text-[#71717a] shrink-0 whitespace-nowrap inline-flex items-center gap-2">
                          <span>
                            {host.connected
                              ? host.isThisDevice
                                ? "Active · This Host"
                                : "Connected"
                              : "Paired"}
                          </span>
                          {isRealme && experimentalWrites && !host.isThisDevice && (
                            <button
                              type="button"
                              disabled={gestureBusy}
                              onClick={() => void handleHostAction(host.name, !host.connected)}
                              className="h-4 px-1.5 border border-[#27272a] hover:border-[#f4f4f5] text-[7.5px] text-[#d4d4d8] hover:text-[#f4f4f5] cursor-pointer disabled:opacity-40"
                            >
                              {host.connected ? "Drop" : "Link"}
                            </button>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                  {telemetryStale && (
                    <div className="px-2.5 py-1 border border-[#3f2a0f] bg-[#0a0702] font-mono text-[9.5px] text-[#fbbf24] flex items-center justify-between gap-2">
                      <span className="truncate">
                        {ch6ErrorText ?? "ch.6 disconnected — showing last-known hosts"}
                      </span>
                      <motion.button
                        type="button"
                        whileTap={!isReopeningCh6 ? TAP_SCALE : undefined}
                        disabled={isReopeningCh6}
                        title={ch6ErrorText ?? "Force Re-SDP and reopen OPOv1 ch.6"}
                        onClick={() => {
                          hapticGeneric();
                          void forceReopenCh6();
                        }}
                        className="h-5 px-2 border border-[#3f2a0f] hover:border-[#fbbf24] text-[9px] uppercase tracking-[0.06em] cursor-pointer shrink-0 disabled:opacity-40"
                      >
                        {isReopeningCh6 ? "Retrying…" : "Retry Link"}
                      </motion.button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="px-3 py-1.5 border border-[#1c1c1f] bg-[#050506] font-mono text-[10px] text-[#71717a] flex items-center justify-between gap-3">
                  <span className="truncate">
                    {ch6Status.hint ??
                      (ch6ErrorText
                        ? `${ch6ErrorText}`
                        : "Waiting for OPOv1 0x0112 paired-host response…")}
                  </span>
                  <motion.button
                    type="button"
                    whileTap={!isReopeningCh6 ? TAP_SCALE : undefined}
                    disabled={isReopeningCh6}
                    title={ch6ErrorText ?? "Force Re-SDP and reopen OPOv1 ch.6"}
                    onClick={() => {
                      hapticGeneric();
                      void forceReopenCh6();
                    }}
                    className="h-5 px-2 border border-[#27272a] hover:border-[#f4f4f5] text-[9px] uppercase tracking-[0.06em] text-[#d4d4d8] hover:text-[#f4f4f5] cursor-pointer shrink-0 disabled:opacity-40"
                  >
                    {isReopeningCh6 ? "Retrying…" : "Retry Link"}
                  </motion.button>
                </div>
              )}
            </section>
          )}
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
          <FindMyDevicePanel formFactor={formFactor} />
          <section className="px-4 py-2.5 flex-1 min-w-0 min-h-0 flex flex-col lg:overflow-hidden">
            <div className="shrink-0 flex items-center justify-between gap-3 mb-2">
              <div className="min-w-0">
                <p className="font-mono text-[9px] uppercase tracking-[0.12em] text-[#71717a] flex items-center gap-2 flex-wrap">
                  <span>On-Device Mappings · {activeModel}</span>
                  {isUnverifiedControls && !effectiveBindings && (
                    <span className="px-1.5 py-0.5 border border-[#27272a] bg-[#0a0a0c] text-[8px] tracking-[0.1em] text-[#a1a1aa]">
                      REFERENCE ONLY
                    </span>
                  )}
                  {effectiveBindings && (
                    <span className="px-1.5 py-0.5 border border-[#3f3f46] bg-[#0a0a0c] text-[8px] tracking-[0.1em] text-[#f4f4f5]">
                      LIVE · 0x0108
                    </span>
                  )}
                </p>
                <h3 className="mt-0.5 text-[14px] font-medium tracking-[-0.015em] text-[#f4f4f5]">
                  {isUnverifiedControls ? "TWS Touch Controls" : "Hardware Controls"}
                </h3>
              </div>
              <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                {isRealme && isConnected && (
                  <>
                    <button
                      type="button"
                      disabled={gestureBusy || !isOpov1Live}
                      title={
                        isOpov1Live
                          ? "Query live gesture bindings via OPOv1 0x0108"
                          : "ch.6 offline — reconnect buds or click Retry ch.6"
                      }
                      onClick={() => void handleReadLiveGestures()}
                      className="h-6 px-2 border border-[#27272a] hover:border-[#f4f4f5] font-mono text-[9px] uppercase tracking-[0.06em] text-[#d4d4d8] hover:text-[#f4f4f5] cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                    >
                      {gestureBusy ? "…" : isOpov1Live ? "Read Live (0x0108)" : "ch.6 offline"}
                    </button>
                    {experimentalWrites ? (
                      <button
                        type="button"
                        disabled={gestureBusy}
                        onClick={() => void toggleExperimentalWrites(false)}
                        className="h-6 px-2 border border-[#3f2a0f] bg-[#0a0702] font-mono text-[9px] uppercase tracking-[0.06em] text-[#fbbf24] hover:border-[#fbbf24] cursor-pointer disabled:opacity-40"
                      >
                        Lock Writes
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={gestureBusy || !isOpov1Live}
                        title={
                          isOpov1Live
                            ? "Unlock experimental 0x0401 gesture remapping"
                            : "ch.6 offline — reconnect buds or click Retry ch.6"
                        }
                        onClick={() => void handleUnlockAndRead()}
                        className="h-6 px-2 border border-[#3f2a0f] bg-[#0a0702] font-mono text-[9px] uppercase tracking-[0.06em] text-[#fbbf24] hover:border-[#fbbf24] cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                      >
                        Unlock to edit
                      </button>
                    )}
                  </>
                )}
                <span className="font-mono text-[9px] tabular-nums text-[#52525b] shrink-0">
                  {String(effectiveBindings ? effectiveBindings.length : capabilities.controls.length).padStart(2, "0")} BINDINGS
                </span>
              </div>
            </div>

            {(gestureMsg || gestureErr) && (
              <div
                className={`shrink-0 mb-2 px-2.5 py-1 border font-mono text-[9.5px] ${
                  gestureErr
                    ? "border-[#dc2626]/40 text-[#fca5a5] bg-black"
                    : "border-[#27272a] text-[#d4d4d8] bg-[#070708]"
                }`}
              >
                {gestureErr ?? gestureMsg}
              </div>
            )}

            <div className="flex-1 min-h-0 overflow-y-auto siren-scroll pr-1 space-y-2.5">
              {capabilities.featureMatrix && capabilities.featureMatrix.length > 0 && (
                <div className="border border-[#1c1c1f] bg-[#050506]">
                  <button
                    type="button"
                    onClick={() => setMatrixOpen((open) => !open)}
                    className="w-full px-3 py-1.5 flex items-center justify-between gap-2 font-mono text-[9px] uppercase tracking-[0.1em] text-[#a1a1aa] hover:text-[#f4f4f5] cursor-pointer"
                  >
                    <span className="truncate">
                      Feature Support Matrix · <span className="text-[#71717a]">{matrixSummary}</span>
                    </span>
                    <span className="text-[#f4f4f5] shrink-0">
                      {matrixOpen ? "Hide" : "Show"}
                    </span>
                  </button>
                  {matrixOpen && (
                    <div className="px-3 pb-2 divide-y divide-[#141417] border-t border-[#1c1c1f]">
                      {capabilities.featureMatrix.map((row) => (
                        <div
                          key={row.feature}
                          className="py-1 grid grid-cols-12 items-center gap-2 font-mono text-[9.5px] min-w-0"
                        >
                          <span className="col-span-4 text-[#f4f4f5] truncate">
                            {row.feature}
                          </span>
                          <span className="col-span-4">
                            <span
                              className={`px-1.5 py-0.5 border text-[8px] uppercase tracking-[0.08em] whitespace-nowrap ${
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
                  )}
                </div>
              )}

              {isRealme && isConnected && (experimentalWrites || effectiveBindings !== null) ? (
                <div className="space-y-1.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-1.5">
                    {(["left", "right"] as const).map((side) => {
                      const gestures = ["double", "triple", "hold"] as const;
                      return (
                        <div key={side} className="min-w-0">
                          <div className="font-mono text-[9px] uppercase tracking-[0.12em] text-[#52525b] pb-1 border-b border-[#1c1c1f]">
                            {side === "left" ? "Left Bud" : "Right Bud"}
                          </div>
                          <div className="divide-y divide-[#141417]">
                            {gestures.map((gesture) => {
                              const liveRow = effectiveBindings?.find(
                                (b) => b.side === side && b.gesture === gesture,
                              );
                              return (
                                <div
                                  key={`${side}-${gesture}`}
                                  className="py-1 flex items-center justify-between gap-2 min-w-0"
                                >
                                  <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#a1a1aa] shrink-0">
                                    {gesture === "hold" ? "Hold 2s" : `${gesture}-tap`}
                                  </span>
                                  {experimentalWrites ? (
                                    <select
                                      disabled={gestureBusy}
                                      value={liveRow ? String(liveRow.actionCode) : ""}
                                      onChange={(e) => {
                                        if (e.target.value === "") return;
                                        void handleRemapGesture(
                                          side,
                                          gesture,
                                          Number(e.target.value),
                                        );
                                      }}
                                      aria-label={`${side} ${gesture} action`}
                                      className="h-6 px-1.5 bg-black border border-[#3f2a0f] font-mono text-[9.5px] text-[#f4f4f5] focus:border-[#fbbf24] focus:outline-none cursor-pointer disabled:opacity-45"
                                    >
                                      {!liveRow && (
                                        <option value="">Select (unsynced)…</option>
                                      )}
                                      {liveRow &&
                                        !TOUCH_ACTION_OPTIONS.some(
                                          (o) => o.code === liveRow.actionCode,
                                        ) && (
                                          <option value={String(liveRow.actionCode)}>
                                            {liveRow.actionLabel}
                                          </option>
                                        )}
                                      {TOUCH_ACTION_OPTIONS.map((opt) => (
                                        <option key={opt.code} value={String(opt.code)}>
                                          {opt.label}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <kbd className="font-mono text-[9.5px] px-1.5 py-0.5 border border-[#27272a] bg-[#0a0a0c] text-[#f4f4f5] whitespace-nowrap shrink-0">
                                      {liveRow?.actionLabel ?? "Not read"}
                                    </kbd>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <p className="font-mono text-[9px] text-[#52525b] flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {experimentalWrites
                        ? "0x0401 writes require 0x8401 status=0x00 ACK · raw TX/RX logged in 06 / Diagnostics."
                        : "Click Unlock to edit to remap L/R gestures via OPOv1 0x0401."}
                    </span>
                    {experimentalWrites && (
                      <span className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={gestureBusy || !effectiveBindings}
                          onClick={() => void handleDisableAllGestures()}
                          className="h-5 px-2 border border-[#27272a] hover:border-[#fbbf24] text-[8.5px] uppercase tracking-[0.06em] text-[#a1a1aa] hover:text-[#fbbf24] cursor-pointer disabled:opacity-35"
                        >
                          Disable All
                        </button>
                        {gestureBackup.length > 0 && (
                          <button
                            type="button"
                            disabled={gestureBusy}
                            onClick={() => void handleRestoreGestures()}
                            className="h-5 px-2 border border-[#3f3f46] hover:border-[#f4f4f5] text-[8.5px] uppercase tracking-[0.06em] text-[#f4f4f5] cursor-pointer disabled:opacity-35"
                          >
                            Restore ({gestureBackup.length})
                          </button>
                        )}
                      </span>
                    )}
                  </p>
                </div>
              ) : groupedControls.length === 0 ? (
                <div className="py-6 px-4 border border-[#1c1c1f] bg-black font-mono text-[11px] text-[#52525b] text-center">
                  No control map registered for this model.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5">
                  {groupedControls.map(({ category, items }) => (
                    <div key={category} className="min-w-0">
                      <div className="font-mono text-[9px] uppercase tracking-[0.12em] text-[#52525b] pb-1 border-b border-[#1c1c1f]">
                        {category}
                      </div>
                      <div className="divide-y divide-[#141417]">
                        {items.map((ctrl) => (
                          <div
                            key={`${category}-${ctrl.action}`}
                            className="py-0.5 flex items-center justify-between gap-2 min-w-0"
                          >
                            <span
                              className="text-[11px] text-[#d4d4d8] truncate min-w-0"
                              title={ctrl.notes ? `${ctrl.action} · ${ctrl.notes}` : ctrl.action}
                            >
                              {ctrl.action}
                            </span>
                            <kbd className="font-mono text-[9px] px-1.5 py-0.5 border border-[#27272a] bg-[#0a0a0c] text-[#f4f4f5] whitespace-nowrap shrink-0">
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

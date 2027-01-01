import { useEffect, useRef, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { motion } from "motion/react";
import { useApp } from "../../context/AppContext";
import {
  getDeviceLastSeen,
  isTauriRuntime,
  OPOV1_SWITCH_ID,
  recordDeviceBreadcrumb,
  setRealmeSwitch,
  triggerFindMyDevice,
  type DeviceLastSeenRecord,
  type DeviceLocationBreadcrumb,
  type LocateResult,
  type LocateTarget,
} from "../../lib/audioBridge";
import { buildSafeMapsUrl, getDeviceCapabilities } from "../../lib/deviceCapabilities";
import { hapticGeneric, hapticLevelChange } from "../../lib/haptics";
import { TAP_SCALE } from "../../lib/motion";
import {
  startStereoLocator,
  stopStereoLocator,
  type LocatorToneProfile,
} from "../../lib/stereoLocator";

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(ts).toLocaleDateString();
}

function formatStatusBadge(status: LocateResult["status"] | "idle" | "ringing" | "tone"): {
  label: string;
  tone: "neutral" | "active" | "warn" | "error";
} {
  switch (status) {
    case "tone":
      return { label: "Tone Active", tone: "active" };
    case "ringing":
      return { label: "Probing…", tone: "active" };
    case "acked":
      return { label: "Acked", tone: "active" };
    case "unsupported_on_fw":
      return { label: "Unsupported on FW", tone: "warn" };
    case "channel_busy":
      return { label: "Channel Busy", tone: "warn" };
    case "unsupported":
      return { label: "Unavailable", tone: "neutral" };
    case "offline":
      return { label: "Offline", tone: "neutral" };
    case "error":
      return { label: "Error", tone: "error" };
    default:
      return { label: "Standby", tone: "neutral" };
  }
}

async function readOptInLocation(): Promise<DeviceLocationBreadcrumb | null> {
  if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
    return null;
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          accuracyM: Number.isFinite(pos.coords.accuracy)
            ? Math.round(pos.coords.accuracy)
            : null,
          placeLabel: null,
        });
      },
      () => resolve(null),
      { enableHighAccuracy: false, timeout: 4500, maximumAge: 60_000 },
    );
  });
}

interface FindMyDevicePanelProps {
  formFactor: string;
}

export function FindMyDevicePanel({ formFactor }: FindMyDevicePanelProps) {
  const {
    device,
    activeDeviceAddress,
    experimentalWrites,
    opov1Switches,
    setOpov1SwitchLocal,
    locationOptIn,
    focusFindMyCounter,
  } = useApp();

  const isEarbuds = formFactor === "Earbuds";
  const caps = getDeviceCapabilities(device?.model);
  const isRealme = caps.vendorLabel === "REALME";
  const isConnected = device?.isConnected ?? false;

  const [lastSeen, setLastSeen] = useState<DeviceLastSeenRecord | null>(null);
  const [target, setTarget] = useState<LocateTarget>(isEarbuds ? "both" : "headphone");
  const [toneProfile, setToneProfile] = useState<LocatorToneProfile>("standard");
  const [toneSecondsLeft, setToneSecondsLeft] = useState<number | null>(null);
  const [isDropping, setIsDropping] = useState(false);
  const [isRinging, setIsRinging] = useState(false);
  const [locateResult, setLocateResult] = useState<LocateResult | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [highlighted, setHighlighted] = useState(false);
  const spatialWasOnRef = useRef(false);
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setTarget(isEarbuds ? "both" : "headphone");
    setLocateResult(null);
    setActionMsg(null);
    stopStereoLocator();
    setToneSecondsLeft(null);
  }, [activeDeviceAddress, isEarbuds]);

  useEffect(() => {
    return () => {
      stopStereoLocator();
    };
  }, []);

  useEffect(() => {
    let active = true;
    void getDeviceLastSeen(activeDeviceAddress)
      .then((rec) => {
        if (active) setLastSeen(rec);
      })
      .catch(() => {
        if (active) setLastSeen(null);
      });
    return () => {
      active = false;
    };
  }, [activeDeviceAddress, isConnected]);

  useEffect(() => {
    if (focusFindMyCounter <= 0) return;
    setHighlighted(true);
    panelRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    const t = window.setTimeout(() => setHighlighted(false), 1600);
    return () => window.clearTimeout(t);
  }, [focusFindMyCounter]);

  const restoreSpatialIfNeeded = () => {
    if (!spatialWasOnRef.current) return;
    spatialWasOnRef.current = false;
    if (isRealme && experimentalWrites && isConnected) {
      void setRealmeSwitch(OPOV1_SWITCH_ID.spatial, true)
        .then(() => setOpov1SwitchLocal("spatial", true))
        .catch(() => {});
    }
  };

  const handleStopTone = () => {
    stopStereoLocator();
    setToneSecondsLeft(null);
    restoreSpatialIfNeeded();
    setActionMsg("Locator tone stopped.");
  };

  const handleStartStereoTone = async () => {
    if (!isConnected) {
      setActionMsg(
        "Safety guard: no Bluetooth headset connected. Reconnect before playing stereo locator tones so audio does not blast speakers.",
      );
      return;
    }
    setLocateResult(null);
    setActionMsg(null);
    hapticLevelChange();

    const channel = target === "left" || target === "right" ? target : "both";
    // Temporarily disable Spatial Audio (0x1B) for clean L/R stereo isolation.
    if (
      channel !== "both" &&
      isRealme &&
      experimentalWrites &&
      opov1Switches.spatial
    ) {
      try {
        await setRealmeSwitch(OPOV1_SWITCH_ID.spatial, false);
        setOpov1SwitchLocal("spatial", false);
        spatialWasOnRef.current = true;
      } catch {
        // Proceed with stereo panner even if Spatial disable is unsupported
      }
    }

    const ok = startStereoLocator({
      channel,
      tone: toneProfile,
      onTick: (sec) => setToneSecondsLeft(sec),
      onAutoStop: () => {
        setToneSecondsLeft(null);
        restoreSpatialIfNeeded();
      },
    });
    if (!ok) {
      setActionMsg("Web Audio API unavailable in this window.");
    } else {
      setActionMsg(
        `Playing ${toneProfile === "high" ? "high-pitch alert" : "pulsing chime"} on ${channel.toUpperCase()} (30s auto-stop).`,
      );
    }
  };

  const handleDropBreadcrumb = async () => {
    setIsDropping(true);
    setActionMsg(null);
    hapticGeneric();
    try {
      const optInLoc = locationOptIn ? await readOptInLocation() : null;
      const saved = await recordDeviceBreadcrumb(
        activeDeviceAddress,
        "manual",
        optInLoc,
      );
      if (saved) {
        setLastSeen(saved);
        setActionMsg(
          optInLoc
            ? "Breadcrumb + coordinates saved locally."
            : locationOptIn
              ? "Breadcrumb saved (OS location unavailable)."
              : "Breadcrumb saved locally (location opt-in off).",
        );
      }
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIsDropping(false);
    }
  };

  const handleProbeRing = async () => {
    setIsRinging(true);
    setActionMsg(null);
    setLocateResult(null);
    hapticLevelChange();
    try {
      const res = await triggerFindMyDevice(activeDeviceAddress, target);
      setLocateResult(res);
    } catch (err) {
      setLocateResult({
        status: "error",
        target,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setIsRinging(false);
    }
  };

  const coords = lastSeen?.location ?? null;
  const mapsUrl = coords ? buildSafeMapsUrl(coords.lat, coords.lon) : null;

  const handleCopyCoords = async () => {
    if (!coords) return;
    const text = `${coords.lat.toFixed(6)}, ${coords.lon.toFixed(6)}`;
    try {
      await navigator.clipboard.writeText(text);
      setActionMsg(`Copied ${text}`);
    } catch {
      setActionMsg(`Coordinates: ${text}`);
    }
  };

  const handleOpenMaps = async () => {
    if (!mapsUrl) return;
    if (isTauriRuntime()) {
      try {
        await openUrl(mapsUrl);
        return;
      } catch {
        // Fallback below
      }
    }
    window.open(mapsUrl, "_blank", "noopener,noreferrer");
  };

  const badgeState =
    toneSecondsLeft !== null
      ? formatStatusBadge("tone")
      : isRinging
        ? formatStatusBadge("ringing")
        : locateResult
          ? formatStatusBadge(locateResult.status)
          : formatStatusBadge("idle");

  const targets: { id: LocateTarget; label: string }[] = isEarbuds
    ? [
        { id: "left", label: "Left" },
        { id: "right", label: "Right" },
        { id: "both", label: "Both" },
      ]
    : [{ id: "headphone", label: "Device" }];

  return (
    <section
      id="find-my-panel"
      ref={panelRef}
      className={`shrink-0 px-4 py-2.5 space-y-2 transition-colors ${
        highlighted ? "bg-[#0a0a0c]" : "bg-black"
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-[9px] uppercase tracking-[0.12em] text-[#71717a] flex items-center gap-2 flex-wrap">
            <span>Last-Seen & Stereo Locator</span>
            {lastSeen && (
              <span className="px-1.5 py-0.5 border border-[#27272a] bg-[#070708] text-[8px] text-[#a1a1aa] tabular-nums">
                {lastSeen.transport}
                {lastSeen.rfcommChannel ? ` · CH.${lastSeen.rfcommChannel}` : ""}
              </span>
            )}
          </p>
          <h3 className="mt-0.5 text-[14px] font-medium tracking-[-0.015em] text-[#f4f4f5]">
            Find My Device
          </h3>
        </div>

        <span
          className={`px-1.5 py-0.5 border font-mono text-[8.5px] uppercase tracking-[0.08em] shrink-0 tabular-nums ${
            badgeState.tone === "active"
              ? "border-[#f4f4f5] bg-[#0a0a0c] text-[#f4f4f5]"
              : badgeState.tone === "warn"
                ? "border-[#3f2a0f] bg-[#0a0702] text-[#fbbf24]"
                : badgeState.tone === "error"
                  ? "border-[#dc2626]/50 bg-black text-[#fca5a5]"
                  : "border-[#1c1c1f] bg-black text-[#71717a]"
          }`}
        >
          {toneSecondsLeft !== null ? `TONE · ${toneSecondsLeft}s` : badgeState.label}
        </span>
      </div>

      {/* Compact Last-Seen Breadcrumb Bar */}
      <div className="border border-[#1c1c1f] bg-[#050506] px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[9.5px]">
        <div className="min-w-0 flex items-center gap-2 flex-wrap text-[#a1a1aa]">
          {lastSeen ? (
            <>
              <span className="text-[#f4f4f5] tabular-nums" title={lastSeen.timestamp}>
                {formatRelativeTime(lastSeen.timestamp)}
              </span>
              <span className="text-[#52525b]">·</span>
              <span className="uppercase text-[#71717a]">{lastSeen.source}</span>
              {typeof lastSeen.rssiOrLinkPct === "number" && (
                <>
                  <span className="text-[#52525b]">·</span>
                  <span className="tabular-nums text-[#71717a]">
                    {lastSeen.rssiOrLinkPct < 0
                      ? `${lastSeen.rssiOrLinkPct} dBm`
                      : `${lastSeen.rssiOrLinkPct}% link`}
                  </span>
                </>
              )}
              {coords ? (
                <>
                  <span className="text-[#52525b]">·</span>
                  <span className="text-[#d4d4d8] tabular-nums">
                    {coords.lat.toFixed(4)}, {coords.lon.toFixed(4)}
                  </span>
                </>
              ) : (
                <>
                  <span className="text-[#52525b]">·</span>
                  <span className="text-[#52525b]">No GPS (local only)</span>
                </>
              )}
            </>
          ) : (
            <span className="text-[#52525b]">No breadcrumb recorded yet.</span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
          {coords && (
            <>
              <button
                type="button"
                onClick={() => void handleCopyCoords()}
                className="h-5 px-2 border border-[#27272a] hover:border-[#f4f4f5] text-[8.5px] uppercase tracking-[0.06em] text-[#d4d4d8] hover:text-[#f4f4f5] cursor-pointer"
              >
                Copy Coords
              </button>
              <button
                type="button"
                onClick={() => void handleOpenMaps()}
                className="h-5 px-2 border border-[#27272a] hover:border-[#f4f4f5] text-[8.5px] uppercase tracking-[0.06em] text-[#d4d4d8] hover:text-[#f4f4f5] cursor-pointer"
              >
                Open in Maps
              </button>
            </>
          )}
          <button
            type="button"
            disabled={isDropping}
            onClick={() => void handleDropBreadcrumb()}
            className="h-5 px-2 border border-[#27272a] hover:border-[#f4f4f5] text-[8.5px] uppercase tracking-[0.06em] text-[#f4f4f5] cursor-pointer disabled:opacity-40"
          >
            {isDropping ? "Saving…" : "Drop Breadcrumb"}
          </button>
        </div>
      </div>

      {/* Target selector + Tone profile + Play/Stop + optional OPOv1 0x0400 probe */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 flex-wrap">
          {targets.map((t) => {
            const active = target === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTarget(t.id)}
                className={`h-6 px-2 border font-mono text-[9px] uppercase tracking-[0.08em] transition-colors cursor-pointer ${
                  active
                    ? "bg-[#f4f4f5] text-black border-[#f4f4f5]"
                    : "bg-black text-[#71717a] border-[#1c1c1f] hover:border-[#3f3f46] hover:text-[#f4f4f5]"
                }`}
              >
                {t.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() =>
              setToneProfile((p) => (p === "standard" ? "high" : "standard"))
            }
            className="h-6 px-2 border border-[#1c1c1f] hover:border-[#3f3f46] font-mono text-[8.5px] uppercase tracking-[0.06em] text-[#a1a1aa] hover:text-[#f4f4f5] cursor-pointer ml-1"
            title="Switch between Standard pulsing chime and High-Pitch alert"
          >
            {toneProfile === "high" ? "High-Pitch" : "Standard"}
          </button>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {toneSecondsLeft !== null ? (
            <button
              type="button"
              onClick={handleStopTone}
              className="h-6 px-3 border border-[#f4f4f5] bg-[#f4f4f5] text-black font-mono text-[9px] uppercase tracking-[0.08em] font-medium cursor-pointer"
            >
              Stop ({toneSecondsLeft}s)
            </button>
          ) : (
            <motion.button
              type="button"
              whileTap={TAP_SCALE}
              onClick={() => void handleStartStereoTone()}
              className="h-6 px-2.5 border border-[#27272a] hover:border-[#f4f4f5] font-mono text-[9px] uppercase tracking-[0.08em] text-[#f4f4f5] cursor-pointer"
            >
              Play Tone
            </motion.button>
          )}
          <motion.button
            type="button"
            whileTap={isRinging ? undefined : TAP_SCALE}
            disabled={isRinging}
            onClick={() => void handleProbeRing()}
            className="h-6 px-2.5 border border-[#1c1c1f] hover:border-[#52525b] font-mono text-[9px] uppercase tracking-[0.08em] text-[#a1a1aa] hover:text-[#f4f4f5] cursor-pointer disabled:opacity-40"
          >
            {isRinging ? "Probing…" : isRealme ? "Probe 0x0400" : "Ring Check"}
          </motion.button>
        </div>
      </div>

      {(locateResult || actionMsg) && (
        <div
          className={`px-2.5 py-1 border font-mono text-[9.5px] leading-snug ${
            locateResult?.status === "error"
              ? "border-[#dc2626]/40 text-[#fca5a5] bg-black"
              : locateResult?.status === "unsupported_on_fw" ||
                  locateResult?.status === "channel_busy"
                ? "border-[#3f2a0f] text-[#fbbf24] bg-[#0a0702]"
                : "border-[#1c1c1f] text-[#a1a1aa] bg-[#050506]"
          }`}
        >
          {locateResult ? locateResult.message : actionMsg}
        </div>
      )}
    </section>
  );
}

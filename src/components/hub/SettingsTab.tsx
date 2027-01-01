import { useEffect, useState } from "react";
import { HardwareRender } from "../HardwareRender";
import { SirenLogo } from "../SirenLogo";
import { useApp } from "../../context/AppContext";
import {
  getAuthDisplayName,
  getAuthProviderLabel,
  useAuth,
} from "../../context/AuthContext";
import { isTauriRuntime } from "../../lib/audioBridge";
import {
  HapticPattern,
  hapticGeneric,
  probeSupport as probeHapticsSupport,
  performNow,
} from "../../lib/haptics";
import { formatSyncStatusLabel } from "../../lib/presetSync";
import { uiAudio } from "../../lib/uiAudio";
import {
  formatSupportBadge,
  getDeviceCapabilities,
  supportsMutatingControls,
} from "../../lib/deviceCapabilities";
import { MOCK_DEVICES } from "../../lib/presets";
import { APP_VERSION } from "../../lib/version";

export function SettingsTab() {
  const {
    device,
    authSession,
    autoSyncPresets,
    toggleAutoSyncPresets,
    cloudSyncState,
    lastCloudSyncAt,
    requestCloudSync,
    selectedDeviceId,
    isConnUpdating,
    isSwitchingDevice,
    toggleConnection,
    switchDevice,
    syncAll,
    experimentalWrites,
    toggleExperimentalWrites,
    hapticsEnabled,
    toggleHapticsEnabled,
    soundEnabled,
    toggleSoundEnabled,
    soundVolume,
    setSoundVolume,
    preferences,
    updatePreferences,
    breadcrumbsEnabled,
    toggleBreadcrumbsEnabled,
    locationOptIn,
    toggleLocationOptIn,
    colorway,
    lastColorway,
    accentTintEnabled,
    toggleAccentTint,
    replayOnboarding,
    signOut,
    quitSiren,
  } = useApp();

  const { user, isAuthenticated, isGuest, signOut: authSignOut } = useAuth();
  const syncLabel = formatSyncStatusLabel(cloudSyncState, lastCloudSyncAt);
  const isCloudSyncing = cloudSyncState === "syncing";

  const handleCloudSync = () => {
    if (!user || isCloudSyncing) return;
    requestCloudSync();
  };

  const accountName = isAuthenticated
    ? getAuthDisplayName(user, false)
    : authSession?.name ?? (isGuest ? "Guest" : "Offline Guest");
  const accountEmail = isAuthenticated
    ? user?.email ?? ""
    : authSession?.email ?? "guest@local.siren";
  const accountProvider = isAuthenticated
    ? getAuthProviderLabel(user, false)
    : authSession?.provider ?? "guest";
  const accountPhoto = isAuthenticated ? user?.photoURL ?? null : null;
  const [accountAvatarBroken, setAccountAvatarBroken] = useState(false);
  const accountInitial = (accountName || accountEmail || "G").trim().charAt(0).toUpperCase();

  const handleSignOut = async () => {
    await authSignOut();
    signOut();
  };

  const isConnected = device?.isConnected ?? false;
  const isTauri = isTauriRuntime();
  const [hapticsSupported, setHapticsSupported] = useState<boolean | null>(null);
  const [hapticsDetail, setHapticsDetail] = useState<string>("Checking…");
  const [lastHapticResult, setLastHapticResult] = useState<string>("No test fired yet");
  useEffect(() => {
    void probeHapticsSupport().then((info) => {
      setHapticsSupported(info.supported);
      setHapticsDetail(info.detail);
    });
  }, []);
  const activeCaps = getDeviceCapabilities(device?.model);
  const adapterDescription = isTauri
    ? isConnected
      ? supportsMutatingControls(activeCaps.supportStatus)
        ? "IOBluetooth RFCOMM · Native macOS transport"
        : "macOS pmset · Read-only probe (no RFCOMM writes)"
      : "Multi-vendor Bluetooth · Disconnected"
    : "Browser Preview · simulated latency";

  return (
    <div className="min-h-full bg-black divide-y divide-[#1c1c1f]">
      <div className="px-6 py-4">
        <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a]">
          System & Simulation
        </p>
        <h2 className="mt-1 text-[20px] font-medium tracking-[-0.025em] text-[#f4f4f5]">
          Settings
        </h2>
      </div>

      {/* Simulated device switcher */}
      <section className="px-6 py-5 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="text-[13px] font-medium text-[#f4f4f5]">
              Hardware Adapter
            </h3>
            <p className="font-mono text-[10.5px] text-[#52525b] mt-0.5">
              {adapterDescription}
            </p>
          </div>

          <button
            type="button"
            disabled={isConnUpdating}
            onClick={() => void toggleConnection()}
            className="h-8 px-3.5 border border-[#1c1c1f] hover:border-[#f4f4f5] font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#f4f4f5] inline-flex items-center gap-2 cursor-pointer disabled:opacity-45"
          >
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{
                backgroundColor: isConnected ? "#f4f4f5" : "#3f3f46",
              }}
            />
            <span>{isConnected ? "Connected" : "Disconnected"}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-px bg-[#1c1c1f] border border-[#1c1c1f]">
          {MOCK_DEVICES.map((meta, idx) => {
            const active = meta.id === selectedDeviceId;
            const spanLastOdd =
              MOCK_DEVICES.length % 2 === 1 && idx === MOCK_DEVICES.length - 1
                ? "sm:col-span-2"
                : "";
            const isLiveDevice =
              device &&
              device.model.toUpperCase() === meta.model.toUpperCase();
            const metaLine = isTauri
              ? isLiveDevice && device.firmware && device.firmware !== "—"
                ? `${meta.model} · FW ${device.firmware} · ${meta.formFactor}`
                : `${meta.model} · ${isConnected && isLiveDevice ? "Connected" : "Not paired"} · ${meta.formFactor}`
              : `${meta.model} · FW ${meta.firmware} · ${meta.formFactor}`;
            const caps = getDeviceCapabilities(meta.model);
            return (
              <button
                key={meta.id}
                type="button"
                disabled={isSwitchingDevice || (isTauri && !isLiveDevice)}
                onClick={() => void switchDevice(meta.id)}
                className={`p-3.5 text-left flex items-center gap-3 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${spanLastOdd} ${
                  active ? "bg-[#0a0a0c]" : "bg-black hover:bg-[#050506]"
                }`}
              >
                <div className="w-11 h-11 shrink-0 border border-[#1c1c1f] bg-black p-1 overflow-hidden">
                  <HardwareRender
                    deviceId={meta.id}
                    name={meta.name}
                    formFactor={meta.formFactor}
                    className="w-full h-full"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-[12.5px] font-medium text-[#f4f4f5] truncate">
                      {meta.name.replace(/^soundcore\s+/i, "")}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-1.5 py-0.5 border border-[#27272a] bg-[#070708] font-mono text-[8.5px] uppercase tracking-[0.1em] text-[#a1a1aa]">
                        {formatSupportBadge(caps.supportStatus)}
                      </span>
                      <span
                        className="w-1.5 h-1.5"
                        style={{
                          backgroundColor: active ? "#f4f4f5" : "#27272a",
                        }}
                      />
                    </div>
                  </div>
                  <div className="font-mono text-[10px] text-[#52525b] tabular-nums">
                    {metaLine}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Opt-in experimental writes guardrail for unverified hardware (e.g. T310 ch.6 OPOv1) */}
      {activeCaps.supportStatus === "probe_only" && (
        <section className="px-6 py-5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h3 className="text-[13px] font-medium text-[#f4f4f5]">
              Experimental Writes (T310 ch.6 OPOv1)
            </h3>
            <p className="font-mono text-[10.5px] text-[#52525b] mt-0.5">
              Earshot OPOv1 framing (0xAA · 0x0100/0x8500/0x0404) on ch.6 (0000079a-…). Off by default; persisted locally.
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={experimentalWrites}
            onClick={() => void toggleExperimentalWrites()}
            className={`h-8 px-3.5 border font-mono text-[10.5px] uppercase tracking-[0.08em] transition-colors cursor-pointer shrink-0 ${
              experimentalWrites
                ? "bg-[#f4f4f5] text-black border-[#f4f4f5]"
                : "bg-black text-[#71717a] border-[#1c1c1f] hover:border-[#3f3f46]"
            }`}
          >
            {experimentalWrites ? "Unlocked" : "Locked"}
          </button>
        </section>
      )}

      {/* Haptic Feedback (macOS Taptic Engine) & Tactile Sound Effects */}
      <section className="px-6 py-5 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="text-[13px] font-medium text-[#f4f4f5] flex items-center gap-2 flex-wrap">
              <span>Haptic Feedback (Taptic Engine)</span>
              <span className="px-1.5 py-0.5 border border-[#27272a] bg-[#070708] font-mono text-[8.5px] uppercase tracking-[0.08em] text-[#a1a1aa]">
                {hapticsSupported === null
                  ? "Checking…"
                  : hapticsSupported
                    ? "Supported · Now"
                    : "Unsupported"}
              </span>
            </h3>
            <p className="font-mono text-[10.5px] text-[#52525b] mt-0.5">
              Immediate AppKit main-thread trackpad feedback on pointerdown (no-op on Windows)
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
            <button
              type="button"
              role="switch"
              data-fx="custom"
              aria-checked={hapticsEnabled}
              onClick={() => toggleHapticsEnabled()}
              className={`h-8 px-3.5 border font-mono text-[10.5px] uppercase tracking-[0.08em] transition-colors cursor-pointer shrink-0 ${
                hapticsEnabled
                  ? "bg-[#f4f4f5] text-black border-[#f4f4f5]"
                  : "bg-black text-[#71717a] border-[#1c1c1f] hover:border-[#3f3f46]"
              }`}
            >
              {hapticsEnabled ? "On" : "Off"}
            </button>
          </div>
        </div>

        {/* Dedicated Test Trackpad Haptic diagnostics row */}
        <div className="border border-[#1c1c1f] bg-[#050506] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 font-mono text-[10px] space-y-1">
            <div className="text-[#a1a1aa] uppercase tracking-[0.08em]">
              Test Trackpad Haptic{" "}
              <span className="text-[#52525b]">· isSupported={String(hapticsSupported)}</span>
            </div>
            <div className="text-[#71717a] truncate">{hapticsDetail}</div>
            <div className="text-[#d4d4d8] truncate">Last call: {lastHapticResult}</div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
            {(
              [
                ["Generic", HapticPattern.Generic],
                ["Alignment", HapticPattern.Alignment],
                ["LevelChange", HapticPattern.LevelChange],
              ] as const
            ).map(([label, pattern]) => (
              <button
                key={label}
                type="button"
                data-fx="custom"
                onPointerDown={() => {
                  performNow(pattern, true, (detail) => {
                    setLastHapticResult(detail);
                  });
                }}
                className="h-7 px-2.5 border border-[#27272a] hover:border-[#f4f4f5] font-mono text-[9.5px] uppercase tracking-[0.06em] text-[#d4d4d8] hover:text-[#f4f4f5] cursor-pointer"
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="pt-4 border-t border-[#1c1c1f] flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h3 className="text-[13px] font-medium text-[#f4f4f5]">
              Tactile UI Sound Effects
            </h3>
            <p className="font-mono text-[10.5px] text-[#52525b] mt-0.5">
              Global Web Audio mechanical detents across all tabs, switches, and sliders
            </p>
          </div>

          <button
            type="button"
            role="switch"
            data-fx="custom"
            aria-checked={soundEnabled}
            onClick={() => toggleSoundEnabled()}
            className={`h-8 px-3.5 border font-mono text-[10.5px] uppercase tracking-[0.08em] transition-colors cursor-pointer shrink-0 ${
              soundEnabled
                ? "bg-[#f4f4f5] text-black border-[#f4f4f5]"
                : "bg-black text-[#71717a] border-[#1c1c1f] hover:border-[#3f3f46]"
            }`}
          >
            {soundEnabled ? "On" : "Off"}
          </button>
        </div>

        <div className={`space-y-2 ${soundEnabled ? "opacity-100" : "opacity-40"}`}>
          <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.08em]">
            <span className="text-[#71717a]">Sound Effects Volume</span>
            <span className="text-[#f4f4f5] tabular-nums">{soundVolume}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            disabled={!soundEnabled}
            value={soundVolume}
            onChange={(e) => {
              const next = Number(e.target.value);
              setSoundVolume(next);
              uiAudio.playTick();
            }}
            aria-label="Sound Effects Volume"
            className="hairline-range w-full"
          />
        </div>
      </section>

      {/* Privacy & Location Breadcrumbs */}
      <section className="px-6 py-5 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h3 className="text-[13px] font-medium text-[#f4f4f5]">
              Last-Seen Breadcrumbs (Local Only)
            </h3>
            <p className="font-mono text-[10.5px] text-[#52525b] mt-0.5">
              Save timestamp, transport, and RFCOMM channel on connect/disconnect in profiles.json
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={breadcrumbsEnabled}
            onClick={() => {
              hapticGeneric();
              toggleBreadcrumbsEnabled();
            }}
            className={`h-8 px-3.5 border font-mono text-[10.5px] uppercase tracking-[0.08em] transition-colors cursor-pointer shrink-0 ${
              breadcrumbsEnabled
                ? "bg-[#f4f4f5] text-black border-[#f4f4f5]"
                : "bg-black text-[#71717a] border-[#1c1c1f] hover:border-[#3f3f46]"
            }`}
          >
            {breadcrumbsEnabled ? "On" : "Off"}
          </button>
        </div>

        <div className="pt-3 border-t border-[#1c1c1f] flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h3 className="text-[13px] font-medium text-[#f4f4f5]">
              Location Coordinates (Opt-In)
            </h3>
            <p className="font-mono text-[10.5px] text-[#52525b] mt-0.5">
              Attach OS lat/lon on manual breadcrumbs only. Strictly local — never synced to Firestore.
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={locationOptIn}
            onClick={() => {
              hapticGeneric();
              toggleLocationOptIn();
            }}
            className={`h-8 px-3.5 border font-mono text-[10.5px] uppercase tracking-[0.08em] transition-colors cursor-pointer shrink-0 ${
              locationOptIn
                ? "bg-[#f4f4f5] text-black border-[#f4f4f5]"
                : "bg-black text-[#71717a] border-[#1c1c1f] hover:border-[#3f3f46]"
            }`}
          >
            {locationOptIn ? "On" : "Off"}
          </button>
        </div>
        <div className="pt-3 border-t border-[#1c1c1f] flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h3 className="text-[13px] font-medium text-[#f4f4f5] flex items-center gap-2 flex-wrap">
              <span>Colorway Accent Tint (Opt-In)</span>
              <span className="px-1.5 py-0.5 border border-[#27272a] bg-[#070708] font-mono text-[8.5px] uppercase tracking-[0.08em] text-[#a1a1aa] inline-flex items-center gap-1.5">
                <span
                  className="w-1.5 h-1.5"
                  style={{
                    backgroundColor:
                      colorway?.accentHex ??
                      (lastColorway === "0x0a"
                        ? "#C8C3F7"
                        : lastColorway === "0x01"
                          ? "#E4E4E7"
                          : "#f4f4f5"),
                  }}
                />
                {colorway?.name ??
                  (lastColorway === "0x0a"
                    ? "Monet Lavender"
                    : lastColorway === "0x01"
                      ? "Agile White"
                      : "Vibrant Black")}
              </span>
            </h3>
            <p className="font-mono text-[10.5px] text-[#52525b] mt-0.5">
              Defaults to pure #000000 monochrome. Enable to apply detected OPOv1 0x010B tint.
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={accentTintEnabled}
            onClick={() => {
              hapticGeneric();
              toggleAccentTint();
            }}
            className={`h-8 px-3.5 border font-mono text-[10.5px] uppercase tracking-[0.08em] transition-colors cursor-pointer shrink-0 ${
              accentTintEnabled
                ? "bg-[#f4f4f5] text-black border-[#f4f4f5]"
                : "bg-black text-[#71717a] border-[#1c1c1f] hover:border-[#3f3f46]"
            }`}
          >
            {accentTintEnabled ? "On" : "Off"}
          </button>
        </div>
      </section>

      {/* Auto-connect */}
      <section className="px-6 py-5 flex items-center justify-between gap-4">
        <div>
          <h3 className="text-[13px] font-medium text-[#f4f4f5]">
            Auto-connect on launch
          </h3>
          <p className="font-mono text-[10.5px] text-[#52525b] mt-0.5">
            Skip cover screen when a local session is stored
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={preferences.autoConnect}
          onClick={() => {
            hapticGeneric();
            updatePreferences({ autoConnect: !preferences.autoConnect });
          }}
          className={`h-8 px-3.5 border font-mono text-[10.5px] uppercase tracking-[0.08em] transition-colors cursor-pointer ${
            preferences.autoConnect
              ? "bg-[#f4f4f5] text-black border-[#f4f4f5]"
              : "bg-black text-[#71717a] border-[#1c1c1f] hover:border-[#3f3f46]"
          }`}
        >
          {preferences.autoConnect ? "On" : "Off"}
        </button>
      </section>

      {/* Session & Testing */}
      <section className="px-6 py-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          {accountPhoto && !accountAvatarBroken ? (
            <img
              src={accountPhoto}
              alt={accountName}
              referrerPolicy="no-referrer"
              onError={() => setAccountAvatarBroken(true)}
              className="w-9 h-9 shrink-0 border border-[#27272a] object-cover grayscale contrast-110"
            />
          ) : (
            <span
              aria-hidden="true"
              className="w-9 h-9 shrink-0 border border-[#27272a] bg-[#0a0a0c] font-mono text-[13px] font-medium text-[#f4f4f5] inline-flex items-center justify-center"
            >
              {accountInitial}
            </span>
          )}
          <div className="min-w-0">
            <h3 className="text-[13px] font-medium text-[#f4f4f5] flex items-center gap-2 flex-wrap">
              <span className="truncate">{accountName}</span>
              <span className="px-1.5 py-0.5 border border-[#27272a] bg-[#070708] font-mono text-[8.5px] uppercase tracking-[0.08em] text-[#a1a1aa]">
                {accountProvider}
              </span>
            </h3>
            <p className="font-mono text-[10.5px] text-[#52525b] mt-0.5 truncate">
              {accountEmail} · <span className="text-[#a1a1aa]">{syncLabel}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {isAuthenticated && (
            <>
              <button
                type="button"
                role="switch"
                aria-checked={autoSyncPresets}
                onClick={toggleAutoSyncPresets}
                className={`h-8 px-3 border font-mono text-[10px] uppercase tracking-[0.06em] cursor-pointer ${
                  autoSyncPresets
                    ? "border-[#f4f4f5] bg-[#f4f4f5] text-black"
                    : "border-[#1c1c1f] bg-black text-[#71717a] hover:border-[#3f3f46]"
                }`}
              >
                Auto-Sync {autoSyncPresets ? "On" : "Off"}
              </button>
              <button
                type="button"
                disabled={isCloudSyncing}
                onClick={handleCloudSync}
                className="h-8 px-3 border border-[#1c1c1f] hover:border-[#f4f4f5] font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#d4d4d8] hover:text-[#f4f4f5] cursor-pointer disabled:opacity-45"
              >
                {isCloudSyncing ? "Syncing…" : "Sync Now"}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => void syncAll()}
            className="h-8 px-3 border border-[#1c1c1f] hover:border-[#f4f4f5] font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#a1a1aa] hover:text-[#f4f4f5] cursor-pointer"
          >
            Refresh
          </button>
          <button
            type="button"
            onClick={replayOnboarding}
            className="h-8 px-3 border border-[#1c1c1f] hover:border-[#f4f4f5] font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#f4f4f5] cursor-pointer"
          >
            Replay Onboarding
          </button>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="h-8 px-3 border border-[#1c1c1f] hover:border-[#dc2626] font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#a1a1aa] hover:text-[#dc2626] cursor-pointer"
          >
            Sign Out
          </button>
          <button
            type="button"
            onClick={() => void quitSiren()}
            className="h-8 px-3 border border-[#1c1c1f] hover:border-[#f4f4f5] font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#a1a1aa] hover:text-[#f4f4f5] cursor-pointer"
          >
            Quit ⌘Q
          </button>
        </div>
      </section>

      {/* About Siren */}
      <section className="px-6 py-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <SirenLogo size={32} />
          <div className="min-w-0">
            <h3 className="text-[13px] font-medium text-[#f4f4f5]">
              Siren Desktop Hub
            </h3>
            <p className="font-mono text-[10.5px] text-[#52525b] mt-0.5 truncate">
              v{APP_VERSION} · Source mark: /public/logo.png
            </p>
          </div>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#52525b] shrink-0">
          Tauri v2 · macOS
        </span>
      </section>
    </div>
  );
}

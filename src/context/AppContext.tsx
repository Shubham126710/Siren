import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { listen } from "@tauri-apps/api/event";
import { quitApp as ipcQuitApp } from "../lib/audioApi";
import {
  addressForProfile,
  connectHeadset,
  disconnectHeadset,
  forceRealmeResdpReopen,
  getHeadsetTelemetry,
  getHostDspStatus,
  getPassiveTraceStatus,
  setExperimentalWritesBridge,
  setPassiveTraceEnabled,
  isTauriRuntime,
  listPairedAudioDevices,
  loadOfflineProfiles,
  normalizeEqBands8,
  refreshMultipointBridge,
  saveOfflineProfiles,
  setAncModeBridge,
  setDualConnectionsBridge,
  setEqBandsBridge,
  type DeviceUsageStats,
  type HeadsetTelemetry,
  type HostDspStatus,
  type Opov1Colorway,
  type PairedHostEntry,
  type PassiveTraceSnapshot,
  type SecondaryDeviceStatus,
  type TouchBindingEntry,
} from "../lib/audioBridge";
import {
  canControlAnc,
  getDeviceCapabilities,
  supportsMutatingControls,
} from "../lib/deviceCapabilities";
import type { CloudSyncState } from "../lib/presetSync";
import { BUILTIN_PRESETS, findMatchingPreset } from "../lib/presets";
import { hapticGeneric, hapticLevelChange, setHapticsEnabled } from "../lib/haptics";
import { uiAudio } from "../lib/uiAudio";
import { APP_VERSION } from "../lib/version";
import {
  DEFAULT_EQ,
  type AmbientPreferences,
  type AncMode,
  type AppPreferences,
  type AppRoute,
  type AuthSession,
  type DeviceInfo,
  type DeviceProfileId,
  type EqPreset,
  type HubTab,
  type TraceEntry,
} from "../types/audio";
import { SIREN_STAGES, type SirenStageId } from "../data/sirenStages";

const STORAGE_KEY = "siren:state:v2";
const MAX_TRACE_ENTRIES = 28;
const ANC_CYCLE: readonly AncMode[] = ["noiseCanceling", "transparency", "normal"];

export type DocsModalKind =
  | "shortcuts"
  | "codec"
  | "acoustic"
  | "diagnostics"
  | null;

function isValidRssi(rssi: number | undefined): rssi is number {
  return typeof rssi === "number" && rssi < 0 && rssi > -99;
}

function isFlatBands(bands: readonly number[]): boolean {
  return bands.every((v) => v === 0);
}

interface PersistedState {
  authSession: AuthSession | null;
  onboardingComplete: boolean;
  selectedDeviceId: DeviceProfileId;
  selectedProfileLabel: string;
  activePresetId: string | null;
  lastEqBands: number[];
  customPresets: EqPreset[];
  ambientPrefs: AmbientPreferences;
  preferences: AppPreferences;
}

const DEFAULT_PERSISTED: PersistedState = {
  authSession: null,
  onboardingComplete: false,
  selectedDeviceId: "space-q45",
  selectedProfileLabel: "Studio Reference",
  activePresetId: null,
  lastEqBands: [...DEFAULT_EQ],
  customPresets: [],
  ambientPrefs: {
    ancStrength: 4,
    windReduction: false,
  },
  preferences: {
    autoConnect: true,
    sidebarCollapsed: false,
    inspectorOpen: true,
  },
};

function loadPersisted(): PersistedState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PERSISTED;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    return {
      ...DEFAULT_PERSISTED,
      ...parsed,
      ambientPrefs: {
        ...DEFAULT_PERSISTED.ambientPrefs,
        ...(parsed.ambientPrefs ?? {}),
      },
      preferences: {
        ...DEFAULT_PERSISTED.preferences,
        ...(parsed.preferences ?? {}),
      },
      customPresets: Array.isArray(parsed.customPresets)
        ? parsed.customPresets
        : [],
    };
  } catch {
    return DEFAULT_PERSISTED;
  }
}

function formatError(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  return "Unexpected device error";
}

function nowTimeLabel(): string {
  return new Date().toTimeString().slice(0, 8);
}

interface AppContextValue {
  route: AppRoute;
  activeTab: HubTab;
  navigate: (route: AppRoute) => void;
  setActiveTab: (tab: HubTab) => void;

  authSession: AuthSession | null;
  onboardingComplete: boolean;
  selectedDeviceId: DeviceProfileId;
  selectedProfileLabel: string;
  activePresetId: string | null;
  signIn: (session: AuthSession) => void;
  continueAsGuest: () => void;
  completeOnboarding: (profileLabel: string) => void;
  replayOnboarding: () => void;
  signOut: () => void;
  quitSiren: () => Promise<void>;

  device: DeviceInfo | null;
  telemetryCodec: string;
  pairedRssi: number | null;
  primaryHost: string | null;
  ancMode: AncMode;
  eqBands: number[];
  isEqBypassed: boolean;
  charging: boolean;
  dualConnections: boolean;
  secondaryDevice: SecondaryDeviceStatus;
  pairedHosts: PairedHostEntry[];
  touchBindings: TouchBindingEntry[];
  activeEqPresetId: number | null;
  telemetryStale: boolean;
  lastOpov1Error: string | null;
  forceReopenCh6: () => Promise<void>;
  isReopeningCh6: boolean;
  selectedDspPresetId: string;
  setSelectedDspPresetId: (id: string) => void;
  passiveTrace: PassiveTraceSnapshot | null;
  refreshPassiveTrace: () => Promise<void>;
  togglePassiveTrace: (enabled?: boolean) => Promise<void>;
  experimentalWrites: boolean;
  toggleExperimentalWrites: (enabled?: boolean) => Promise<void>;
  hapticsEnabled: boolean;
  toggleHapticsEnabled: (enabled?: boolean) => void;
  soundEnabled: boolean;
  toggleSoundEnabled: (enabled?: boolean) => void;
  soundVolume: number;
  setSoundVolume: (vol: number) => void;
  breadcrumbsEnabled: boolean;
  toggleBreadcrumbsEnabled: () => void;
  locationOptIn: boolean;
  toggleLocationOptIn: () => void;
  activeDeviceAddress: string;
  focusFindMyCounter: number;
  openFindMyDevice: () => void;
  opov1Switches: Record<string, boolean>;
  setOpov1SwitchLocal: (key: string, enabled: boolean) => void;
  colorway: Opov1Colorway | null;
  lastColorway: string | null;
  accentTintEnabled: boolean;
  toggleAccentTint: () => void;
  rememberedAncStrength: number;
  setRememberedAncStrength: (byte: number) => void;
  ancCycleMask: number;
  setAncCycleMask: (mask: number) => void;
  gestureBackup: TouchBindingEntry[];
  setGestureBackup: (rows: TouchBindingEntry[]) => void;
  customEqSlots: number | null;
  volumeEnhancer: boolean | null;
  inEarLeft: boolean | null;
  inEarRight: boolean | null;
  usageStats: DeviceUsageStats | null;
  hostDsp: HostDspStatus | null;
  isDualUpdating: boolean;
  isLoading: boolean;
  isAncUpdating: boolean;
  isEqUpdating: boolean;
  isConnUpdating: boolean;
  isSwitchingDevice: boolean;
  error: string | null;
  runLog: TraceEntry[];
  clearError: () => void;
  clearRunLog: () => void;
  syncAll: () => Promise<void>;
  changeAncMode: (mode: AncMode) => Promise<void>;
  cycleAncMode: () => Promise<void>;
  setEqDraft: (bands: number[]) => void;
  commitEq: (bands: number[], explicitPresetId?: string | null) => Promise<void>;
  toggleBypassEq: () => Promise<void>;
  toggleDualConnections: (next?: boolean) => Promise<void>;
  refreshMultipoint: () => Promise<void>;
  toggleConnection: () => Promise<void>;
  switchDevice: (deviceId: DeviceProfileId) => Promise<void>;
  exportProfile: () => void;

  // Stage, overlays, and keyboard feedback
  showParticleStage: boolean;
  toggleParticleStage: () => void;
  webglPaused: boolean;
  toggleWebglPaused: () => void;
  activeStageId: SirenStageId;
  setActiveStageId: (id: SirenStageId) => void;
  cycleStage: () => void;
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  activeModal: DocsModalKind;
  setActiveModal: (modal: DocsModalKind) => void;
  pressedKey: string | null;
  flashKey: (key: string) => void;

  allPresets: EqPreset[];
  customPresets: EqPreset[];
  allCustomPresetRecords: EqPreset[];
  replaceCustomPresetRecords: (records: EqPreset[]) => void;
  autoSyncPresets: boolean;
  toggleAutoSyncPresets: () => void;
  cloudSyncState: CloudSyncState;
  lastCloudSyncAt: number | null;
  setCloudSyncStatus: (state: CloudSyncState, syncedAt?: number | null) => void;
  syncNowCounter: number;
  requestCloudSync: () => void;
  saveCustomPreset: (label: string, description: string, bands: number[]) => EqPreset;
  deleteCustomPreset: (id: string) => void;
  ambientPrefs: AmbientPreferences;
  updateAmbientPrefs: (patch: Partial<AmbientPreferences>) => void;
  preferences: AppPreferences;
  updatePreferences: (patch: Partial<AppPreferences>) => void;
  setSelectedProfileLabel: (label: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function inferProfileId(name: string, model: string): DeviceProfileId {
  const hay = `${name} ${model}`.toLowerCase();
  if (hay.includes("t310") || hay.includes("realme")) return "realme-t310";
  if (hay.includes("q20i") || hay.includes("a3004")) return "q20i";
  if (hay.includes("liberty 4") || hay.includes("a3947")) return "liberty-4-nc";
  if (hay.includes("q30") || hay.includes("a3028")) return "life-q30";
  return "space-q45";
}

function isRealmePaired(d: { name: string; model: string; vendor?: string }): boolean {
  const hay = `${d.name} ${d.model}`.toLowerCase();
  return d.vendor === "realme" || hay.includes("realme") || hay.includes("t310");
}

function isLikelyAudioName(name: string): boolean {
  const lower = name.toLowerCase();
  return [
    "buds",
    "pods",
    "headphone",
    "headset",
    "earbud",
    "earphone",
    "soundcore",
    "realme",
    "anker",
    "sony",
    "wh-",
    "wf-",
    "bose",
    "jbl",
    "beats",
    "sennheiser",
    "marshall",
    "oneplus",
    "oppo",
    "nothing",
    "audio",
  ].some((marker) => lower.includes(marker));
}

function normalizeAddr(addr: string | null | undefined): string {
  return (addr ?? "").replace(/[^a-fA-F0-9]/g, "").toLowerCase();
}

/**
 * Pick the best paired headset on launch or reconnect:
 * always prefer an actively connected OS headset (including `realme Buds T310`)
 * over a previously persisted offline `soundcore Q20i`.
 */
function pickPreferredPairedDevice<
  T extends {
    address: string;
    name: string;
    model: string;
    isConnected: boolean;
    isSoundcore: boolean;
    vendor?: string;
  },
>(paired: readonly T[], preferredAddress?: string | null): T | undefined {
  const connectedSoundcore = paired.find(
    (d) => d.isConnected && (d.isSoundcore || d.vendor === "soundcore"),
  );
  if (connectedSoundcore) return connectedSoundcore;

  const connectedRealme = paired.find((d) => d.isConnected && isRealmePaired(d));
  if (connectedRealme) return connectedRealme;

  const connectedAudio = paired.find(
    (d) => d.isConnected && isLikelyAudioName(d.name),
  );
  if (connectedAudio) return connectedAudio;

  if (preferredAddress) {
    const norm = normalizeAddr(preferredAddress);
    const matchingConnected = paired.find(
      (d) => d.isConnected && normalizeAddr(d.address) === norm,
    );
    if (matchingConnected) return matchingConnected;
  }

  const offlineSoundcore = paired.find(
    (d) => d.isSoundcore || d.vendor === "soundcore",
  );
  if (offlineSoundcore) return offlineSoundcore;

  return paired.find((d) => isRealmePaired(d));
}

function telemetryToDeviceInfo(t: HeadsetTelemetry): DeviceInfo {
  const left = typeof t.batteryLeft === "number" ? t.batteryLeft : t.battery;
  const right = typeof t.batteryRight === "number" ? t.batteryRight : t.battery;
  const hasPerBud =
    typeof t.batteryLeft === "number" && typeof t.batteryRight === "number";
  return {
    name: t.deviceName,
    model: t.deviceModel,
    batteryLeft: left,
    batteryRight: right,
    batteryCase:
      typeof t.batteryCase === "number"
        ? t.batteryCase
        : hasPerBud
          ? null
          : null,
    batteryReported: t.batteryReported ?? true,
    isConnected: t.linkState === "connected",
    firmware: t.firmware,
  };
}

export function AppProvider({ children }: { children: ReactNode }) {
  const initial = useMemo(() => loadPersisted(), []);

  const [route, setRoute] = useState<AppRoute>(() =>
    initial.onboardingComplete &&
    initial.authSession !== null &&
    initial.preferences.autoConnect
      ? "app"
      : "cover",
  );
  const [activeTab, setActiveTab] = useState<HubTab>("overview");

  const [authSession, setAuthSession] = useState<AuthSession | null>(
    initial.authSession,
  );
  const [onboardingComplete, setOnboardingComplete] = useState<boolean>(
    initial.onboardingComplete,
  );
  const [selectedDeviceId, setSelectedDeviceId] = useState<DeviceProfileId>(
    initial.selectedDeviceId,
  );
  const [selectedProfileLabel, setSelectedProfileLabel] = useState<string>(
    initial.selectedProfileLabel,
  );
  const [activePresetId, setActivePresetId] = useState<string | null>(
    initial.activePresetId,
  );
  const [allCustomPresetRecords, setAllCustomPresetRecords] = useState<EqPreset[]>(
    initial.customPresets,
  );
  const customPresets = useMemo(
    () => allCustomPresetRecords.filter((p) => !p.deletedAt),
    [allCustomPresetRecords],
  );
  const [autoSyncPresets, setAutoSyncPresets] = useState(true);
  const [cloudSyncState, setCloudSyncState] = useState<CloudSyncState>("idle");
  const [lastCloudSyncAt, setLastCloudSyncAt] = useState<number | null>(null);
  const [syncNowCounter, setSyncNowCounter] = useState(0);
  const setCloudSyncStatus = useCallback(
    (state: CloudSyncState, syncedAt?: number | null) => {
      setCloudSyncState(state);
      if (syncedAt !== undefined) setLastCloudSyncAt(syncedAt);
    },
    [],
  );
  const toggleAutoSyncPresets = useCallback(() => {
    setAutoSyncPresets((prev) => !prev);
  }, []);
  const requestCloudSync = useCallback(() => {
    setSyncNowCounter((c) => c + 1);
  }, []);
  const replaceCustomPresetRecords = useCallback((records: EqPreset[]) => {
    setAllCustomPresetRecords(records);
  }, []);
  const [ambientPrefs, setAmbientPrefs] = useState<AmbientPreferences>(
    initial.ambientPrefs,
  );
  const [preferences, setPreferences] = useState<AppPreferences>(
    initial.preferences,
  );

  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const [telemetryCodec, setTelemetryCodec] = useState<string>("");
  const [pairedRssi, setPairedRssi] = useState<number | null>(null);
  const [primaryHost, setPrimaryHost] = useState<string | null>(null);
  const [ancMode, setAncMode] = useState<AncMode>("normal");
  const [eqBands, setEqBands] = useState<number[]>(
    Array.isArray(initial.lastEqBands) && initial.lastEqBands.length === 8
      ? [...initial.lastEqBands]
      : [...DEFAULT_EQ],
  );
  const [persistedEq, setPersistedEq] = useState<number[]>(
    Array.isArray(initial.lastEqBands) && initial.lastEqBands.length === 8
      ? [...initial.lastEqBands]
      : [...DEFAULT_EQ],
  );
  const [bypassSnapshot, setBypassSnapshot] = useState<number[] | null>(null);
  const [charging, setCharging] = useState(false);
  const [dualConnections, setDualConnections] = useState(true);
  const [secondaryDevice, setSecondaryDevice] = useState<SecondaryDeviceStatus>({
    connected: false,
    name: null,
    known: false,
  });
  const [pairedHosts, setPairedHosts] = useState<PairedHostEntry[]>([]);
  const [touchBindings, setTouchBindings] = useState<TouchBindingEntry[]>([]);
  const [activeEqPresetId, setActiveEqPresetId] = useState<number | null>(null);
  const [telemetryStale, setTelemetryStale] = useState(false);
  const [lastOpov1Error, setLastOpov1Error] = useState<string | null>(null);
  const [isReopeningCh6, setIsReopeningCh6] = useState(false);
  const ch6ReopenInFlightRef = useRef(false);
  const [selectedDspPresetId, setSelectedDspPresetId] = useState<string>(
    "realme-original-sound",
  );
  const [passiveTrace, setPassiveTrace] = useState<PassiveTraceSnapshot | null>(null);
  const [experimentalWrites, setExperimentalWrites] = useState(false);
  const [hapticsEnabled, setHapticsEnabledState] = useState(true);
  const [soundEnabled, setSoundEnabledState] = useState(true);
  const [soundVolume, setSoundVolumeState] = useState(55);
  const [breadcrumbsEnabled, setBreadcrumbsEnabled] = useState(true);
  const [locationOptIn, setLocationOptIn] = useState(false);
  const [opov1Switches, setOpov1Switches] = useState<Record<string, boolean>>({});
  const [colorway, setColorway] = useState<Opov1Colorway | null>(null);
  const [lastColorway, setLastColorway] = useState<string | null>(null);
  const [accentTintEnabled, setAccentTintEnabled] = useState(false);
  const [rememberedAncStrength, setRememberedAncStrength] = useState(0x08);
  const [ancCycleMask, setAncCycleMask] = useState(0x07);
  const [gestureBackup, setGestureBackup] = useState<TouchBindingEntry[]>([]);
  const [customEqSlots, setCustomEqSlots] = useState<number | null>(null);
  const [volumeEnhancer, setVolumeEnhancer] = useState<boolean | null>(null);
  const [inEarLeft, setInEarLeft] = useState<boolean | null>(null);
  const [inEarRight, setInEarRight] = useState<boolean | null>(null);
  const [usageStats, setUsageStats] = useState<DeviceUsageStats | null>(null);
  const setOpov1SwitchLocal = useCallback((key: string, enabled: boolean) => {
    setOpov1Switches((prev) => ({ ...prev, [key]: enabled }));
  }, []);
  const toggleAccentTint = useCallback(() => {
    setAccentTintEnabled((prev) => !prev);
  }, []);
  const [activeDeviceAddress, setActiveDeviceAddress] = useState<string>(
    addressForProfile(initial.selectedDeviceId),
  );
  const [focusFindMyCounter, setFocusFindMyCounter] = useState(0);
  const toggleBreadcrumbsEnabled = useCallback(() => {
    setBreadcrumbsEnabled((prev) => !prev);
  }, []);
  const toggleLocationOptIn = useCallback(() => {
    setLocationOptIn((prev) => !prev);
  }, []);
  const openFindMyDevice = useCallback(() => {
    setRoute("app");
    setActiveTab("devices");
    setFocusFindMyCounter((c) => c + 1);
  }, []);
  const [hostDsp, setHostDsp] = useState<HostDspStatus | null>(null);
  const [isDualUpdating, setIsDualUpdating] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isAncUpdating, setIsAncUpdating] = useState(false);
  const [isEqUpdating, setIsEqUpdating] = useState(false);
  const [isConnUpdating, setIsConnUpdating] = useState(false);
  const [isSwitchingDevice, setIsSwitchingDevice] = useState(false);
  const [error, setErrorState] = useState<string | null>(null);
  const [errorDeviceAddress, setErrorDeviceAddress] = useState<string | null>(null);
  const [runLog, setRunLog] = useState<TraceEntry[]>([]);

  const [showParticleStage, setShowParticleStage] = useState(true);
  const [webglPaused, setWebglPaused] = useState(false);
  const [activeStageId, setActiveStageId] = useState<SirenStageId>("spatial");
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [activeModal, setActiveModal] = useState<DocsModalKind>(null);
  const [pressedKey, setPressedKey] = useState<string | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const offlineLoadedRef = useRef(false);
  const bootstrapRanRef = useRef(false);
  const activeAddressRef = useRef<string | null>(null);
  const savedEqRef = useRef<{ presetId: string | null; bands: number[] }>({
    presetId: initial.activePresetId,
    bands:
      Array.isArray(initial.lastEqBands) && initial.lastEqBands.length === 8
        ? [...initial.lastEqBands]
        : [...DEFAULT_EQ],
  });

  const setError = useCallback((message: string | null, deviceAddr?: string | null) => {
    setErrorState(message);
    if (message === null) {
      setErrorDeviceAddress(null);
    } else if (deviceAddr !== undefined) {
      setErrorDeviceAddress(deviceAddr);
    } else {
      setErrorDeviceAddress(activeAddressRef.current);
    }
  }, []);

  const visibleError = useMemo(() => {
    if (!error) return null;
    if (!errorDeviceAddress || !activeAddressRef.current) return error;
    return normalizeAddr(errorDeviceAddress) === normalizeAddr(activeAddressRef.current)
      ? error
      : null;
  }, [error, errorDeviceAddress, device?.model, selectedDeviceId]);

  const flashKey = useCallback((key: string) => {
    setPressedKey(key);
    if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => {
      setPressedKey(null);
    }, 100);
  }, []);

  const pushTrace = useCallback(
    (command: string, detail: string, durationMs: number, status: "ok" | "error") => {
      const entry: TraceEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: nowTimeLabel(),
        command,
        detail,
        durationMs: Math.max(0, Math.round(durationMs)),
        status,
      };
      setRunLog((prev) => [entry, ...prev].slice(0, MAX_TRACE_ENTRIES));
    },
    [],
  );

  useEffect(() => {
    const payload: PersistedState = {
      authSession,
      onboardingComplete,
      selectedDeviceId,
      selectedProfileLabel,
      activePresetId,
      lastEqBands: persistedEq,
      customPresets,
      ambientPrefs,
      preferences,
    };
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota issues
    }
  }, [
    authSession,
    onboardingComplete,
    selectedDeviceId,
    selectedProfileLabel,
    activePresetId,
    persistedEq,
    customPresets,
    ambientPrefs,
    preferences,
  ]);

  const applyTelemetryEqSafely = useCallback(
    (hwEq: readonly number[], knownPresets: readonly EqPreset[]) => {
      const saved = savedEqRef.current;
      const savedIsNonFlat = !isFlatBands(saved.bands);
      const shouldPreserveSaved =
        isFlatBands(hwEq) && savedIsNonFlat && saved.presetId !== "flat";

      if (shouldPreserveSaved) {
        setEqBands([...saved.bands]);
        setPersistedEq([...saved.bands]);
        if (saved.presetId) {
          setActivePresetId(saved.presetId);
        }
        return { usedSaved: true, bands: [...saved.bands] };
      }

      const next = [...hwEq];
      const matched = findMatchingPreset(next, knownPresets);
      setEqBands(next);
      setPersistedEq(next);
      setActivePresetId(matched?.id ?? null);
      savedEqRef.current = { presetId: matched?.id ?? null, bands: next };
      if (matched) {
        setSelectedProfileLabel(matched.label);
      }
      return { usedSaved: false, bands: next };
    },
    [],
  );

  const syncAll = useCallback(async () => {
    setError(null);
    const t0 = performance.now();
    try {
      const telemetry = await getHeadsetTelemetry();
      const caps = getDeviceCapabilities(telemetry.deviceModel);
      const canMutate = supportsMutatingControls(caps.supportStatus);
      setDevice(telemetryToDeviceInfo(telemetry));
      setTelemetryCodec(telemetry.codec);
      setCharging(telemetry.charging);
      if (telemetry.linkState !== "connected") {
        setActiveEqPresetId(null);
        setPairedHosts([]);
        setTouchBindings([]);
        setTelemetryStale(false);
        setLastOpov1Error(null);
      } else {
        setTelemetryStale(telemetry.telemetryStale === true);
        setLastOpov1Error(telemetry.lastOpov1Error ?? null);
        if (typeof telemetry.activeEqPresetId === "number") {
          setActiveEqPresetId(telemetry.activeEqPresetId);
        }
        if (Array.isArray(telemetry.pairedHosts) && telemetry.pairedHosts.length > 0) {
          setPairedHosts(telemetry.pairedHosts);
        }
        if (Array.isArray(telemetry.touchBindings) && telemetry.touchBindings.length > 0) {
          setTouchBindings(telemetry.touchBindings);
        }
      }
      if (canMutate) {
        setAncMode(telemetry.ancMode);
        const knownPresets = [...BUILTIN_PRESETS, ...customPresets];
        applyTelemetryEqSafely(telemetry.eqBands, knownPresets);
        if (typeof telemetry.dualConnections === "boolean") {
          setDualConnections(telemetry.dualConnections);
        }
        if (telemetry.secondaryDevice) {
          setSecondaryDevice(telemetry.secondaryDevice);
        }
      } else {
        // Never hydrate cached Soundcore / profiles.json EQ onto a PROBE ONLY device.
        if (caps.supportsAncControl) {
          setAncMode(telemetry.ancMode);
        }
        setEqBands([...DEFAULT_EQ]);
        setDualConnections(false);
        setSecondaryDevice(
          telemetry.secondaryDevice ?? { connected: false, name: null, known: false },
        );
      }
      if (telemetry.primaryHostName !== undefined) {
        setPrimaryHost(telemetry.primaryHostName ?? null);
      }
      if (isTauriRuntime()) {
        try {
          const paired = await listPairedAudioDevices();
          const activeNorm = normalizeAddr(activeAddressRef.current);
          const match =
            (activeNorm
              ? paired.find((d) => normalizeAddr(d.address) === activeNorm)
              : undefined) ??
            pickPreferredPairedDevice(paired, activeAddressRef.current);
          setPairedRssi(match && isValidRssi(match.rssi) ? match.rssi : null);
        } catch {
          // Non-fatal
        }
      }
      pushTrace("sync_state", `${telemetry.deviceModel} · ${telemetry.ancMode}`, performance.now() - t0, "ok");
    } catch (err) {
      const message = formatError(err);
      setError(message);
      pushTrace("sync_state", message, performance.now() - t0, "error");
    } finally {
      setIsLoading(false);
    }
  }, [applyTelemetryEqSafely, customPresets, pushTrace]);

  useEffect(() => {
    // Guard against React Strict Mode dev double-mount firing concurrent
    // connectHeadset() calls and triggering IOBluetooth 0xe00002bc collisions.
    if (bootstrapRanRef.current) return;
    bootstrapRanRef.current = true;

    const bootstrap = async () => {
      try {
        const offlineStore = await loadOfflineProfiles();
        const loadedCustomPresets: EqPreset[] =
          offlineStore.presets.length > 0
            ? offlineStore.presets.map((p) => ({
                id: p.id,
                label: p.label,
                description: p.description,
                bands: [...p.bands],
                isCustom: true,
                updatedAt: p.updatedAt ?? null,
                deletedAt: p.deletedAt ?? null,
              }))
            : initial.customPresets;
        const knownPresets = [...BUILTIN_PRESETS, ...loadedCustomPresets.filter((p) => !p.deletedAt)];

        if (typeof offlineStore.autoSyncPresets === "boolean") {
          setAutoSyncPresets(offlineStore.autoSyncPresets);
        }
        if (typeof offlineStore.breadcrumbsEnabled === "boolean") {
          setBreadcrumbsEnabled(offlineStore.breadcrumbsEnabled);
        }
        if (typeof offlineStore.locationOptIn === "boolean") {
          setLocationOptIn(offlineStore.locationOptIn);
        }
        if (typeof offlineStore.lastColorway === "string") {
          setLastColorway(offlineStore.lastColorway);
        }
        if (typeof offlineStore.accentTintEnabled === "boolean") {
          setAccentTintEnabled(offlineStore.accentTintEnabled);
        }
        if (typeof offlineStore.rememberedAncStrength === "number") {
          setRememberedAncStrength(offlineStore.rememberedAncStrength);
        }
        if (typeof offlineStore.ancCycleMask === "number") {
          setAncCycleMask(offlineStore.ancCycleMask);
        }
        if (Array.isArray(offlineStore.gestureBackup)) {
          setGestureBackup(offlineStore.gestureBackup);
        }
        if (offlineStore.usageStats) {
          setUsageStats(offlineStore.usageStats);
        }

        if (typeof offlineStore.dualConnections === "boolean") {
          setDualConnections(offlineStore.dualConnections);
        }
        if (typeof offlineStore.experimentalWrites === "boolean") {
          setExperimentalWrites(offlineStore.experimentalWrites);
          if (offlineStore.experimentalWrites) {
            void setExperimentalWritesBridge(true);
          }
        }
        if (typeof offlineStore.hapticsEnabled === "boolean") {
          setHapticsEnabledState(offlineStore.hapticsEnabled);
          setHapticsEnabled(offlineStore.hapticsEnabled);
        }
        if (typeof offlineStore.soundEnabled === "boolean") {
          setSoundEnabledState(offlineStore.soundEnabled);
          uiAudio.setSfxEnabled(offlineStore.soundEnabled);
        }
        if (typeof offlineStore.soundVolume === "number") {
          const clamped = Math.max(0, Math.min(100, Math.round(offlineStore.soundVolume)));
          setSoundVolumeState(clamped);
          uiAudio.setSfxVolume(clamped / 100);
        }
        if (offlineStore.presets.length > 0) {
          setAllCustomPresetRecords(loadedCustomPresets);
        }

        // Hydrate saved EQ & preset BEFORE connecting to hardware so a flat
        // [0,0,0,0,0,0,0,0] device packet never silently resets a saved preset.
        const savedBands =
          Array.isArray(offlineStore.activeEqBands) &&
          offlineStore.activeEqBands.length === 8
            ? [...offlineStore.activeEqBands]
            : savedEqRef.current.bands;
        const savedPresetId =
          offlineStore.activePresetId !== undefined
            ? offlineStore.activePresetId
            : savedEqRef.current.presetId ??
              findMatchingPreset(savedBands, knownPresets)?.id ??
              null;

        savedEqRef.current = { presetId: savedPresetId, bands: savedBands };
        setActivePresetId(savedPresetId);
        setEqBands(savedBands);
        setPersistedEq(savedBands);
        if (offlineStore.activeProfile) {
          setSelectedProfileLabel(offlineStore.activeProfile);
        }

        if (isTauriRuntime()) {
          // Prefer any actively connected OS headset (e.g. realme Buds T310) before
          // falling back to an offline persisted Soundcore Q20i.
          const paired = await listPairedAudioDevices();
          const preferred = pickPreferredPairedDevice(paired);

          if (preferred) {
            setError(null);
            activeAddressRef.current = preferred.address;
            setActiveDeviceAddress(preferred.address);
            setPairedRssi(isValidRssi(preferred.rssi) ? preferred.rssi : null);
            const inferredId = inferProfileId(preferred.name, preferred.model);
            setSelectedDeviceId(inferredId);
            setDevice({
              name: preferred.name,
              model: preferred.model,
              batteryLeft: 0,
              batteryRight: 0,
              batteryCase: inferredId === "liberty-4-nc" ? 0 : null,
              batteryReported: false,
              isConnected: false,
              firmware: "—",
            });
            // Skip opening RFCOMM on launch when the preferred device is offline
            // so the desktop UI opens instantaneously with zero IOBluetooth stall.
            if (!preferred.isConnected) {
              setTelemetryCodec("Offline · Connect in Bluetooth");
              pushTrace(
                "bootstrap",
                `${preferred.name} is offline — skipped RFCOMM open`,
                0,
                "ok",
              );
              setIsLoading(false);
              return;
            }
            try {
              const telemetry = await connectHeadset(preferred.address);
              const caps = getDeviceCapabilities(telemetry.deviceModel);
              const canMutate = supportsMutatingControls(caps.supportStatus);
              setError(null);
              setDevice(telemetryToDeviceInfo(telemetry));
              setTelemetryCodec(telemetry.codec);
              setCharging(telemetry.charging);
              if (telemetry.linkState !== "connected") {
                setActiveEqPresetId(null);
                setPairedHosts([]);
                setTouchBindings([]);
                setTelemetryStale(false);
                setLastOpov1Error(null);
              } else {
                setTelemetryStale(telemetry.telemetryStale === true);
                setLastOpov1Error(telemetry.lastOpov1Error ?? null);
                if (typeof telemetry.activeEqPresetId === "number") {
                  setActiveEqPresetId(telemetry.activeEqPresetId);
                }
                if (Array.isArray(telemetry.pairedHosts) && telemetry.pairedHosts.length > 0) {
                  setPairedHosts(telemetry.pairedHosts);
                }
                if (Array.isArray(telemetry.touchBindings) && telemetry.touchBindings.length > 0) {
                  setTouchBindings(telemetry.touchBindings);
                }
              }
              if (telemetry.primaryHostName !== undefined) {
                setPrimaryHost(telemetry.primaryHostName ?? null);
              }
              if (canMutate) {
                setAncMode(telemetry.ancMode);
                if (typeof telemetry.dualConnections === "boolean") {
                  setDualConnections(telemetry.dualConnections);
                }
                if (telemetry.secondaryDevice) {
                  setSecondaryDevice(telemetry.secondaryDevice);
                }
                const eqResolution = applyTelemetryEqSafely(
                  telemetry.eqBands,
                  knownPresets,
                );
                pushTrace(
                  "connect_headset",
                  `${telemetry.deviceName} (${telemetry.codec})`,
                  0,
                  "ok",
                );
                if (eqResolution.usedSaved && telemetry.linkState === "connected") {
                  try {
                    await setEqBandsBridge(eqResolution.bands);
                    pushTrace(
                      "restore_eq",
                      `${savedPresetId ?? "custom"} [${eqResolution.bands.join(",")}]`,
                      0,
                      "ok",
                    );
                  } catch (restoreErr) {
                    pushTrace("restore_eq", formatError(restoreErr), 0, "error");
                  }
                }
              } else {
                // Keep live view flat/unreported on non-writable devices while preserving saved Soundcore profile on disk.
                setEqBands([...DEFAULT_EQ]);
                setDualConnections(false);
                setSecondaryDevice(
                  telemetry.secondaryDevice ?? { connected: false, name: null, known: false },
                );
                pushTrace(
                  "connect_headset",
                  `${telemetry.deviceName} (${telemetry.codec})`,
                  0,
                  "ok",
                );
              }
              setIsLoading(false);
              return;
            } catch (err) {
              const message = formatError(err);
              setError(message, preferred.address);
              pushTrace("connect_headset", message, 0, "error");
              setIsLoading(false);
              return;
            }
          }
        }

        // Browser preview / non-Tauri fallback: preserve saved preset & apply to fallback transport.
        const savedIsNonFlat = !isFlatBands(savedBands);
        if (savedIsNonFlat && savedPresetId !== "flat") {
          try {
            await setEqBandsBridge(savedBands);
          } catch {
            // Non-fatal in preview
          }
        }
        await syncAll();
      } catch (err) {
        setError(formatError(err));
        await syncAll();
      } finally {
        offlineLoadedRef.current = true;
      }
    };
    void bootstrap();
  }, [applyTelemetryEqSafely, initial.customPresets, pushTrace, syncAll]);

  // Persist offline EQ profiles atomically into app_data_dir()/profiles.json (or localStorage fallback).
  useEffect(() => {
    if (!offlineLoadedRef.current) return;
    const payload = {
      activeProfile: selectedProfileLabel,
      activePresetId,
      activeEqBands: normalizeEqBands8(persistedEq),
      selectedDeviceAddress: addressForProfile(selectedDeviceId),
      dualConnections,
      experimentalWrites,
      hapticsEnabled,
      soundEnabled,
      soundVolume,
      autoSyncPresets,
      breadcrumbsEnabled,
      locationOptIn,
      lastColorway,
      accentTintEnabled,
      rememberedAncStrength,
      ancCycleMask,
      gestureBackup,
      usageStats: usageStats ?? undefined,
      presets: allCustomPresetRecords.map((p) => ({
        id: p.id,
        label: p.label,
        description: p.description,
        bands: normalizeEqBands8(p.bands),
        isCustom: true,
        updatedAt: p.updatedAt ?? null,
        deletedAt: p.deletedAt ?? null,
      })),
    };
    void saveOfflineProfiles(payload);
  }, [
    accentTintEnabled,
    activePresetId,
    allCustomPresetRecords,
    ancCycleMask,
    autoSyncPresets,
    breadcrumbsEnabled,
    dualConnections,
    experimentalWrites,
    gestureBackup,
    hapticsEnabled,
    lastColorway,
    locationOptIn,
    rememberedAncStrength,
    soundEnabled,
    soundVolume,
    persistedEq,
    selectedDeviceId,
    selectedProfileLabel,
    usageStats,
  ]);

  // Opt-in colorway accent tint (strictly pure #000000/#f4f4f5 monochrome unless enabled).
  useEffect(() => {
    const activeHex =
      accentTintEnabled && colorway?.accentHex
        ? colorway.accentHex
        : accentTintEnabled && lastColorway === "0x0a"
          ? "#C8C3F7"
          : "#f4f4f5";
    document.documentElement.style.setProperty("--siren-accent", activeHex);
  }, [accentTintEnabled, colorway?.accentHex, lastColorway]);

  const changeAncMode = useCallback(
    async (nextMode: AncMode) => {
      const caps = getDeviceCapabilities(device?.model);
      const isVerifiedAncOnly =
        caps.supportsAncControl === true && !supportsMutatingControls(caps.supportStatus);
      const isExpAnc =
        !isVerifiedAncOnly && caps.supportStatus === "probe_only" && experimentalWrites;
      if (!canControlAnc(caps, experimentalWrites)) {
        return;
      }
      hapticLevelChange();
      uiAudio.playAncMode(nextMode);
      const previous = ancMode;
      // Wait for real 0x8404 ACK on OPOv1 ch.6 before updating Active Mode.
      if (!isExpAnc && !isVerifiedAncOnly) {
        setAncMode(nextMode);
      }
      setIsAncUpdating(true);
      setError(null);
      const t0 = performance.now();
      try {
        await setAncModeBridge(nextMode);
        setAncMode(nextMode);
        if (isVerifiedAncOnly || isExpAnc) {
          // Confirmed 0x8404 status=0x00 ACK over OPOv1 ch.6.
          hapticGeneric();
        }
        pushTrace(
          "set_anc_mode",
          `${nextMode}${isVerifiedAncOnly ? " (OPOv1 ch.6)" : isExpAnc ? " (exp ch.6)" : ""}`,
          performance.now() - t0,
          "ok",
        );
      } catch (err) {
        const message = formatError(err);
        if (!isExpAnc && !isVerifiedAncOnly) {
          setAncMode(previous);
        }
        setError(message);
        pushTrace("set_anc_mode", message, performance.now() - t0, "error");
      } finally {
        setIsAncUpdating(false);
      }
    },
    [ancMode, device?.model, experimentalWrites, pushTrace, setError],
  );

  const cycleAncMode = useCallback(async () => {
    const caps = getDeviceCapabilities(device?.model);
    if (!canControlAnc(caps, experimentalWrites)) {
      return;
    }
    const idx = ANC_CYCLE.indexOf(ancMode);
    const next = ANC_CYCLE[(idx + 1) % ANC_CYCLE.length];
    await changeAncMode(next);
  }, [ancMode, changeAncMode, device?.model, experimentalWrites]);

  const commitEq = useCallback(
    async (nextBands: number[], explicitPresetId?: string | null) => {
      if (!supportsMutatingControls(getDeviceCapabilities(device?.model).supportStatus)) {
        return;
      }
      const prevBands = [...persistedEq];
      const prevPresetId = activePresetId;
      const knownPresets = [...BUILTIN_PRESETS, ...customPresets];
      const resolvedPreset =
        explicitPresetId !== undefined
          ? knownPresets.find((p) => p.id === explicitPresetId) ?? null
          : findMatchingPreset(nextBands, knownPresets);
      const nextPresetId =
        explicitPresetId !== undefined
          ? explicitPresetId
          : resolvedPreset?.id ?? null;

      setBypassSnapshot(null);
      setEqBands(nextBands);
      setPersistedEq(nextBands);
      setActivePresetId(nextPresetId);
      if (resolvedPreset && explicitPresetId !== undefined) {
        hapticLevelChange();
        uiAudio.playTick();
      }
      savedEqRef.current = { presetId: nextPresetId, bands: [...nextBands] };
      if (resolvedPreset) {
        setSelectedProfileLabel(resolvedPreset.label);
      } else if (nextPresetId === null) {
        setSelectedProfileLabel("Custom");
      }

      setIsEqUpdating(true);
      setError(null);
      const t0 = performance.now();
      try {
        await setEqBandsBridge(nextBands);
        pushTrace(
          "set_eq_bands",
          `${resolvedPreset ? `${resolvedPreset.label} ` : ""}[${nextBands.join(",")}]`,
          performance.now() - t0,
          "ok",
        );
      } catch (err) {
        const message = formatError(err);
        setEqBands(prevBands);
        setPersistedEq(prevBands);
        setActivePresetId(prevPresetId);
        savedEqRef.current = { presetId: prevPresetId, bands: prevBands };
        setError(message);
        pushTrace("set_eq_bands", message, performance.now() - t0, "error");
      } finally {
        setIsEqUpdating(false);
      }
    },
    [activePresetId, customPresets, device?.model, persistedEq, pushTrace, setError],
  );

  const toggleBypassEq = useCallback(async () => {
    if (!supportsMutatingControls(getDeviceCapabilities(device?.model).supportStatus)) {
      return;
    }
    setIsEqUpdating(true);
    setError(null);
    const t0 = performance.now();
    try {
      if (bypassSnapshot !== null) {
        await setEqBandsBridge(bypassSnapshot);
        setEqBands(bypassSnapshot);
        setPersistedEq(bypassSnapshot);
        savedEqRef.current = { presetId: activePresetId, bands: [...bypassSnapshot] };
        setBypassSnapshot(null);
        pushTrace("bypass_eq", "restored", performance.now() - t0, "ok");
      } else {
        const snapshot = [...eqBands];
        await setEqBandsBridge([...DEFAULT_EQ]);
        setBypassSnapshot(snapshot);
        setEqBands([...DEFAULT_EQ]);
        pushTrace("bypass_eq", "active (flat)", performance.now() - t0, "ok");
      }
    } catch (err) {
      const message = formatError(err);
      setError(message);
      pushTrace("bypass_eq", message, performance.now() - t0, "error");
    } finally {
      setIsEqUpdating(false);
    }
  }, [activePresetId, bypassSnapshot, device?.model, eqBands, pushTrace, setError]);

  const refreshPassiveTrace = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const snap = await getPassiveTraceStatus();
      setPassiveTrace(snap);
    } catch {
      // Non-fatal diagnostic poll
    }
  }, []);

  const forceReopenCh6 = useCallback(async () => {
    if (!isTauriRuntime() || ch6ReopenInFlightRef.current) return;
    ch6ReopenInFlightRef.current = true;
    setIsReopeningCh6(true);
    const t0 = performance.now();
    try {
      const telemetry = await forceRealmeResdpReopen();
      setDevice(telemetryToDeviceInfo(telemetry));
      setTelemetryCodec(telemetry.codec);
      setCharging(telemetry.charging);
      setTelemetryStale(telemetry.telemetryStale === true);
      setLastOpov1Error(telemetry.lastOpov1Error ?? null);
      if (typeof telemetry.activeEqPresetId === "number") {
        setActiveEqPresetId(telemetry.activeEqPresetId);
      }
      if (Array.isArray(telemetry.pairedHosts) && telemetry.pairedHosts.length > 0) {
        setPairedHosts(telemetry.pairedHosts);
      }
      if (Array.isArray(telemetry.touchBindings) && telemetry.touchBindings.length > 0) {
        setTouchBindings(telemetry.touchBindings);
      }
      pushTrace(
        "force_resdp_reopen",
        `${telemetry.codec} · FW ${telemetry.firmware}`,
        performance.now() - t0,
        "ok",
      );
    } catch (err) {
      const message = formatError(err);
      setLastOpov1Error(message);
      pushTrace("force_resdp_reopen", message, performance.now() - t0, "error");
    } finally {
      ch6ReopenInFlightRef.current = false;
      setIsReopeningCh6(false);
      void refreshPassiveTrace();
    }
  }, [pushTrace, refreshPassiveTrace]);

  const togglePassiveTrace = useCallback(
    async (explicit?: boolean) => {
      const next = explicit ?? !(passiveTrace?.enabled ?? false);
      try {
        const snap = await setPassiveTraceEnabled(next);
        setPassiveTrace(snap);
        pushTrace(
          "passive_trace",
          next ? "ch.5 listening (zero writes)" : "disabled",
          0,
          "ok",
        );
      } catch (err) {
        pushTrace("passive_trace", formatError(err), 0, "error");
      }
    },
    [passiveTrace?.enabled, pushTrace],
  );

  const toggleExperimentalWrites = useCallback(
    async (explicit?: boolean) => {
      const next = explicit ?? !experimentalWrites;
      hapticGeneric();
      try {
        const applied = await setExperimentalWritesBridge(next);
        setExperimentalWrites(applied);
        void refreshPassiveTrace();
        pushTrace(
          "experimental_writes",
          applied ? "unlocked (OPOv1 ch.6 · unverified)" : "locked (read-only)",
          0,
          "ok",
        );
      } catch (err) {
        pushTrace("experimental_writes", formatError(err), 0, "error");
      }
    },
    [experimentalWrites, pushTrace, refreshPassiveTrace],
  );

  const toggleHapticsEnabled = useCallback(
    (explicit?: boolean) => {
      const next = explicit ?? !hapticsEnabled;
      setHapticsEnabledState(next);
      setHapticsEnabled(next);
      uiAudio.playToggle(next);
      if (next) {
        hapticGeneric();
      }
    },
    [hapticsEnabled],
  );

  const toggleSoundEnabled = useCallback(
    (explicit?: boolean) => {
      const next = explicit ?? !soundEnabled;
      setSoundEnabledState(next);
      uiAudio.setSfxEnabled(next);
      hapticGeneric();
      if (next) {
        uiAudio.playToggle(true);
      }
    },
    [soundEnabled],
  );

  const setSoundVolume = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(vol)));
    setSoundVolumeState(clamped);
    uiAudio.setSfxVolume(clamped / 100);
  }, []);

  useEffect(() => {
    void getHostDspStatus()
      .then((s) => setHostDsp(s))
      .catch(() => {
        setHostDsp(null);
      });
  }, []);

  const telemetryPollInFlightRef = useRef(false);
  const refreshLiveTelemetry = useCallback(async () => {
    if (!isTauriRuntime() || telemetryPollInFlightRef.current) return;
    telemetryPollInFlightRef.current = true;
    try {
      const telemetry = await getHeadsetTelemetry();
      setDevice(telemetryToDeviceInfo(telemetry));
      setTelemetryCodec(telemetry.codec);
      setCharging(telemetry.charging);
      if (telemetry.linkState !== "connected") {
        setActiveEqPresetId(null);
        setPairedHosts([]);
        setTouchBindings([]);
        setTelemetryStale(false);
        setLastOpov1Error(null);
      } else {
        setTelemetryStale(telemetry.telemetryStale === true);
        setLastOpov1Error(telemetry.lastOpov1Error ?? null);
        if (typeof telemetry.activeEqPresetId === "number") {
          setActiveEqPresetId(telemetry.activeEqPresetId);
        }
        if (Array.isArray(telemetry.pairedHosts) && telemetry.pairedHosts.length > 0) {
          setPairedHosts(telemetry.pairedHosts);
        }
        if (Array.isArray(telemetry.touchBindings) && telemetry.touchBindings.length > 0) {
          setTouchBindings(telemetry.touchBindings);
        }
      }
      if (telemetry.primaryHostName !== undefined) {
        setPrimaryHost(telemetry.primaryHostName ?? null);
      }
      if (supportsMutatingControls(getDeviceCapabilities(telemetry.deviceModel).supportStatus)) {
        setAncMode(telemetry.ancMode);
        if (typeof telemetry.dualConnections === "boolean") {
          setDualConnections(telemetry.dualConnections);
        }
        if (telemetry.secondaryDevice) {
          setSecondaryDevice(telemetry.secondaryDevice);
        }
      } else {
        setEqBands([...DEFAULT_EQ]);
        setDualConnections(false);
        setSecondaryDevice(
          telemetry.secondaryDevice ?? { connected: false, name: null, known: false },
        );
      }
      const paired = await listPairedAudioDevices();
      const activeNorm = normalizeAddr(activeAddressRef.current);
      const match = activeNorm
        ? paired.find((d) => normalizeAddr(d.address) === activeNorm)
        : undefined;
      if (match) {
        setPairedRssi(isValidRssi(match.rssi) ? match.rssi : null);
      }
      void refreshPassiveTrace();
    } catch {
      // Quiet background poll: never flash stale error banners during transient misses.
    } finally {
      telemetryPollInFlightRef.current = false;
    }
  }, [refreshPassiveTrace]);

  // Listen to backend 15s `siren:telemetry` and `siren:bt-trace` events so UI stays live
  // without manual restarts or restarts on OS Bluetooth/pmset changes.
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlistenTelemetry: (() => void) | undefined;
    let unlistenTrace: (() => void) | undefined;

    void listen<HeadsetTelemetry>("siren:telemetry", ({ payload }) => {
      const caps = getDeviceCapabilities(payload.deviceModel);
      const canMutate = supportsMutatingControls(caps.supportStatus);
      setDevice(telemetryToDeviceInfo(payload));
      setTelemetryCodec(payload.codec);
      setCharging(payload.charging);
      if (payload.linkState !== "connected") {
        setPairedRssi(null);
        setActiveEqPresetId(null);
        setPairedHosts([]);
        setTouchBindings([]);
        setTelemetryStale(false);
        setLastOpov1Error(null);
      } else {
        setTelemetryStale(payload.telemetryStale === true);
        setLastOpov1Error(payload.lastOpov1Error ?? null);
        if (typeof payload.activeEqPresetId === "number") {
          setActiveEqPresetId(payload.activeEqPresetId);
        }
        if (Array.isArray(payload.pairedHosts) && payload.pairedHosts.length > 0) {
          setPairedHosts(payload.pairedHosts);
        }
        if (Array.isArray(payload.touchBindings) && payload.touchBindings.length > 0) {
          setTouchBindings(payload.touchBindings);
        }
        if (payload.switches) {
          setOpov1Switches((prev) => ({ ...prev, ...payload.switches }));
        }
        if (payload.colorway) {
          setColorway(payload.colorway);
          setLastColorway(`0x${payload.colorway.code.toString(16).padStart(2, "0")}`);
        }
        if (typeof payload.customEqSlots === "number") {
          setCustomEqSlots(payload.customEqSlots);
        }
        if (typeof payload.volumeEnhancer === "boolean") {
          setVolumeEnhancer(payload.volumeEnhancer);
        }
        if (typeof payload.inEarLeft === "boolean") setInEarLeft(payload.inEarLeft);
        if (typeof payload.inEarRight === "boolean") setInEarRight(payload.inEarRight);
        if (typeof payload.ancLevelByte === "number") {
          setRememberedAncStrength(payload.ancLevelByte);
        }
      }
      if (payload.primaryHostName !== undefined) {
        setPrimaryHost(payload.primaryHostName ?? null);
      }
      if (canMutate) {
        setAncMode(payload.ancMode);
        if (typeof payload.dualConnections === "boolean") {
          setDualConnections(payload.dualConnections);
        }
        if (payload.secondaryDevice) {
          setSecondaryDevice(payload.secondaryDevice);
        }
      } else {
        setEqBands([...DEFAULT_EQ]);
        setDualConnections(false);
        setSecondaryDevice(
          payload.secondaryDevice ?? { connected: false, name: null, known: false },
        );
      }
    }).then((fn) => {
      unlistenTelemetry = fn;
    });

    void listen<PassiveTraceSnapshot>("siren:bt-trace", ({ payload }) => {
      setPassiveTrace(payload);
    }).then((fn) => {
      unlistenTrace = fn;
    });

    void refreshPassiveTrace();

    return () => {
      unlistenTelemetry?.();
      unlistenTrace?.();
    };
  }, [refreshPassiveTrace]);

  // Re-query live OS connection state and `pmset -g accps` battery on a 15s interval,
  // window focus, and visibility change (even if device briefly dropped offline).
  useEffect(() => {
    if (!isTauriRuntime()) return;

    const handleRefresh = () => {
      if (document.visibilityState === "hidden") return;
      void refreshLiveTelemetry();
    };

    const id = window.setInterval(handleRefresh, 15000);
    window.addEventListener("focus", handleRefresh);
    document.addEventListener("visibilitychange", handleRefresh);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", handleRefresh);
      document.removeEventListener("visibilitychange", handleRefresh);
    };
  }, [refreshLiveTelemetry]);

  const toggleDualConnections = useCallback(
    async (explicit?: boolean) => {
      const next = explicit ?? !dualConnections;
      const previous = dualConnections;
      hapticGeneric();
      setDualConnections(next);
      // Never retain cached secondary "Connected" state across Dual Connections toggles.
      setSecondaryDevice({ connected: false, name: null, known: false });
      setIsDualUpdating(true);
      setError(null);
      const t0 = performance.now();
      try {
        await setDualConnectionsBridge(next);
        if (next) {
          const fresh = await refreshMultipointBridge();
          setSecondaryDevice(fresh);
          pushTrace(
            "set_dual_connections",
            `enabled · secondary=${fresh.connected ? fresh.name ?? "connected" : fresh.known ? "none" : "unknown"}`,
            performance.now() - t0,
            "ok",
          );
        } else {
          pushTrace(
            "set_dual_connections",
            "disabled",
            performance.now() - t0,
            "ok",
          );
        }
      } catch (err) {
        const message = formatError(err);
        setDualConnections(previous);
        setError(message);
        pushTrace("set_dual_connections", message, performance.now() - t0, "error");
      } finally {
        setIsDualUpdating(false);
      }
    },
    [dualConnections, pushTrace],
  );

  const multipointPollInFlightRef = useRef(false);
  const refreshMultipoint = useCallback(async () => {
    if (!isTauriRuntime() || multipointPollInFlightRef.current) return;
    multipointPollInFlightRef.current = true;
    try {
      const fresh = await refreshMultipointBridge();
      setSecondaryDevice(fresh);
    } catch {
      // Non-fatal background poll error; keep honest unknown state on transient failure.
    } finally {
      multipointPollInFlightRef.current = false;
    }
  }, []);

  // Live multipoint polling while viewing 05 / DEVICES with Dual Connections ON.
  useEffect(() => {
    if (
      !isTauriRuntime() ||
      route !== "app" ||
      activeTab !== "devices" ||
      !device?.isConnected ||
      !dualConnections
    ) {
      return;
    }
    void refreshMultipoint();
    const id = window.setInterval(() => {
      void refreshMultipoint();
    }, 2800);
    return () => window.clearInterval(id);
  }, [activeTab, device?.isConnected, dualConnections, refreshMultipoint, route]);

  const toggleConnection = useCallback(async () => {
    setIsConnUpdating(true);
    setError(null);
    const t0 = performance.now();
    try {
      const currentlyConnected = device?.isConnected ?? false;
      if (currentlyConnected) {
        await disconnectHeadset();
        setDevice((prev) => (prev ? { ...prev, isConnected: false } : prev));
        setSecondaryDevice({ connected: false, name: null, known: false });
        setPairedHosts([]);
        setTouchBindings([]);
        setActiveEqPresetId(null);
        setTelemetryStale(false);
        setLastOpov1Error(null);
        pushTrace("disconnect_headset", "disconnected", performance.now() - t0, "ok");
      } else {
        let targetAddress = activeAddressRef.current ?? addressForProfile(selectedDeviceId);
        if (isTauriRuntime()) {
          const paired = await listPairedAudioDevices();
          const match = pickPreferredPairedDevice(paired, activeAddressRef.current);
          if (match) {
            targetAddress = match.address;
            activeAddressRef.current = match.address;
            setActiveDeviceAddress(match.address);
            setPairedRssi(isValidRssi(match.rssi) ? match.rssi : null);
            setSelectedDeviceId(inferProfileId(match.name, match.model));
          }
        }
        const telemetry = await connectHeadset(targetAddress);
        const caps = getDeviceCapabilities(telemetry.deviceModel);
        const canMutate = supportsMutatingControls(caps.supportStatus);
        setError(null);
        setDevice(telemetryToDeviceInfo(telemetry));
        setTelemetryCodec(telemetry.codec);
        setCharging(telemetry.charging);
        if (telemetry.linkState !== "connected") {
          setActiveEqPresetId(null);
          setPairedHosts([]);
          setTouchBindings([]);
          setTelemetryStale(false);
          setLastOpov1Error(null);
        } else {
          setTelemetryStale(telemetry.telemetryStale === true);
          setLastOpov1Error(telemetry.lastOpov1Error ?? null);
          if (typeof telemetry.activeEqPresetId === "number") {
            setActiveEqPresetId(telemetry.activeEqPresetId);
          }
          if (Array.isArray(telemetry.pairedHosts) && telemetry.pairedHosts.length > 0) {
            setPairedHosts(telemetry.pairedHosts);
          }
          if (Array.isArray(telemetry.touchBindings) && telemetry.touchBindings.length > 0) {
            setTouchBindings(telemetry.touchBindings);
          }
        }
        if (telemetry.primaryHostName !== undefined) {
          setPrimaryHost(telemetry.primaryHostName ?? null);
        }
        if (canMutate) {
          setAncMode(telemetry.ancMode);
          if (typeof telemetry.dualConnections === "boolean") {
            setDualConnections(telemetry.dualConnections);
          }
          if (telemetry.secondaryDevice) {
            setSecondaryDevice(telemetry.secondaryDevice);
          }
          const eqResolution = applyTelemetryEqSafely(
            telemetry.eqBands,
            [...BUILTIN_PRESETS, ...customPresets],
          );
          if (eqResolution.usedSaved && telemetry.linkState === "connected") {
            try {
              await setEqBandsBridge(eqResolution.bands);
            } catch {
              // Non-fatal; state remains synced locally
            }
          }
        } else {
          setEqBands([...DEFAULT_EQ]);
          setDualConnections(false);
          setSecondaryDevice(
            telemetry.secondaryDevice ?? { connected: false, name: null, known: false },
          );
        }
        pushTrace("connect_headset", `${telemetry.deviceName} (${telemetry.codec})`, performance.now() - t0, "ok");
      }
    } catch (err) {
      const message = formatError(err);
      setError(message, activeAddressRef.current);
      pushTrace("toggle_connection", message, performance.now() - t0, "error");
    } finally {
      setIsConnUpdating(false);
    }
  }, [applyTelemetryEqSafely, customPresets, device?.isConnected, pushTrace, selectedDeviceId, setError]);

  const switchDevice = useCallback(
    async (deviceId: DeviceProfileId) => {
      setIsSwitchingDevice(true);
      setError(null);
      const t0 = performance.now();
      let targetAddress = addressForProfile(deviceId);
      try {
        if (isTauriRuntime()) {
          const paired = await listPairedAudioDevices();
          const match = paired.find(
            (d) => inferProfileId(d.name, d.model) === deviceId,
          );
          if (match) {
            targetAddress = match.address;
            activeAddressRef.current = match.address;
            setActiveDeviceAddress(match.address);
            setPairedRssi(isValidRssi(match.rssi) ? match.rssi : null);
          }
        }
        const telemetry = await connectHeadset(targetAddress);
        const caps = getDeviceCapabilities(telemetry.deviceModel);
        const canMutate = supportsMutatingControls(caps.supportStatus);
        setError(null);
        setSelectedDeviceId(deviceId);
        setDevice(telemetryToDeviceInfo(telemetry));
        setTelemetryCodec(telemetry.codec);
        setCharging(telemetry.charging);
        if (telemetry.linkState !== "connected") {
          setActiveEqPresetId(null);
          setPairedHosts([]);
          setTouchBindings([]);
          setTelemetryStale(false);
          setLastOpov1Error(null);
        } else {
          setTelemetryStale(telemetry.telemetryStale === true);
          setLastOpov1Error(telemetry.lastOpov1Error ?? null);
          if (typeof telemetry.activeEqPresetId === "number") {
            setActiveEqPresetId(telemetry.activeEqPresetId);
          }
          if (Array.isArray(telemetry.pairedHosts) && telemetry.pairedHosts.length > 0) {
            setPairedHosts(telemetry.pairedHosts);
          }
          if (Array.isArray(telemetry.touchBindings) && telemetry.touchBindings.length > 0) {
            setTouchBindings(telemetry.touchBindings);
          }
        }
        if (telemetry.primaryHostName !== undefined) {
          setPrimaryHost(telemetry.primaryHostName ?? null);
        }
        if (canMutate) {
          setAncMode(telemetry.ancMode);
          if (typeof telemetry.dualConnections === "boolean") {
            setDualConnections(telemetry.dualConnections);
          }
          if (telemetry.secondaryDevice) {
            setSecondaryDevice(telemetry.secondaryDevice);
          }
          applyTelemetryEqSafely(
            telemetry.eqBands,
            [...BUILTIN_PRESETS, ...customPresets],
          );
        } else {
          setEqBands([...DEFAULT_EQ]);
          setDualConnections(false);
          setSecondaryDevice(
            telemetry.secondaryDevice ?? { connected: false, name: null, known: false },
          );
        }
        pushTrace("connect_headset", telemetry.deviceModel, performance.now() - t0, "ok");
      } catch (err) {
        const message = formatError(err);
        setSelectedDeviceId(deviceId);
        activeAddressRef.current = targetAddress;
        setActiveDeviceAddress(targetAddress);
        setDevice((prev) =>
          prev
            ? { ...prev, isConnected: false }
            : prev,
        );
        setError(message, targetAddress);
        pushTrace("connect_headset", message, performance.now() - t0, "error");
      } finally {
        setIsSwitchingDevice(false);
      }
    },
    [applyTelemetryEqSafely, customPresets, pushTrace, setError],
  );

  const exportProfile = useCallback(() => {
    const profile = {
      app: "Siren",
      version: APP_VERSION,
      device: device?.name ?? selectedDeviceId,
      ancMode,
      eqBands,
      customPresets,
      exportedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(profile, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `siren-profile-${selectedDeviceId}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    pushTrace("export_profile", anchor.download, 1, "ok");
  }, [ancMode, customPresets, device?.name, eqBands, pushTrace, selectedDeviceId]);

  const cycleStage = useCallback(() => {
    setActiveStageId((prev) => {
      const idx = SIREN_STAGES.findIndex((s) => s.id === prev);
      const next = SIREN_STAGES[(idx + 1) % SIREN_STAGES.length];
      pushTrace("stage", `${next.index} ${next.label}`, 0, "ok");
      return next.id;
    });
  }, [pushTrace]);

  const signIn = useCallback((session: AuthSession) => {
    setAuthSession(session);
    setRoute("onboarding");
  }, []);

  const continueAsGuest = useCallback(() => {
    setAuthSession({
      email: "guest@local.siren",
      name: "Guest",
      provider: "guest",
      signedInAt: new Date().toISOString(),
    });
    setRoute("onboarding");
  }, []);

  const completeOnboarding = useCallback((profileLabel: string) => {
    setSelectedProfileLabel(profileLabel);
    setOnboardingComplete(true);
    setActiveTab("overview");
    setRoute("app");
  }, []);

  const replayOnboarding = useCallback(() => {
    setRoute("onboarding");
  }, []);

  const signOut = useCallback(() => {
    setAuthSession(null);
    setOnboardingComplete(false);
    setCommandPaletteOpen(false);
    setActiveModal(null);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage removal errors
    }
    pushTrace("sign_out", "session cleared -> auth", 0, "ok");
    setRoute("auth");
  }, [pushTrace]);

  const quitSiren = useCallback(async () => {
    try {
      await ipcQuitApp();
    } catch {
      window.close();
    }
  }, []);

  const allPresets = useMemo(
    () => [...BUILTIN_PRESETS, ...customPresets],
    [customPresets],
  );

  const saveCustomPreset = useCallback(
    (label: string, description: string, bands: number[]): EqPreset => {
      const nowIso = new Date().toISOString();
      const created: EqPreset = {
        id: `custom-${Date.now()}`,
        label: label.trim() || "Untitled Curve",
        description: description.trim() || "Custom 8-band EQ profile.",
        bands: [...bands],
        isCustom: true,
        updatedAt: nowIso,
        deletedAt: null,
      };
      setAllCustomPresetRecords((prev) => [created, ...prev]);
      pushTrace("save_preset", created.label, 0, "ok");
      return created;
    },
    [pushTrace],
  );

  const deleteCustomPreset = useCallback((id: string) => {
    const nowIso = new Date().toISOString();
    setAllCustomPresetRecords((prev) =>
      prev.map((preset) =>
        preset.id === id
          ? { ...preset, updatedAt: nowIso, deletedAt: nowIso }
          : preset,
      ),
    );
  }, []);

  const updateAmbientPrefs = useCallback((patch: Partial<AmbientPreferences>) => {
    setAmbientPrefs((prev) => ({ ...prev, ...patch }));
  }, []);

  const updatePreferences = useCallback((patch: Partial<AppPreferences>) => {
    setPreferences((prev) => ({ ...prev, ...patch }));
  }, []);

  const value: AppContextValue = {
    route,
    activeTab,
    navigate: setRoute,
    setActiveTab,
    authSession,
    onboardingComplete,
    selectedDeviceId,
    selectedProfileLabel,
    activePresetId,
    signIn,
    continueAsGuest,
    completeOnboarding,
    replayOnboarding,
    signOut,
    quitSiren,
    device,
    telemetryCodec,
    pairedRssi,
    primaryHost,
    ancMode,
    eqBands,
    isEqBypassed: bypassSnapshot !== null,
    charging,
    dualConnections,
    secondaryDevice,
    pairedHosts,
    touchBindings,
    activeEqPresetId,
    telemetryStale,
    lastOpov1Error,
    forceReopenCh6,
    isReopeningCh6,
    selectedDspPresetId,
    setSelectedDspPresetId,
    passiveTrace,
    refreshPassiveTrace,
    togglePassiveTrace,
    experimentalWrites,
    toggleExperimentalWrites,
    hapticsEnabled,
    toggleHapticsEnabled,
    soundEnabled,
    toggleSoundEnabled,
    soundVolume,
    setSoundVolume,
    breadcrumbsEnabled,
    toggleBreadcrumbsEnabled,
    locationOptIn,
    toggleLocationOptIn,
    activeDeviceAddress,
    focusFindMyCounter,
    openFindMyDevice,
    opov1Switches,
    setOpov1SwitchLocal,
    colorway,
    lastColorway,
    accentTintEnabled,
    toggleAccentTint,
    rememberedAncStrength,
    setRememberedAncStrength,
    ancCycleMask,
    setAncCycleMask,
    gestureBackup,
    setGestureBackup,
    customEqSlots,
    volumeEnhancer,
    inEarLeft,
    inEarRight,
    usageStats,
    hostDsp,
    isDualUpdating,
    isLoading,
    isAncUpdating,
    isEqUpdating,
    isConnUpdating,
    isSwitchingDevice,
    error: visibleError,
    runLog,
    clearError: () => setError(null),
    clearRunLog: () => setRunLog([]),
    syncAll,
    changeAncMode,
    cycleAncMode,
    setEqDraft: setEqBands,
    commitEq,
    toggleBypassEq,
    toggleDualConnections,
    refreshMultipoint,
    toggleConnection,
    switchDevice,
    exportProfile,
    showParticleStage,
    toggleParticleStage: () => setShowParticleStage((v) => !v),
    webglPaused,
    toggleWebglPaused: () => setWebglPaused((v) => !v),
    activeStageId,
    setActiveStageId,
    cycleStage,
    commandPaletteOpen,
    setCommandPaletteOpen,
    activeModal,
    setActiveModal,
    pressedKey,
    flashKey,
    allPresets,
    customPresets,
    allCustomPresetRecords,
    replaceCustomPresetRecords,
    autoSyncPresets,
    toggleAutoSyncPresets,
    cloudSyncState,
    lastCloudSyncAt,
    setCloudSyncStatus,
    syncNowCounter,
    requestCloudSync,
    saveCustomPreset,
    deleteCustomPreset,
    ambientPrefs,
    updateAmbientPrefs,
    preferences,
    updatePreferences,
    setSelectedProfileLabel,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error("useApp must be used inside AppProvider");
  }
  return ctx;
}

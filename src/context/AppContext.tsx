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
import {
  getDeviceInfo,
  quitApp as ipcQuitApp,
  selectDevice as ipcSelectDevice,
  toggleConnection as ipcToggleConnection,
} from "../lib/audioApi";
import {
  addressForProfile,
  connectHeadset,
  disconnectHeadset,
  getHeadsetTelemetry,
  isTauriRuntime,
  loadOfflineProfiles,
  saveOfflineProfiles,
  setAncModeBridge,
  setEqBandsBridge,
  type EqBands8,
} from "../lib/audioBridge";
import { BUILTIN_PRESETS } from "../lib/presets";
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

interface PersistedState {
  authSession: AuthSession | null;
  onboardingComplete: boolean;
  selectedDeviceId: DeviceProfileId;
  selectedProfileLabel: string;
  customPresets: EqPreset[];
  ambientPrefs: AmbientPreferences;
  preferences: AppPreferences;
}

const DEFAULT_PERSISTED: PersistedState = {
  authSession: null,
  onboardingComplete: false,
  selectedDeviceId: "space-q45",
  selectedProfileLabel: "Studio Reference",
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
  signIn: (session: AuthSession) => void;
  continueAsGuest: () => void;
  completeOnboarding: (profileLabel: string) => void;
  replayOnboarding: () => void;
  signOut: () => void;
  quitSiren: () => Promise<void>;

  device: DeviceInfo | null;
  ancMode: AncMode;
  eqBands: number[];
  isEqBypassed: boolean;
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
  commitEq: (bands: number[]) => Promise<void>;
  toggleBypassEq: () => Promise<void>;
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
  saveCustomPreset: (label: string, description: string, bands: number[]) => EqPreset;
  deleteCustomPreset: (id: string) => void;
  ambientPrefs: AmbientPreferences;
  updateAmbientPrefs: (patch: Partial<AmbientPreferences>) => void;
  preferences: AppPreferences;
  updatePreferences: (patch: Partial<AppPreferences>) => void;
  setSelectedProfileLabel: (label: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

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
  const [customPresets, setCustomPresets] = useState<EqPreset[]>(
    initial.customPresets,
  );
  const [ambientPrefs, setAmbientPrefs] = useState<AmbientPreferences>(
    initial.ambientPrefs,
  );
  const [preferences, setPreferences] = useState<AppPreferences>(
    initial.preferences,
  );

  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const [ancMode, setAncMode] = useState<AncMode>("normal");
  const [eqBands, setEqBands] = useState<number[]>([...DEFAULT_EQ]);
  const [persistedEq, setPersistedEq] = useState<number[]>([...DEFAULT_EQ]);
  const [bypassSnapshot, setBypassSnapshot] = useState<number[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isAncUpdating, setIsAncUpdating] = useState(false);
  const [isEqUpdating, setIsEqUpdating] = useState(false);
  const [isConnUpdating, setIsConnUpdating] = useState(false);
  const [isSwitchingDevice, setIsSwitchingDevice] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [runLog, setRunLog] = useState<TraceEntry[]>([]);

  const [showParticleStage, setShowParticleStage] = useState(true);
  const [webglPaused, setWebglPaused] = useState(false);
  const [activeStageId, setActiveStageId] = useState<SirenStageId>("connect");
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [activeModal, setActiveModal] = useState<DocsModalKind>(null);
  const [pressedKey, setPressedKey] = useState<string | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const offlineLoadedRef = useRef(false);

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
    customPresets,
    ambientPrefs,
    preferences,
  ]);

  const syncAll = useCallback(async () => {
    setError(null);
    const t0 = performance.now();
    try {
      const telemetry = await getHeadsetTelemetry();
      const info: DeviceInfo = isTauriRuntime()
        ? await getDeviceInfo()
        : {
            name: telemetry.deviceName,
            model: telemetry.deviceModel,
            batteryLeft: telemetry.battery,
            batteryRight: telemetry.battery,
            batteryCase: telemetry.deviceModel === "A3947" ? 74 : null,
            isConnected: telemetry.linkState === "connected",
            firmware: telemetry.firmware,
          };
      setDevice(info);
      setAncMode(telemetry.ancMode);
      setEqBands([...telemetry.eqBands]);
      setPersistedEq([...telemetry.eqBands]);
      pushTrace("sync_state", `${telemetry.deviceModel} · ${telemetry.ancMode}`, performance.now() - t0, "ok");
    } catch (err) {
      const message = formatError(err);
      setError(message);
      pushTrace("sync_state", message, performance.now() - t0, "error");
    } finally {
      setIsLoading(false);
    }
  }, [pushTrace]);

  useEffect(() => {
    let active = true;
    const bootstrap = async () => {
      try {
        const offlineStore = await loadOfflineProfiles();
        if (active && offlineStore.presets.length > 0) {
          setCustomPresets(
            offlineStore.presets.map((p) => ({
              id: p.id,
              label: p.label,
              description: p.description,
              bands: [...p.bands],
              isCustom: true,
            })),
          );
        }
        if (initial.selectedDeviceId !== "space-q45") {
          await connectHeadset(addressForProfile(initial.selectedDeviceId));
          if (isTauriRuntime()) await ipcSelectDevice(initial.selectedDeviceId);
        }
        if (active) await syncAll();
      } catch {
        if (active) await syncAll();
      } finally {
        offlineLoadedRef.current = true;
      }
    };
    void bootstrap();
    return () => {
      active = false;
    };
  }, [initial.selectedDeviceId, syncAll]);

  // Persist offline EQ profiles into app_data_dir()/profiles.json (or localStorage fallback).
  useEffect(() => {
    if (!offlineLoadedRef.current) return;
    const payload = {
      activeProfile: selectedProfileLabel,
      selectedDeviceAddress: addressForProfile(selectedDeviceId),
      presets: customPresets.map((p) => ({
        id: p.id,
        label: p.label,
        description: p.description,
        bands: [
          Math.round(p.bands[0] ?? 0),
          Math.round(p.bands[1] ?? 0),
          Math.round(p.bands[2] ?? 0),
          Math.round(p.bands[3] ?? 0),
          Math.round(p.bands[4] ?? 0),
          Math.round(p.bands[5] ?? 0),
          Math.round(p.bands[6] ?? 0),
          Math.round(p.bands[7] ?? 0),
        ] as EqBands8,
        isCustom: true,
      })),
    };
    void saveOfflineProfiles(payload);
  }, [customPresets, selectedDeviceId, selectedProfileLabel]);

  const changeAncMode = useCallback(
    async (nextMode: AncMode) => {
      const previous = ancMode;
      setAncMode(nextMode);
      setIsAncUpdating(true);
      setError(null);
      const t0 = performance.now();
      try {
        await setAncModeBridge(nextMode);
        pushTrace("set_anc_mode", nextMode, performance.now() - t0, "ok");
      } catch (err) {
        const message = formatError(err);
        setAncMode(previous);
        setError(message);
        pushTrace("set_anc_mode", message, performance.now() - t0, "error");
      } finally {
        setIsAncUpdating(false);
      }
    },
    [ancMode, pushTrace],
  );

  const cycleAncMode = useCallback(async () => {
    const idx = ANC_CYCLE.indexOf(ancMode);
    const next = ANC_CYCLE[(idx + 1) % ANC_CYCLE.length];
    await changeAncMode(next);
  }, [ancMode, changeAncMode]);

  const commitEq = useCallback(
    async (nextBands: number[]) => {
      setBypassSnapshot(null);
      setEqBands(nextBands);
      setIsEqUpdating(true);
      setError(null);
      const t0 = performance.now();
      try {
        await setEqBandsBridge(nextBands);
        setPersistedEq(nextBands);
        pushTrace("set_eq_bands", `[${nextBands.join(",")}]`, performance.now() - t0, "ok");
      } catch (err) {
        const message = formatError(err);
        setEqBands(persistedEq);
        setError(message);
        pushTrace("set_eq", message, performance.now() - t0, "error");
      } finally {
        setIsEqUpdating(false);
      }
    },
    [persistedEq, pushTrace],
  );

  const toggleBypassEq = useCallback(async () => {
    setIsEqUpdating(true);
    setError(null);
    const t0 = performance.now();
    try {
      if (bypassSnapshot !== null) {
        await setEqBandsBridge(bypassSnapshot);
        setEqBands(bypassSnapshot);
        setPersistedEq(bypassSnapshot);
        setBypassSnapshot(null);
        pushTrace("bypass_eq", "restored", performance.now() - t0, "ok");
      } else {
        const snapshot = [...eqBands];
        await setEqBandsBridge([...DEFAULT_EQ]);
        setBypassSnapshot(snapshot);
        setEqBands([...DEFAULT_EQ]);
        setPersistedEq([...DEFAULT_EQ]);
        pushTrace("bypass_eq", "active (flat)", performance.now() - t0, "ok");
      }
    } catch (err) {
      const message = formatError(err);
      setError(message);
      pushTrace("bypass_eq", message, performance.now() - t0, "error");
    } finally {
      setIsEqUpdating(false);
    }
  }, [bypassSnapshot, eqBands, pushTrace]);

  const toggleConnection = useCallback(async () => {
    setIsConnUpdating(true);
    setError(null);
    const t0 = performance.now();
    try {
      const nextConnected = isTauriRuntime()
        ? await ipcToggleConnection()
        : !(device?.isConnected ?? false);
      if (nextConnected) {
        await connectHeadset(addressForProfile(selectedDeviceId));
      } else {
        await disconnectHeadset();
      }
      setDevice((prev) =>
        prev ? { ...prev, isConnected: nextConnected } : prev,
      );
      pushTrace(
        nextConnected ? "connect_headset" : "disconnect_headset",
        nextConnected ? "connected" : "disconnected",
        performance.now() - t0,
        "ok",
      );
      if (nextConnected) await syncAll();
    } catch (err) {
      const message = formatError(err);
      setError(message);
      pushTrace("toggle_connection", message, performance.now() - t0, "error");
    } finally {
      setIsConnUpdating(false);
    }
  }, [device?.isConnected, pushTrace, selectedDeviceId, syncAll]);

  const switchDevice = useCallback(
    async (deviceId: DeviceProfileId) => {
      setIsSwitchingDevice(true);
      setError(null);
      const t0 = performance.now();
      try {
        const telemetry = await connectHeadset(addressForProfile(deviceId));
        const nextInfo: DeviceInfo = isTauriRuntime()
          ? await ipcSelectDevice(deviceId)
          : {
              name: telemetry.deviceName,
              model: telemetry.deviceModel,
              batteryLeft: telemetry.battery,
              batteryRight: telemetry.battery,
              batteryCase: deviceId === "liberty-4-nc" ? 74 : null,
              isConnected: true,
              firmware: telemetry.firmware,
            };
        setSelectedDeviceId(deviceId);
        setDevice(nextInfo);
        pushTrace("connect_headset", nextInfo.model, performance.now() - t0, "ok");
      } catch (err) {
        const message = formatError(err);
        setError(message);
        pushTrace("connect_headset", message, performance.now() - t0, "error");
      } finally {
        setIsSwitchingDevice(false);
      }
    },
    [pushTrace],
  );

  const exportProfile = useCallback(() => {
    const profile = {
      app: "Siren",
      version: "0.1.0",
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
      const created: EqPreset = {
        id: `custom-${Date.now()}`,
        label: label.trim() || "Untitled Curve",
        description: description.trim() || "Custom 8-band EQ profile.",
        bands: [...bands],
        isCustom: true,
      };
      setCustomPresets((prev) => [created, ...prev]);
      pushTrace("save_preset", created.label, 0, "ok");
      return created;
    },
    [pushTrace],
  );

  const deleteCustomPreset = useCallback((id: string) => {
    setCustomPresets((prev) => prev.filter((preset) => preset.id !== id));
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
    signIn,
    continueAsGuest,
    completeOnboarding,
    replayOnboarding,
    signOut,
    quitSiren,
    device,
    ancMode,
    eqBands,
    isEqBypassed: bypassSnapshot !== null,
    isLoading,
    isAncUpdating,
    isEqUpdating,
    isConnUpdating,
    isSwitchingDevice,
    error,
    runLog,
    clearError: () => setError(null),
    clearRunLog: () => setRunLog([]),
    syncAll,
    changeAncMode,
    cycleAncMode,
    setEqDraft: setEqBands,
    commitEq,
    toggleBypassEq,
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

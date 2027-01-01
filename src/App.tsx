import { useEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { CommandPalette } from "./components/CommandPalette";
import { ShortcutsModal } from "./components/ShortcutsModal";
import { AppProvider, useApp } from "./context/AppContext";
import {
  AuthProvider,
  getAuthDisplayName,
  getAuthProviderLabel,
  useAuth,
} from "./context/AuthContext";
import {
  canControlAnc,
  getDeviceCapabilities,
  supportsMutatingControls,
} from "./lib/deviceCapabilities";
import { hapticGeneric } from "./lib/haptics";
import { uiAudio } from "./lib/uiAudio";
import { AuthPage } from "./pages/AuthPage";
import { CoverPage } from "./pages/CoverPage";
import { HubPage } from "./pages/HubPage";
import { OnboardingPage } from "./pages/OnboardingPage";
import { DEFAULT_EQ, type DeviceProfileId } from "./types/audio";

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

function AppShell() {
  const {
    route,
    activeTab,
    device,
    navigate,
    setActiveTab,
    toggleConnection,
    switchDevice,
    cycleAncMode,
    toggleBypassEq,
    commitEq,
    syncAll,
    exportProfile,
    saveCustomPreset,
    eqBands,
    cycleStage,
    toggleParticleStage,
    toggleWebglPaused,
    commandPaletteOpen,
    setCommandPaletteOpen,
    activeModal,
    setActiveModal,
    replayOnboarding,
    signIn,
    quitSiren,
    flashKey,
  } = useApp();

  const { user, isAuthenticated } = useAuth();
  const lastSyncedUserIdRef = useRef<string | null>(null);

  // Sync Supabase sessions (including `siren://auth/callback` Google OAuth PKCE returns)
  // straight into AppContext and enter onboarding/hub automatically.
  useEffect(() => {
    if (!isAuthenticated || !user) {
      lastSyncedUserIdRef.current = null;
      return;
    }
    if (lastSyncedUserIdRef.current === user.id) return;
    lastSyncedUserIdRef.current = user.id;

    if (route === "auth" || route === "cover") {
      signIn({
        email: user.email ?? "",
        name: getAuthDisplayName(user, false),
        provider: getAuthProviderLabel(user, false),
        signedInAt: new Date().toISOString(),
      });
    }
  }, [isAuthenticated, route, signIn, user]);

  // Global delegated tactile feedback across every button, tab, switch, and select.
  // Fires synchronously inside pointerdown so macOS Taptic Engine (Now) and Web Audio
  // react inside the user gesture window across all screens.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const target = event.target as HTMLElement | null;
      if (!target) return;
      const interactive = target.closest(
        'button, [role="button"], [role="switch"], a[href], select',
      ) as HTMLElement | null;
      if (!interactive) return;
      if (
        interactive.hasAttribute("disabled") ||
        interactive.getAttribute("aria-disabled") === "true" ||
        interactive.dataset.noGlobalFx === "true"
      ) {
        return;
      }
      // Custom-feedback controls (ANC cards, EQ presets, Test Vibration, switches)
      // trigger their own distinct audio/haptic cue; still unlock AudioContext here.
      uiAudio.unlock();
      if (interactive.dataset.fx === "custom") return;
      hapticGeneric();
      uiAudio.playClick();
    };
    window.addEventListener("pointerdown", onPointerDown, { capture: true });
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, { capture: true });
    };
  }, []);

  // Native macOS menu bar events emitted from src-tauri/src/lib.rs
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    const toggleMini = async () => {
      try {
        const win = getCurrentWindow();
        const size = await win.outerSize();
        const isMini = size.width < 600;
        await win.setSize(
          isMini ? new LogicalSize(1040, 680) : new LogicalSize(520, 380),
        );
        await win.center();
      } catch {
        // Ignore outside Tauri runtime
      }
    };

    const toggleFullscreen = async () => {
      try {
        const win = getCurrentWindow();
        const next = !(await win.isFullscreen());
        await win.setFullscreen(next);
      } catch {
        // Ignore outside Tauri runtime
      }
    };

    void listen<string>("siren:menu", ({ payload }) => {
      if (payload === "siren:prefs") {
        navigate("app");
        setActiveTab("settings");
      } else if (payload === "siren:onboarding") {
        replayOnboarding();
      } else if (payload === "audio:connect") {
        void toggleConnection();
      } else if (payload.startsWith("audio:device:")) {
        const id = payload.replace("audio:device:", "") as DeviceProfileId;
        void switchDevice(id);
      } else if (payload === "audio:cycle-anc") {
        void cycleAncMode();
      } else if (payload === "audio:bypass-eq") {
        void toggleBypassEq();
      } else if (payload === "audio:codec-info") {
        setActiveModal("codec");
      } else if (payload === "profiles:save") {
        saveCustomPreset(`Snapshot ${new Date().toTimeString().slice(0, 5)}`, "Saved from menu bar.", eqBands);
        navigate("app");
        setActiveTab("presets");
      } else if (payload === "profiles:export") {
        exportProfile();
      } else if (payload === "profiles:reset-flat") {
        void commitEq([...DEFAULT_EQ]);
      } else if (payload === "profiles:sync") {
        void syncAll();
      } else if (payload === "agent:cycle-state") {
        cycleStage();
      } else if (payload === "agent:toggle-stage") {
        toggleParticleStage();
      } else if (payload === "agent:pause-webgl") {
        toggleWebglPaused();
      } else if (payload === "window:mini") {
        void toggleMini();
      } else if (payload === "window:focus-stage") {
        void toggleFullscreen();
      } else if (payload === "window:dashboard") {
        navigate("app");
        setActiveTab("overview");
      } else if (payload === "window:command") {
        setCommandPaletteOpen(true);
      } else if (payload === "docs:acoustic") {
        setActiveModal("acoustic");
      } else if (payload === "docs:shortcuts") {
        setActiveModal("shortcuts");
      } else if (payload === "docs:diagnostics") {
        setActiveModal("diagnostics");
      }
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      unlisten?.();
    };
  }, [
    commitEq,
    cycleAncMode,
    cycleStage,
    eqBands,
    exportProfile,
    navigate,
    replayOnboarding,
    saveCustomPreset,
    setActiveModal,
    setActiveTab,
    setCommandPaletteOpen,
    switchDevice,
    syncAll,
    toggleBypassEq,
    toggleConnection,
    toggleParticleStage,
    toggleWebglPaused,
  ]);

  // Global keyboard shortcuts (strictly guarding against text inputs)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const meta = event.metaKey || event.ctrlKey;
      const lower = event.key.toLowerCase();

      if (event.key === "Escape") {
        if (commandPaletteOpen) {
          event.preventDefault();
          flashKey("esc");
          setCommandPaletteOpen(false);
          return;
        }
        if (activeModal) {
          event.preventDefault();
          flashKey("esc");
          setActiveModal(null);
          return;
        }
        if (route === "app" && !isEditableTarget(event.target)) {
          event.preventDefault();
          flashKey("esc");
          if (activeTab === "overview") navigate("onboarding");
          else setActiveTab("overview");
          return;
        }
      }

      if (meta && lower === "q") {
        event.preventDefault();
        flashKey("⌘Q");
        void quitSiren();
        return;
      }

      if (meta && lower === "k") {
        event.preventDefault();
        flashKey("⌘K");
        setCommandPaletteOpen(!commandPaletteOpen);
        return;
      }

      if (meta && event.key === "/") {
        event.preventDefault();
        setActiveModal(activeModal === "shortcuts" ? null : "shortcuts");
        return;
      }

      if (meta && event.shiftKey && lower === "a") {
        if (!canControlAnc(getDeviceCapabilities(device?.model))) {
          return;
        }
        event.preventDefault();
        flashKey("⌘⇧A");
        void cycleAncMode();
        return;
      }

      if (meta && lower === "b") {
        if (!supportsMutatingControls(getDeviceCapabilities(device?.model).supportStatus)) {
          return;
        }
        event.preventDefault();
        flashKey("⌘B");
        void toggleBypassEq();
        return;
      }

      if (meta && lower === "p") {
        event.preventDefault();
        toggleParticleStage();
        return;
      }

      if (meta && lower === "d") {
        event.preventDefault();
        navigate("app");
        setActiveTab("overview");
        return;
      }

      if (meta && event.key === ",") {
        event.preventDefault();
        navigate("app");
        setActiveTab("settings");
        return;
      }

      if (meta && event.key === "0") {
        if (!supportsMutatingControls(getDeviceCapabilities(device?.model).supportStatus)) {
          return;
        }
        event.preventDefault();
        flashKey("⌘0");
        void commitEq([...DEFAULT_EQ]);
        return;
      }

      if (meta && ["1", "2", "3", "4", "5"].includes(event.key)) {
        event.preventDefault();
        flashKey(`⌘${event.key}`);
        navigate("app");
        if (event.key === "1") {
          setActiveModal(null);
          setActiveTab("overview");
        } else if (event.key === "2") {
          setActiveModal(null);
          setActiveTab("equalizer");
        } else if (event.key === "3") {
          setActiveModal(null);
          setActiveTab("ambient");
        } else if (event.key === "4") {
          setActiveModal(null);
          setActiveTab("presets");
        } else if (event.key === "5") {
          setActiveModal(null);
          setActiveTab("diagnostics");
        }
        return;
      }

      if (isEditableTarget(event.target) || commandPaletteOpen || activeModal) {
        return;
      }

      if (route === "app" && ["1", "2", "3", "4", "5"].includes(event.key)) {
        const tabs = ["overview", "equalizer", "ambient", "presets", "diagnostics"] as const;
        setActiveTab(tabs[Number(event.key) - 1]);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeModal,
    activeTab,
    commandPaletteOpen,
    commitEq,
    cycleAncMode,
    device?.model,
    flashKey,
    navigate,
    quitSiren,
    route,
    setActiveModal,
    setActiveTab,
    setCommandPaletteOpen,
    toggleBypassEq,
    toggleParticleStage,
  ]);

  return (
    <div className="h-full w-full max-w-full bg-black overflow-hidden">
      <AnimatePresence mode="wait">
        <motion.div
          key={route}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.13, ease: [0.22, 1, 0.36, 1] }}
          className="h-full w-full max-w-full min-w-0 overflow-hidden"
        >
          {route === "cover" && <CoverPage />}
          {route === "auth" && <AuthPage />}
          {route === "onboarding" && <OnboardingPage />}
          {route === "app" && <HubPage />}
        </motion.div>
      </AnimatePresence>

      <CommandPalette />
      <ShortcutsModal />
    </div>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AuthProvider>
        <AppProvider>
          <AppShell />
        </AppProvider>
      </AuthProvider>
    </MotionConfig>
  );
}

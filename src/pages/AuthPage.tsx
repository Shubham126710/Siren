import { useEffect, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { HardwareRender } from "../components/HardwareRender";
import { MacActionButton } from "../components/MacActionButton";
import { SirenLogo } from "../components/SirenLogo";
import { useApp } from "../context/AppContext";
import {
  getAuthDisplayName,
  getAuthProviderLabel,
  useAuth,
} from "../context/AuthContext";
import {
  formatSupportBadge,
  getDeviceCapabilities,
  supportsMutatingControls,
} from "../lib/deviceCapabilities";
import { MOCK_DEVICES } from "../lib/presets";

type AuthMode = "signin" | "signup" | "forgot";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Refined sharp 2-column hairline authentication frame on pure #000000.
 * Zero rounded corners, zero gradients, zero glow, zero drop shadows.
 * Powered by Supabase Auth (Email/Password + Google OAuth via system browser).
 */
export function AuthPage() {
  const {
    navigate,
    signIn,
    continueAsGuest,
    device,
    ancMode,
    selectedDeviceId,
    commandPaletteOpen,
    activeModal,
    pressedKey,
    flashKey,
  } = useApp();

  const {
    isConfigured,
    isLoading,
    authError,
    authNotice,
    signInWithEmail,
    signUpWithEmail,
    signInWithGoogle,
    resetPassword,
    enterGuestMode,
    clearAuthError,
    clearAuthNotice,
    user,
  } = useAuth();

  const fallbackMeta = MOCK_DEVICES.find((m) => m.id === selectedDeviceId);
  const authCaps = getDeviceCapabilities(device?.model ?? fallbackMeta?.model);
  const authCanMutate = supportsMutatingControls(authCaps.supportStatus);
  const hasDeviceData = Boolean(device?.name);
  const isConnected = device?.isConnected ?? false;

  const previewName = hasDeviceData
    ? device!.name
    : fallbackMeta?.name ?? "No paired headset";
  const previewFormFactor: "Over-Ear" | "Earbuds" =
    selectedDeviceId === "liberty-4-nc" || selectedDeviceId === "realme-t310"
      ? "Earbuds"
      : "Over-Ear";
  const batteryText =
    isConnected && device && device.batteryReported !== false
      ? `${Math.round((device.batteryLeft + device.batteryRight) / 2)}%`
      : "—";
  const modeText = isConnected
    ? ancMode === "noiseCanceling"
      ? "ANC"
      : ancMode === "transparency"
        ? "TRANS"
        : "NORMAL"
    : authCanMutate
      ? "STANDBY"
      : formatSupportBadge(authCaps.supportStatus);
  const linkText = isConnected ? "CONNECTED" : hasDeviceData ? "OFFLINE" : "IDLE";

  const [mode, setMode] = useState<AuthMode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pendingAction, setPendingAction] = useState<
    "email" | "google" | "reset" | null
  >(null);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (commandPaletteOpen || activeModal) return;
      if (event.key === "Escape") {
        event.preventDefault();
        flashKey("esc");
        if (mode === "forgot") {
          setMode("signin");
          setLocalError(null);
          clearAuthError();
          clearAuthNotice();
        } else {
          navigate("cover");
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeModal,
    clearAuthError,
    clearAuthNotice,
    commandPaletteOpen,
    flashKey,
    mode,
    navigate,
  ]);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setLocalError(null);
    clearAuthError();
    clearAuthNotice();
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setLocalError(null);
    clearAuthError();
    clearAuthNotice();

    const trimmedEmail = email.trim();
    if (!EMAIL_RE.test(trimmedEmail)) {
      setLocalError("Enter a valid email address.");
      return;
    }

    if (mode === "forgot") {
      setPendingAction("reset");
      try {
        await resetPassword(trimmedEmail);
      } finally {
        setPendingAction(null);
      }
      return;
    }

    if (password.length < 6) {
      setLocalError("Password must be at least 6 characters.");
      return;
    }

    setPendingAction("email");
    try {
      const res =
        mode === "signin"
          ? await signInWithEmail(trimmedEmail, password)
          : await signUpWithEmail(trimmedEmail, password, name);

      if (res.ok && !res.requiresConfirmation) {
        signIn({
          email: trimmedEmail,
          name:
            user !== null
              ? getAuthDisplayName(user, false)
              : name.trim() ||
                trimmedEmail
                  .split("@")[0]
                  .replace(/[._-]+/g, " ")
                  .replace(/\b\w/g, (ch) => ch.toUpperCase()),
          provider: getAuthProviderLabel(user, false) === "google" ? "google" : "email",
          signedInAt: new Date().toISOString(),
        });
      }
    } finally {
      setPendingAction(null);
    }
  };

  const handleGoogleSignIn = async () => {
    setLocalError(null);
    clearAuthError();
    clearAuthNotice();
    setPendingAction("google");
    try {
      await signInWithGoogle();
    } finally {
      setPendingAction(null);
    }
  };

  const handleGuest = () => {
    enterGuestMode();
    continueAsGuest();
  };

  const isBusy = pendingAction !== null || isLoading;
  const visibleError = localError ?? authError;

  const headerBreadcrumb =
    mode === "signin"
      ? "Sign In"
      : mode === "signup"
        ? "Create Account"
        : "Reset Password";

  return (
    <div className="h-full w-full max-w-full flex flex-col bg-black text-[#f4f4f5] overflow-hidden">
      <header
        data-tauri-drag-region
        className="h-12 shrink-0 px-5 pl-[88px] flex items-center justify-between border-b border-[#1c1c1f]"
      >
        <div className="flex items-center gap-3">
          <div className="inline-flex items-center gap-2">
            <SirenLogo size={20} priority />
            <span className="text-[13px] font-medium tracking-[-0.01em] text-[#f4f4f5]">
              Siren
            </span>
          </div>
          <span className="h-3 w-px bg-[#1c1c1f]" aria-hidden="true" />
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a]">
            {headerBreadcrumb}
          </span>
        </div>

        <MacActionButton
          label="Back"
          keycap="esc"
          keyActive={pressedKey === "esc"}
          className="h-7 px-2.5 text-[11px]"
          onClick={() => (mode === "forgot" ? switchMode("signin") : navigate("cover"))}
        />
      </header>

      <main className="flex-1 min-h-0 flex items-center justify-center p-6 sm:p-8">
        <div className="w-full max-w-[940px] md:min-h-[540px] grid grid-cols-1 md:grid-cols-12 border border-[#1c1c1f] bg-black">
          {/* Left editorial hardware column — synced to live/cached device state */}
          <div className="hidden md:flex md:col-span-6 flex-col justify-between border-r border-[#1c1c1f] min-w-0">
            <div className="p-9 pb-2">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#71717a]">
                01 · Authentication
              </p>
              <h1 className="mt-3.5 text-[32px] font-medium tracking-[-0.032em] leading-[1.1] text-[#f4f4f5]">
                Your acoustic profile, synced everywhere.
              </h1>
              <p className="mt-3 font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#71717a] truncate">
                {previewName}
                {device?.model ? ` · ${device.model}` : ""}
              </p>
            </div>

            <div className="flex-1 min-h-[240px] px-6 py-4 flex items-center justify-center bg-black overflow-hidden">
              <HardwareRender
                deviceId={selectedDeviceId}
                name={previewName}
                formFactor={previewFormFactor}
                className="w-full h-full max-h-[265px]"
              />
            </div>

            {/* Minimal 3-column hairline spec strip reflecting live/cached state */}
            <div className="grid grid-cols-3 divide-x divide-[#1c1c1f] border-t border-[#1c1c1f] font-mono shrink-0">
              <SpecCell label="MODE" value={modeText} />
              <SpecCell label="BATTERY" value={batteryText} />
              <SpecCell label="LINK" value={linkText} />
            </div>
          </div>

          {/* Right auth form */}
          <div className="md:col-span-6 p-9 flex flex-col justify-between min-w-0">
            <div>
              {mode === "forgot" ? (
                <div className="border-b border-[#1c1c1f] mb-6 pb-3 flex items-center justify-between">
                  <span className="text-[12.5px] font-medium text-[#f4f4f5]">
                    Reset Password
                  </span>
                  <button
                    type="button"
                    onClick={() => switchMode("signin")}
                    className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#71717a] hover:text-[#f4f4f5] cursor-pointer"
                  >
                    Back to Sign In
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 border-b border-[#1c1c1f] mb-6">
                  {(["signin", "signup"] as const).map((tab) => {
                    const active = mode === tab;
                    return (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => switchMode(tab)}
                        className={`relative pb-3 text-[12.5px] font-medium text-left transition-colors cursor-pointer ${
                          active
                            ? "text-[#f4f4f5]"
                            : "text-[#52525b] hover:text-[#a1a1aa]"
                        }`}
                      >
                        {tab === "signin" ? "Sign In" : "Create Account"}
                        <span
                          aria-hidden="true"
                          className="absolute left-0 right-0 -bottom-px h-px"
                          style={{
                            backgroundColor: active ? "#f4f4f5" : "transparent",
                          }}
                        />
                      </button>
                    );
                  })}
                </div>
              )}

              {!isConfigured && (
                <div
                  role="status"
                  className="mb-4 px-3 py-2.5 border border-[#3f2a0f] bg-[#0a0702] font-mono text-[10px] leading-relaxed text-[#d4d4d8]"
                >
                  <span className="text-[#f59e0b]">Auth not configured</span> — add{" "}
                  <code className="text-[#f4f4f5]">VITE_SUPABASE_URL</code> &amp;{" "}
                  <code className="text-[#f4f4f5]">VITE_SUPABASE_ANON_KEY</code> to{" "}
                  <code className="text-[#f4f4f5]">.env</code>. Guest mode works offline.
                </div>
              )}

              <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col">
                <div className="min-h-[210px] space-y-3.5">
                  {mode === "signup" && (
                    <div>
                      <label className="block font-mono text-[10px] uppercase tracking-[0.1em] text-[#71717a] mb-1.5">
                        Display Name
                      </label>
                      <input
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Your name"
                        autoComplete="name"
                        disabled={isBusy}
                        className="w-full h-10 px-3 bg-black border border-[#1c1c1f] text-[13px] text-[#f4f4f5] placeholder:text-[#3f3f46] focus:border-white focus:outline-none disabled:opacity-50"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block font-mono text-[10px] uppercase tracking-[0.1em] text-[#71717a] mb-1.5">
                      Email
                    </label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@domain.com"
                      autoComplete="email"
                      disabled={isBusy}
                      className="w-full h-10 px-3 bg-black border border-[#1c1c1f] text-[13px] text-[#f4f4f5] placeholder:text-[#3f3f46] focus:border-white focus:outline-none disabled:opacity-50"
                    />
                  </div>

                  {mode !== "forgot" && (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block font-mono text-[10px] uppercase tracking-[0.1em] text-[#71717a]">
                          Password
                        </label>
                        {mode === "signin" && (
                          <button
                            type="button"
                            onClick={() => switchMode("forgot")}
                            className="font-mono text-[10px] text-[#71717a] hover:text-[#f4f4f5] cursor-pointer"
                          >
                            Forgot password?
                          </button>
                        )}
                      </div>
                      <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        autoComplete={
                          mode === "signin" ? "current-password" : "new-password"
                        }
                        disabled={isBusy}
                        className="w-full h-10 px-3 bg-black border border-[#1c1c1f] text-[13px] text-[#f4f4f5] placeholder:text-[#3f3f46] focus:border-white focus:outline-none disabled:opacity-50"
                      />
                    </div>
                  )}

                  {mode === "forgot" && (
                    <p className="font-mono text-[10.5px] leading-relaxed text-[#71717a]">
                      Enter your account email and we will send a Supabase password reset
                      link.
                    </p>
                  )}

                  {visibleError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 py-2 px-3 border border-[#dc2626]/40 text-[11.5px] text-[#f4f4f5]"
                    >
                      <span className="w-1.5 h-1.5 mt-1.5 rounded-full bg-[#dc2626] shrink-0" />
                      <span>{visibleError}</span>
                    </div>
                  )}

                  {authNotice && !visibleError && (
                    <div
                      role="status"
                      className="flex items-start gap-2 py-2 px-3 border border-[#27272a] bg-[#070708] text-[11.5px] text-[#d4d4d8]"
                    >
                      <span className="w-1.5 h-1.5 mt-1.5 bg-[#f4f4f5] shrink-0" />
                      <span>{authNotice}</span>
                    </div>
                  )}
                </div>

                <MacActionButton
                  type="submit"
                  disabled={isBusy || !isConfigured}
                  variant="primary"
                  keycap={pendingAction === "email" || pendingAction === "reset" ? undefined : "⏎"}
                  keyActive={pressedKey === "⏎"}
                  label={
                    pendingAction === "email"
                      ? mode === "signin"
                        ? "Signing In…"
                        : "Creating Account…"
                      : pendingAction === "reset"
                        ? "Sending Link…"
                        : mode === "signin"
                          ? "Continue"
                          : mode === "signup"
                            ? "Create Account"
                            : "Send Reset Link"
                  }
                  className="w-full h-10 mt-4"
                />
              </form>
            </div>

            <div className="pt-5">
              <div className="flex items-center gap-3 mb-4">
                <span className="h-px flex-1 bg-[#262629]" />
                <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#71717a]">
                  or
                </span>
                <span className="h-px flex-1 bg-[#262629]" />
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  disabled={isBusy || !isConfigured}
                  onClick={() => void handleGoogleSignIn()}
                  className="w-full h-9 border border-[#1c1c1f] hover:border-[#f4f4f5] text-[12px] text-[#d4d4d8] hover:text-[#f4f4f5] inline-flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {pendingAction === "google" ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Opening Browser…</span>
                    </>
                  ) : (
                    <>
                      <svg
                        viewBox="0 0 24 24"
                        className="w-3.5 h-3.5 fill-current shrink-0"
                        aria-hidden="true"
                      >
                        <path d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81z" />
                      </svg>
                      <span>Continue with Google</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleGuest}
                  className="w-full h-9 border border-[#1c1c1f] hover:border-[#52525b] font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#71717a] hover:text-[#f4f4f5] inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-45"
                >
                  Continue as Guest (Offline)
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

function SpecCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="px-4 py-3.5 text-left">
      <div className="text-[9.5px] uppercase tracking-[0.1em] text-[#52525b]">
        {label}
      </div>
      <div className="mt-1 text-[12px] tabular-nums text-[#f4f4f5]">
        {value}
      </div>
    </div>
  );
}

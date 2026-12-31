import { useEffect, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { HardwareRender } from "../components/HardwareRender";
import { MacActionButton } from "../components/MacActionButton";
import { SirenLogo } from "../components/SirenLogo";
import { useApp } from "../context/AppContext";
import {
  formatSupportBadge,
  getDeviceCapabilities,
  supportsMutatingControls,
} from "../lib/deviceCapabilities";

type AuthMode = "signin" | "signup";

/**
 * Refined sharp 2-column hairline authentication frame on pure #000000.
 * Zero rounded corners, zero gradients, zero glow, zero drop shadows.
 */
export function AuthPage() {
  const {
    navigate,
    signIn,
    device,
    selectedDeviceId,
    commandPaletteOpen,
    activeModal,
    pressedKey,
    flashKey,
  } = useApp();

  const authCaps = getDeviceCapabilities(
    device?.model ?? (selectedDeviceId === "realme-t310" ? "T310" : undefined),
  );
  const authCanMutate = supportsMutatingControls(authCaps.supportStatus);

  const [mode, setMode] = useState<AuthMode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pendingProvider, setPendingProvider] = useState<
    "email" | "apple" | "google" | null
  >(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (commandPaletteOpen || activeModal) return;
      if (event.key === "Escape") {
        event.preventDefault();
        flashKey("esc");
        navigate("cover");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeModal, commandPaletteOpen, flashKey, navigate]);

  const finishAuth = (
    provider: "email" | "apple" | "google",
    userEmail: string,
    userName: string,
  ) => {
    setFormError(null);
    setPendingProvider(provider);
    window.setTimeout(() => {
      signIn({
        email: userEmail,
        name: userName,
        provider,
        signedInAt: new Date().toISOString(),
      });
      setPendingProvider(null);
    }, 450);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setFormError("Enter a valid email address.");
      return;
    }
    if (password.trim().length < 4) {
      setFormError("Password must be at least 4 characters.");
      return;
    }
    const inferredName =
      name.trim() ||
      trimmedEmail
        .split("@")[0]
        .replace(/[._-]+/g, " ")
        .replace(/\b\w/g, (ch) => ch.toUpperCase());

    finishAuth("email", trimmedEmail, inferredName);
  };

  const isBusy = pendingProvider !== null;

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
            {mode === "signin" ? "Sign In" : "Create Account"}
          </span>
        </div>

        <MacActionButton
          label="Back"
          keycap="esc"
          keyActive={pressedKey === "esc"}
          className="h-7 px-2.5 text-[11px]"
          onClick={() => navigate("cover")}
        />
      </header>

      <main className="flex-1 min-h-0 flex items-center justify-center p-6 sm:p-8">
        <div className="w-full max-w-[940px] md:min-h-[540px] grid grid-cols-1 md:grid-cols-12 border border-[#1c1c1f] bg-black">
          {/* Left editorial hardware column */}
          <div className="hidden md:flex md:col-span-6 flex-col justify-between border-r border-[#1c1c1f] min-w-0">
            <div className="p-9 pb-2">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#71717a]">
                01 · Authentication
              </p>
              <h1 className="mt-3.5 text-[32px] font-medium tracking-[-0.032em] leading-[1.1] text-[#f4f4f5]">
                Your acoustic profile, synced everywhere.
              </h1>
            </div>

            <div className="flex-1 min-h-[250px] px-6 py-4 flex items-center justify-center bg-black overflow-hidden">
              <HardwareRender
                deviceId={selectedDeviceId}
                name={device?.name ?? authCaps.displayName}
                formFactor={
                  selectedDeviceId === "liberty-4-nc" || selectedDeviceId === "realme-t310"
                    ? "Earbuds"
                    : "Over-Ear"
                }
                className="w-full h-full max-h-[275px]"
              />
            </div>

            {/* Minimal 3-column hairline spec strip */}
            <div className="grid grid-cols-3 divide-x divide-[#1c1c1f] border-t border-[#1c1c1f] font-mono shrink-0">
              <SpecCell
                label={authCanMutate ? "EQ" : "MODE"}
                value={authCanMutate ? "8-BAND" : formatSupportBadge(authCaps.supportStatus)}
              />
              <SpecCell
                label={authCanMutate ? "CODEC" : "BATTERY"}
                value={
                  authCanMutate
                    ? "AAC"
                    : device?.isConnected && device.batteryReported !== false
                      ? `${Math.round((device.batteryLeft + device.batteryRight) / 2)}%`
                      : "—"
                }
              />
              <SpecCell
                label="LINK"
                value={authCanMutate ? "RFCOMM" : "READ-ONLY"}
              />
            </div>
          </div>

          {/* Right auth form — fixed field block height prevents layout shift across tabs */}
          <div className="md:col-span-6 p-9 flex flex-col justify-between min-w-0">
            <div>
              <div className="grid grid-cols-2 border-b border-[#1c1c1f] mb-7">
                {(["signin", "signup"] as const).map((tab) => {
                  const active = mode === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => {
                        setMode(tab);
                        setFormError(null);
                      }}
                      className={`relative pb-3 text-[12.5px] font-medium text-left transition-colors cursor-pointer ${
                        active ? "text-[#f4f4f5]" : "text-[#52525b] hover:text-[#a1a1aa]"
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

              <form onSubmit={handleSubmit} className="flex flex-col">
                <div className="min-h-[224px] space-y-4">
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
                        disabled={isBusy}
                        className="w-full h-10 px-3 bg-black border border-[#1c1c1f] text-[13px] text-[#f4f4f5] placeholder:text-[#3f3f46] focus:border-white focus:outline-none"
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
                      placeholder="you@studio.local"
                      disabled={isBusy}
                      className="w-full h-10 px-3 bg-black border border-[#1c1c1f] text-[13px] text-[#f4f4f5] placeholder:text-[#3f3f46] focus:border-white focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block font-mono text-[10px] uppercase tracking-[0.1em] text-[#71717a] mb-1.5">
                      Password
                    </label>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      disabled={isBusy}
                      className="w-full h-10 px-3 bg-black border border-[#1c1c1f] text-[13px] text-[#f4f4f5] placeholder:text-[#3f3f46] focus:border-white focus:outline-none"
                    />
                  </div>

                  {formError && (
                    <div className="flex items-center gap-2 py-2 px-3 border border-[#dc2626]/40 text-[11.5px] text-[#f4f4f5]">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#dc2626] shrink-0" />
                      <span>{formError}</span>
                    </div>
                  )}
                </div>

                <MacActionButton
                  type="submit"
                  disabled={isBusy}
                  variant="primary"
                  keycap="⏎"
                  keyActive={pressedKey === "⏎"}
                  label={
                    pendingProvider === "email"
                      ? "Authenticating…"
                      : mode === "signin"
                        ? "Continue"
                        : "Create Account"
                  }
                  className="w-full h-10 mt-5"
                />
              </form>
            </div>

            <div className="pt-6">
              <div className="flex items-center gap-3 mb-5">
                <span className="h-px flex-1 bg-[#262629]" />
                <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#71717a]">
                  or
                </span>
                <span className="h-px flex-1 bg-[#262629]" />
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => finishAuth("apple", "apple.user@icloud.local", "Apple User")}
                  className="w-full h-9 border border-[#1c1c1f] hover:border-[#f4f4f5] text-[12px] text-[#d4d4d8] hover:text-[#f4f4f5] inline-flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {pendingProvider === "apple" ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <>
                      <svg
                        viewBox="0 0 24 24"
                        className="w-3.5 h-3.5 fill-current shrink-0"
                        aria-hidden="true"
                      >
                        <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.18 0-.36-.02-.53-.06.02-.18.04-.39.04-.56 0-1.12.535-2.22 1.235-3.02.75-.87 2.02-1.56 3.04-1.6.03.2.03.39.03.59zM20.65 17.16c-.53 1.21-.78 1.75-1.46 2.83-.95 1.48-2.29 3.33-3.95 3.35-1.48.02-1.86-.96-3.87-.95-2 .01-2.42.97-3.9.95-1.66-.02-2.93-1.68-3.88-3.16C1.46 16.82.78 11.79 3.16 8.69c1.19-1.54 2.89-2.44 4.5-2.44 1.67 0 2.72.97 4.1.97 1.34 0 2.16-.97 4.09-.97 1.46 0 3.01.79 4.11 2.16-3.61 1.98-3.03 7.14.69 8.75z" />
                      </svg>
                      <span>Continue with Apple</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => finishAuth("google", "google.user@gmail.local", "Google User")}
                  className="w-full h-9 border border-[#1c1c1f] hover:border-[#f4f4f5] text-[12px] text-[#d4d4d8] hover:text-[#f4f4f5] inline-flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {pendingProvider === "google" ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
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

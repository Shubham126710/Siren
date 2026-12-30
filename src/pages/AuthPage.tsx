import { useEffect, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { HardwareRender } from "../components/HardwareRender";
import { MacActionButton } from "../components/MacActionButton";
import { SirenLogo } from "../components/SirenLogo";
import { useApp } from "../context/AppContext";

type AuthMode = "signin" | "signup";

/**
 * Refined sharp 2-column hairline authentication frame on pure #000000.
 * Zero rounded corners, zero gradients, zero glow, zero drop shadows.
 */
export function AuthPage() {
  const {
    navigate,
    signIn,
    selectedDeviceId,
    commandPaletteOpen,
    activeModal,
    pressedKey,
    flashKey,
  } = useApp();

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
        <MacActionButton
          label="Back"
          keycap="esc"
          keyActive={pressedKey === "esc"}
          className="h-7 px-2.5 text-[11px]"
          onClick={() => navigate("cover")}
        />

        <span className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.12em] text-[#52525b]">
          <SirenLogo size={16} priority />
          <span>Siren · Sign In</span>
        </span>
      </header>

      <main className="flex-1 min-h-0 flex items-center justify-center p-8">
        <div className="w-full max-w-[840px] grid grid-cols-1 md:grid-cols-12 border border-[#1c1c1f] bg-black">
          {/* Left editorial hardware column */}
          <div className="hidden md:flex md:col-span-6 flex-col justify-between border-r border-[#1c1c1f]">
            <div className="p-9 pb-4">
              <p className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[#71717a]">
                <SirenLogo size={20} priority />
                <span>Siren · Acoustic Instrument</span>
              </p>
              <h1 className="mt-4 text-[30px] font-medium tracking-[-0.032em] leading-[1.12] text-[#f4f4f5]">
                Monochrome control for acoustic hardware.
              </h1>
            </div>

            <div className="flex-1 min-h-[190px] px-8 flex items-center justify-center bg-black">
              <HardwareRender
                deviceId={selectedDeviceId}
                name="Soundcore Hardware"
                formFactor={selectedDeviceId === "liberty-4-nc" ? "Earbuds" : "Over-Ear"}
                className="w-full h-full max-h-[210px]"
              />
            </div>

            {/* Minimal 3-column hairline spec strip */}
            <div className="grid grid-cols-3 divide-x divide-[#1c1c1f] border-t border-[#1c1c1f] font-mono">
              <SpecCell label="EQ" value="8-BAND" />
              <SpecCell label="CODEC" value="96 kHz" />
              <SpecCell label="LINK" value="RFCOMM" />
            </div>
          </div>

          {/* Right auth form */}
          <div className="md:col-span-6 p-9 flex flex-col justify-center">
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

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === "signup" && (
                <div>
                  <label className="block font-mono text-[10px] uppercase tracking-[0.1em] text-[#71717a] mb-1.5">
                    Display Name
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alex Rivera"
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
                className="w-full h-10 mt-1"
              />
            </form>

            <div className="flex items-center gap-3 my-6">
              <span className="h-px flex-1 bg-[#1c1c1f]" />
              <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#52525b]">
                or
              </span>
              <span className="h-px flex-1 bg-[#1c1c1f]" />
            </div>

            <div className="space-y-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => finishAuth("apple", "apple.user@icloud.local", "Apple User")}
                className="w-full h-9 border border-[#1c1c1f] hover:border-[#f4f4f5] text-[12px] text-[#d4d4d8] hover:text-[#f4f4f5] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
              >
                {pendingProvider === "apple" ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <span>Continue with Apple</span>
                )}
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => finishAuth("google", "google.user@gmail.local", "Google User")}
                className="w-full h-9 border border-[#1c1c1f] hover:border-[#f4f4f5] text-[12px] text-[#d4d4d8] hover:text-[#f4f4f5] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
              >
                {pendingProvider === "google" ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <span>Continue with Google</span>
                )}
              </button>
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

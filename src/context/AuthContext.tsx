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
import type { Session, User } from "@supabase/supabase-js";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { openUrl } from "@tauri-apps/plugin-opener";
import { isTauriRuntime } from "../lib/audioBridge";
import {
  isSupabaseConfigured,
  SUPABASE_TAURI_REDIRECT,
  supabase,
  upsertCloudProfile,
} from "../lib/supabase";

const GUEST_STORAGE_KEY = "siren:guest-mode:v1";

export interface AuthResult {
  ok: boolean;
  error?: string;
  notice?: string;
  requiresConfirmation?: boolean;
}

export interface AuthContextValue {
  user: User | null;
  session: Session | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isGuest: boolean;
  isConfigured: boolean;
  authError: string | null;
  authNotice: string | null;
  signInWithEmail: (email: string, password: string) => Promise<AuthResult>;
  signUpWithEmail: (
    email: string,
    password: string,
    displayName?: string,
  ) => Promise<AuthResult>;
  signInWithGoogle: () => Promise<AuthResult>;
  resetPassword: (email: string) => Promise<AuthResult>;
  enterGuestMode: () => void;
  signOut: () => Promise<void>;
  clearAuthError: () => void;
  clearAuthNotice: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function formatAuthError(err: unknown): string {
  const raw =
    typeof err === "string"
      ? err
      : err && typeof err === "object" && "message" in err
        ? String((err as { message: unknown }).message)
        : "Authentication failed. Please try again.";
  const lower = raw.toLowerCase();

  if (lower.includes("invalid login credentials")) {
    return "Invalid email or password.";
  }
  if (lower.includes("email not confirmed")) {
    return "Please confirm your email address before signing in.";
  }
  if (lower.includes("password should be at least") || lower.includes("weak password")) {
    return "Password is too weak. Use at least 6 characters.";
  }
  if (lower.includes("user already registered") || lower.includes("already exists")) {
    return "An account with this email already exists. Try signing in instead.";
  }
  if (
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("load failed")
  ) {
    return "Network error — check your connection and Supabase URL.";
  }
  if (lower.includes("rate limit")) {
    return "Too many attempts. Wait a moment and try again.";
  }
  return raw;
}

function readStoredGuest(): boolean {
  try {
    return window.localStorage.getItem(GUEST_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeStoredGuest(guest: boolean) {
  try {
    if (guest) window.localStorage.setItem(GUEST_STORAGE_KEY, "1");
    else window.localStorage.removeItem(GUEST_STORAGE_KEY);
  } catch {
    // Ignore storage issues
  }
}

function extractCallbackParams(rawUrl: string): {
  code: string | null;
  error: string | null;
  isAuthCallback: boolean;
} {
  try {
    const parsed = new URL(rawUrl);
    const isAuthCallback =
      (parsed.protocol === "siren:" &&
        (parsed.hostname === "auth" || parsed.pathname.includes("auth/callback"))) ||
      parsed.pathname === "/auth/callback";
    if (!isAuthCallback) {
      return { code: null, error: null, isAuthCallback: false };
    }
    const code = parsed.searchParams.get("code");
    const errDesc =
      parsed.searchParams.get("error_description") ?? parsed.searchParams.get("error");
    return { code, error: errDesc, isAuthCallback: true };
  } catch {
    return { code: null, error: null, isAuthCallback: false };
  }
}

function inferDisplayName(user: User | null): string {
  if (!user) return "Siren User";
  const meta = user.user_metadata ?? {};
  const candidate =
    (typeof meta.full_name === "string" && meta.full_name.trim()) ||
    (typeof meta.name === "string" && meta.name.trim()) ||
    (user.email ? user.email.split("@")[0].replace(/[._-]+/g, " ") : "Siren User");
  return candidate.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function getAuthProviderLabel(user: User | null, isGuest: boolean): "email" | "google" | "guest" {
  if (isGuest || !user) return "guest";
  const provider = user.app_metadata?.provider;
  if (provider === "google") return "google";
  return "email";
}

export function getAuthDisplayName(user: User | null, isGuest: boolean): string {
  if (isGuest && !user) return "Guest";
  return inferDisplayName(user);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(isSupabaseConfigured);
  const [isGuest, setIsGuest] = useState<boolean>(() => readStoredGuest());
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const handledUrlsRef = useRef<Set<string>>(new Set());

  const bringWindowToFront = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const win = getCurrentWindow();
      await win.unminimize();
      await win.setFocus();
    } catch {
      // Non-fatal if window focus fails
    }
  }, []);

  const handleOAuthCallbackUrl = useCallback(
    async (rawUrl: string) => {
      if (!supabase || handledUrlsRef.current.has(rawUrl)) return;
      const { code, error, isAuthCallback } = extractCallbackParams(rawUrl);
      if (!isAuthCallback) return;

      handledUrlsRef.current.add(rawUrl);
      await bringWindowToFront();

      if (error) {
        setAuthError(formatAuthError(error));
        return;
      }
      if (!code) {
        setAuthError("OAuth callback was missing an authorization code.");
        return;
      }

      setIsLoading(true);
      setAuthError(null);
      try {
        const { data, error: exchangeError } =
          await supabase.auth.exchangeCodeForSession(code);
        if (exchangeError) {
          setAuthError(formatAuthError(exchangeError));
          return;
        }
        if (data.session) {
          setSession(data.session);
          setUser(data.session.user);
          setIsGuest(false);
          writeStoredGuest(false);
          setAuthNotice(null);
          void upsertCloudProfile(
            data.session.user.id,
            inferDisplayName(data.session.user),
          ).catch(() => {
            // Non-blocking profile sync
          });
        }
      } catch (err) {
        setAuthError(formatAuthError(err));
      } finally {
        setIsLoading(false);
      }
    },
    [bringWindowToFront],
  );

  // Restore persisted Supabase session & listen for auth state transitions.
  useEffect(() => {
    if (!supabase) {
      setIsLoading(false);
      return;
    }

    let active = true;

    void supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setAuthError(formatAuthError(error));
        } else if (data.session) {
          setSession(data.session);
          setUser(data.session.user);
          setIsGuest(false);
          writeStoredGuest(false);
        }
      })
      .catch((err) => {
        if (active) setAuthError(formatAuthError(err));
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      if (nextSession) {
        setIsGuest(false);
        writeStoredGuest(false);
        setAuthError(null);
      }
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  // Register Tauri v2 deep-link listener for `siren://auth/callback?code=...`.
  useEffect(() => {
    if (!isTauriRuntime() || !supabase) return;

    let unlisten: (() => void) | undefined;
    let active = true;

    void import("@tauri-apps/plugin-deep-link")
      .then(async ({ getCurrent, onOpenUrl }) => {
        if (!active) return;
        const initialUrls = await getCurrent().catch(() => null);
        if (initialUrls && active) {
          for (const url of initialUrls) {
            void handleOAuthCallbackUrl(url);
          }
        }
        const stop = await onOpenUrl((urls) => {
          for (const url of urls) {
            void handleOAuthCallbackUrl(url);
          }
        });
        if (!active) {
          stop();
        } else {
          unlisten = stop;
        }
      })
      .catch(() => {
        // Ignore if deep-link plugin is unavailable
      });

    return () => {
      active = false;
      unlisten?.();
    };
  }, [handleOAuthCallbackUrl]);

  const signInWithEmail = useCallback(
    async (email: string, password: string): Promise<AuthResult> => {
      if (!supabase) {
        const msg =
          "Auth not configured — add VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY to .env.";
        setAuthError(msg);
        return { ok: false, error: msg };
      }

      setAuthError(null);
      setAuthNotice(null);

      try {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) {
          const msg = formatAuthError(error);
          setAuthError(msg);
          return { ok: false, error: msg };
        }
        if (data.session) {
          setSession(data.session);
          setUser(data.session.user);
          setIsGuest(false);
          writeStoredGuest(false);
          void upsertCloudProfile(
            data.session.user.id,
            inferDisplayName(data.session.user),
          ).catch(() => {});
        }
        return { ok: true };
      } catch (err) {
        const msg = formatAuthError(err);
        setAuthError(msg);
        return { ok: false, error: msg };
      }
    },
    [],
  );

  const signUpWithEmail = useCallback(
    async (
      email: string,
      password: string,
      displayName?: string,
    ): Promise<AuthResult> => {
      if (!supabase) {
        const msg =
          "Auth not configured — add VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY to .env.";
        setAuthError(msg);
        return { ok: false, error: msg };
      }

      setAuthError(null);
      setAuthNotice(null);

      const trimmedEmail = email.trim();
      const trimmedName =
        displayName?.trim() ||
        trimmedEmail
          .split("@")[0]
          .replace(/[._-]+/g, " ")
          .replace(/\b\w/g, (ch) => ch.toUpperCase());

      try {
        const { data, error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            data: { full_name: trimmedName },
            emailRedirectTo: isTauriRuntime()
              ? SUPABASE_TAURI_REDIRECT
              : `${window.location.origin}/auth/callback`,
          },
        });
        if (error) {
          const msg = formatAuthError(error);
          setAuthError(msg);
          return { ok: false, error: msg };
        }

        if (data.session) {
          setSession(data.session);
          setUser(data.session.user);
          setIsGuest(false);
          writeStoredGuest(false);
          void upsertCloudProfile(data.session.user.id, trimmedName).catch(() => {});
          return { ok: true };
        }

        const notice =
          "Account created. Check your inbox to confirm your email before signing in.";
        setAuthNotice(notice);
        return { ok: true, requiresConfirmation: true, notice };
      } catch (err) {
        const msg = formatAuthError(err);
        setAuthError(msg);
        return { ok: false, error: msg };
      }
    },
    [],
  );

  const signInWithGoogle = useCallback(async (): Promise<AuthResult> => {
    if (!supabase) {
      const msg =
        "Auth not configured — add VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY to .env.";
      setAuthError(msg);
      return { ok: false, error: msg };
    }

    setAuthError(null);
    setAuthNotice(null);

    try {
      const inTauri = isTauriRuntime();
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: inTauri
            ? SUPABASE_TAURI_REDIRECT
            : `${window.location.origin}/auth/callback`,
          skipBrowserRedirect: inTauri,
        },
      });
      if (error) {
        const msg = formatAuthError(error);
        setAuthError(msg);
        return { ok: false, error: msg };
      }

      if (inTauri) {
        if (!data.url) {
          const msg = "Could not generate Google sign-in URL.";
          setAuthError(msg);
          return { ok: false, error: msg };
        }
        await openUrl(data.url);
        const notice =
          "Complete Google sign-in in your browser — Siren will resume automatically.";
        setAuthNotice(notice);
        return { ok: true, notice };
      }

      return { ok: true };
    } catch (err) {
      const msg = formatAuthError(err);
      setAuthError(msg);
      return { ok: false, error: msg };
    }
  }, []);

  const resetPassword = useCallback(async (email: string): Promise<AuthResult> => {
    if (!supabase) {
      const msg =
        "Auth not configured — add VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY to .env.";
      setAuthError(msg);
      return { ok: false, error: msg };
    }

    setAuthError(null);
    setAuthNotice(null);

    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: isTauriRuntime()
          ? SUPABASE_TAURI_REDIRECT
          : `${window.location.origin}/auth/callback`,
      });
      if (error) {
        const msg = formatAuthError(error);
        setAuthError(msg);
        return { ok: false, error: msg };
      }
      const notice =
        "Password reset link sent. Check your email inbox to choose a new password.";
      setAuthNotice(notice);
      return { ok: true, notice };
    } catch (err) {
      const msg = formatAuthError(err);
      setAuthError(msg);
      return { ok: false, error: msg };
    }
  }, []);

  const enterGuestMode = useCallback(() => {
    setAuthError(null);
    setAuthNotice(null);
    setIsGuest(true);
    writeStoredGuest(true);
  }, []);

  const signOut = useCallback(async () => {
    setAuthError(null);
    setAuthNotice(null);
    setIsGuest(false);
    writeStoredGuest(false);
    if (supabase) {
      try {
        await supabase.auth.signOut();
      } catch {
        // Always clear local state even when offline
      }
    }
    setSession(null);
    setUser(null);
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);
  const clearAuthNotice = useCallback(() => setAuthNotice(null), []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      session,
      isLoading,
      isAuthenticated: Boolean(session && user),
      isGuest: isGuest && !session,
      isConfigured: isSupabaseConfigured,
      authError,
      authNotice,
      signInWithEmail,
      signUpWithEmail,
      signInWithGoogle,
      resetPassword,
      enterGuestMode,
      signOut,
      clearAuthError,
      clearAuthNotice,
    }),
    [
      authError,
      authNotice,
      clearAuthError,
      clearAuthNotice,
      enterGuestMode,
      isGuest,
      isLoading,
      resetPassword,
      session,
      signInWithEmail,
      signInWithGoogle,
      signOut,
      signUpWithEmail,
      user,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return ctx;
}

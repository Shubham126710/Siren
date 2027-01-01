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
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
  type User,
} from "firebase/auth";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { openUrl } from "@tauri-apps/plugin-opener";
import { isTauriRuntime } from "../lib/audioBridge";
import {
  auth,
  FIREBASE_TAURI_REDIRECT,
  isFirebaseConfigured,
  upsertCloudProfile,
} from "../lib/firebase";

const GUEST_STORAGE_KEY = "siren:guest-mode:v1";

export interface AuthResult {
  ok: boolean;
  error?: string;
  notice?: string;
  requiresConfirmation?: boolean;
}

export interface AuthContextValue {
  user: User | null;
  session: User | null;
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
  const code =
    err && typeof err === "object" && "code" in err
      ? String((err as { code: unknown }).code)
      : "";
  const raw =
    typeof err === "string"
      ? err
      : err && typeof err === "object" && "message" in err
        ? String((err as { message: unknown }).message)
        : "Authentication failed. Please try again.";

  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Invalid email or password.";
    case "auth/email-already-in-use":
      return "An account with this email already exists. Try signing in instead.";
    case "auth/weak-password":
      return "Password is too weak. Use at least 6 characters.";
    case "auth/invalid-email":
      return "Enter a valid email address.";
    case "auth/network-request-failed":
      return "Network error — check your connection and try again.";
    case "auth/too-many-requests":
      return "Too many attempts. Wait a moment and try again.";
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return "Google sign-in was cancelled.";
    case "auth/unauthorized-domain":
      return "This domain is not authorized in Firebase Auth → Settings → Authorized domains.";
    case "auth/operation-not-allowed":
      return "This sign-in provider is disabled in Firebase Console → Authentication → Sign-in method.";
    default:
      return raw.replace(/^Firebase:\s*/i, "");
  }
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

function extractOAuthCallback(rawUrl: string): {
  isAuthCallback: boolean;
  idToken: string | null;
  accessToken: string | null;
  state: string | null;
  error: string | null;
} {
  try {
    const parsed = new URL(rawUrl);
    const isDeepLink =
      parsed.protocol === "siren:" &&
      (parsed.hostname === "auth" || parsed.pathname.includes("auth/callback"));
    const isLoopback =
      parsed.protocol === "http:" &&
      parsed.hostname === "127.0.0.1" &&
      parsed.pathname === "/callback";
    const isWebCallback = parsed.pathname === "/auth/callback";
    if (!isDeepLink && !isLoopback && !isWebCallback) {
      return {
        isAuthCallback: false,
        idToken: null,
        accessToken: null,
        state: null,
        error: null,
      };
    }

    const hashParams = new URLSearchParams(
      parsed.hash.startsWith("#") ? parsed.hash.slice(1) : parsed.hash,
    );
    const idToken = parsed.searchParams.get("id_token") ?? hashParams.get("id_token");
    const accessToken =
      parsed.searchParams.get("access_token") ?? hashParams.get("access_token");
    const state = parsed.searchParams.get("state") ?? hashParams.get("state");
    const error =
      parsed.searchParams.get("error_description") ??
      parsed.searchParams.get("error") ??
      hashParams.get("error_description") ??
      hashParams.get("error");

    return { isAuthCallback: true, idToken, accessToken, state, error };
  } catch {
    return {
      isAuthCallback: false,
      idToken: null,
      accessToken: null,
      state: null,
      error: null,
    };
  }
}

function inferDisplayName(user: User | null): string {
  if (!user) return "Siren User";
  const candidate =
    (user.displayName && user.displayName.trim()) ||
    (user.email ? user.email.split("@")[0].replace(/[._-]+/g, " ") : "Siren User");
  return candidate.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function getAuthProviderLabel(
  user: User | null,
  isGuest: boolean,
): "email" | "google" | "guest" {
  if (isGuest || !user) return "guest";
  const isGoogle = user.providerData.some((p) => p.providerId === "google.com");
  return isGoogle ? "google" : "email";
}

export function getAuthDisplayName(user: User | null, isGuest: boolean): string {
  if (isGuest && !user) return "Guest";
  return inferDisplayName(user);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(isFirebaseConfigured);
  const [isGuest, setIsGuest] = useState<boolean>(() => readStoredGuest());
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const handledUrlsRef = useRef<Set<string>>(new Set());
  const expectedOAuthStateRef = useRef<string | null>(null);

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
      if (!auth || handledUrlsRef.current.has(rawUrl)) return;
      const { isAuthCallback, idToken, accessToken, state, error } =
        extractOAuthCallback(rawUrl);
      if (!isAuthCallback) return;

      // Reject mismatched CSRF state when returned via local loopback listener.
      if (
        expectedOAuthStateRef.current &&
        rawUrl.startsWith("http://127.0.0.1:") &&
        state !== expectedOAuthStateRef.current
      ) {
        setAuthError("OAuth state verification failed. Please try signing in again.");
        return;
      }
      expectedOAuthStateRef.current = null;

      handledUrlsRef.current.add(rawUrl);
      await bringWindowToFront();

      if (error) {
        setAuthError(formatAuthError(error));
        return;
      }
      if (!idToken && !accessToken) {
        setAuthError("OAuth callback was missing a Google token.");
        return;
      }

      setIsLoading(true);
      setAuthError(null);
      try {
        const credential = GoogleAuthProvider.credential(
          idToken ?? undefined,
          accessToken ?? undefined,
        );
        const result = await signInWithCredential(auth, credential);
        setUser(result.user);
        setIsGuest(false);
        writeStoredGuest(false);
        setAuthNotice(null);
        void upsertCloudProfile(result.user).catch(() => {
          // Non-blocking profile sync
        });
      } catch (err) {
        setAuthError(formatAuthError(err));
      } finally {
        setIsLoading(false);
      }
    },
    [bringWindowToFront],
  );

  // Persist displayName/profile in Firestore once per signed-in UID.
  const syncedProfileUidRef = useRef<string | null>(null);

  // Restore persisted Firebase Auth session & listen for auth state transitions.
  useEffect(() => {
    if (!auth) {
      setIsLoading(false);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        setIsGuest(false);
        writeStoredGuest(false);
        setAuthError(null);
        if (syncedProfileUidRef.current !== nextUser.uid) {
          syncedProfileUidRef.current = nextUser.uid;
          void upsertCloudProfile(nextUser).catch(() => {
            // Non-blocking profile sync
          });
        }
      } else {
        syncedProfileUidRef.current = null;
      }
      setIsLoading(false);
    });

    return () => {
      unsubscribe();
    };
  }, []);

  // Register Tauri v2 listeners for BOTH local loopback callbacks (`tauri dev` + packaged)
  // and `siren://auth/callback` deep links.
  useEffect(() => {
    if (!isTauriRuntime() || !auth) return;

    let unlistenDeepLink: (() => void) | undefined;
    let unlistenLoopback: (() => void) | undefined;
    let active = true;

    void listen<string>("siren:oauth-callback", ({ payload }) => {
      if (active) void handleOAuthCallbackUrl(payload);
    }).then((stop) => {
      if (!active) stop();
      else unlistenLoopback = stop;
    });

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
          unlistenDeepLink = stop;
        }
      })
      .catch(() => {
        // Ignore if deep-link plugin is unavailable
      });

    return () => {
      active = false;
      unlistenLoopback?.();
      unlistenDeepLink?.();
    };
  }, [handleOAuthCallbackUrl]);

  const signInWithEmail = useCallback(
    async (email: string, password: string): Promise<AuthResult> => {
      if (!auth) {
        const msg =
          "Firebase not configured — add VITE_FIREBASE_* keys to .env.";
        setAuthError(msg);
        return { ok: false, error: msg };
      }

      setAuthError(null);
      setAuthNotice(null);

      try {
        const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
        setUser(cred.user);
        setIsGuest(false);
        writeStoredGuest(false);
        void upsertCloudProfile(cred.user).catch(() => {});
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
      if (!auth) {
        const msg =
          "Firebase not configured — add VITE_FIREBASE_* keys to .env.";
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
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        if (trimmedName) {
          await updateProfile(cred.user, { displayName: trimmedName }).catch(() => {});
        }
        setUser(cred.user);
        setIsGuest(false);
        writeStoredGuest(false);
        void upsertCloudProfile(cred.user).catch(() => {});
        return { ok: true };
      } catch (err) {
        const msg = formatAuthError(err);
        setAuthError(msg);
        return { ok: false, error: msg };
      }
    },
    [],
  );

  const signInWithGoogle = useCallback(async (): Promise<AuthResult> => {
    if (!auth) {
      const msg =
        "Firebase not configured — add VITE_FIREBASE_* keys to .env.";
      setAuthError(msg);
      return { ok: false, error: msg };
    }

    setAuthError(null);
    setAuthNotice(null);

    try {
      if (isTauriRuntime()) {
        // Google OAuth blocks embedded WKWebView/WebView2 (`disallowed_useragent`).
        // Open the external OAuth bridge in the system browser and return via `siren://auth/callback`.
        const bridgeUrl = (
          import.meta.env.VITE_FIREBASE_OAUTH_BRIDGE_URL as string | undefined
        )?.trim();
        const clientId = (
          import.meta.env.VITE_GOOGLE_OAUTH_CLIENT_ID as string | undefined
        )?.trim();

        if (bridgeUrl) {
          // Prefer a one-shot 127.0.0.1 loopback callback so OAuth works reliably in
          // `tauri dev` (unregistered scheme) AND packaged desktop builds.
          let redirectTarget = FIREBASE_TAURI_REDIRECT;
          let stateParam = "";
          try {
            const loopback = await invoke<{ callbackUrl: string; state: string }>(
              "start_oauth_loopback",
            );
            redirectTarget = loopback.callbackUrl;
            stateParam = loopback.state;
            expectedOAuthStateRef.current = loopback.state;
          } catch {
            expectedOAuthStateRef.current = null;
          }
          const qs = new URLSearchParams({ redirect: redirectTarget });
          if (stateParam) qs.set("state", stateParam);
          const target = `${bridgeUrl}${bridgeUrl.includes("?") ? "&" : "?"}${qs.toString()}`;
          await openUrl(target);
          const notice =
            "Complete Google sign-in in your browser — Siren will resume automatically.";
          setAuthNotice(notice);
          return { ok: true, notice };
        }

        if (clientId) {
          const nonce = Math.random().toString(36).slice(2) + Date.now().toString(36);
          const oauthUrl =
            `https://accounts.google.com/o/oauth2/v2/auth` +
            `?client_id=${encodeURIComponent(clientId)}` +
            `&redirect_uri=${encodeURIComponent(FIREBASE_TAURI_REDIRECT)}` +
            `&response_type=id_token%20token` +
            `&scope=${encodeURIComponent("openid email profile")}` +
            `&nonce=${encodeURIComponent(nonce)}`;
          await openUrl(oauthUrl);
          const notice =
            "Complete Google sign-in in your browser — Siren will resume automatically.";
          setAuthNotice(notice);
          return { ok: true, notice };
        }

        const msg =
          "Desktop Google Sign-In needs VITE_FIREBASE_OAUTH_BRIDGE_URL (or VITE_GOOGLE_OAUTH_CLIENT_ID) in .env. See docs/AUTH_SETUP.md.";
        setAuthError(msg);
        return { ok: false, error: msg };
      }

      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      const result = await signInWithPopup(auth, provider);
      setUser(result.user);
      setIsGuest(false);
      writeStoredGuest(false);
      void upsertCloudProfile(result.user).catch(() => {});
      return { ok: true };
    } catch (err) {
      const msg = formatAuthError(err);
      setAuthError(msg);
      return { ok: false, error: msg };
    }
  }, []);

  const resetPassword = useCallback(async (email: string): Promise<AuthResult> => {
    if (!auth) {
      const msg =
        "Firebase not configured — add VITE_FIREBASE_* keys to .env.";
      setAuthError(msg);
      return { ok: false, error: msg };
    }

    setAuthError(null);
    setAuthNotice(null);

    try {
      await sendPasswordResetEmail(auth, email.trim());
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
    if (auth) {
      try {
        await firebaseSignOut(auth);
      } catch {
        // Always clear local state even when offline
      }
    }
    setUser(null);
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);
  const clearAuthNotice = useCallback(() => setAuthNotice(null), []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      session: user,
      isLoading,
      isAuthenticated: Boolean(user),
      isGuest: isGuest && !user,
      isConfigured: isFirebaseConfigured,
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

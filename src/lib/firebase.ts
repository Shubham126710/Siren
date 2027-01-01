import { initializeApp, type FirebaseApp, type FirebaseOptions } from "firebase/app";
import { getAuth, type Auth, type User } from "firebase/auth";
import {
  collection,
  doc,
  getDocs,
  getFirestore,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  type Firestore,
} from "firebase/firestore";
import type { EqBands8, OfflinePreset } from "./audioBridge";

const firebaseConfig: FirebaseOptions = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY as string | undefined)?.trim() || undefined,
  authDomain:
    (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined)?.trim() || undefined,
  projectId:
    (import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined)?.trim() || undefined,
  storageBucket:
    (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined)?.trim() || undefined,
  messagingSenderId:
    (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined)?.trim() ||
    undefined,
  appId: (import.meta.env.VITE_FIREBASE_APP_ID as string | undefined)?.trim() || undefined,
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.authDomain &&
    firebaseConfig.projectId &&
    firebaseConfig.appId,
);

export const FIREBASE_TAURI_REDIRECT = "siren://auth/callback";

let initializedApp: FirebaseApp | null = null;
let initializedAuth: Auth | null = null;
let initializedDb: Firestore | null = null;

if (isFirebaseConfigured) {
  initializedApp = initializeApp(firebaseConfig);
  initializedAuth = getAuth(initializedApp);
  initializedDb = getFirestore(initializedApp);
}

/**
 * Shared Firebase instances. All three are `null` when required `VITE_FIREBASE_*`
 * keys are missing so the UI can show an honest setup banner and stay usable in Guest mode.
 */
export const firebaseApp: FirebaseApp | null = initializedApp;
export const auth: Auth | null = initializedAuth;
export const db: Firestore | null = initializedDb;

function clampBand(val: unknown): number {
  const num = Math.round(Number(val ?? 0));
  if (!Number.isFinite(num)) return 0;
  return Math.max(-12, Math.min(12, num));
}

function toBands8(raw: unknown): EqBands8 {
  const arr = Array.isArray(raw) ? raw : [];
  return [
    clampBand(arr[0]),
    clampBand(arr[1]),
    clampBand(arr[2]),
    clampBand(arr[3]),
    clampBand(arr[4]),
    clampBand(arr[5]),
    clampBand(arr[6]),
    clampBand(arr[7]),
  ];
}

/** Upserts the signed-in user's profile doc at `users/{userId}` without blocking hardware controls. */
export async function upsertCloudProfile(user: User): Promise<void> {
  if (!db) return;
  const displayName = (user.displayName ?? user.email?.split("@")[0] ?? "Siren User").slice(
    0,
    120,
  );
  const payload: {
    displayName: string;
    email?: string;
    updatedAt: ReturnType<typeof serverTimestamp>;
  } = {
    displayName,
    updatedAt: serverTimestamp(),
  };
  if (user.email) {
    payload.email = user.email.slice(0, 254);
  }
  await setDoc(doc(db, "users", user.uid), payload, { merge: true });
}

/**
 * Pushes local custom EQ presets to `users/{userId}/eq_presets/{presetId}` while
 * keeping local `profiles.json` as the fast offline source of truth.
 */
export async function syncPresetsToCloud(
  userId: string,
  presets: OfflinePreset[],
  deviceModel = "A3004",
): Promise<{ synced: number; error: string | null }> {
  if (!db) {
    return { synced: 0, error: "Firebase is not configured." };
  }
  if (presets.length === 0) {
    return { synced: 0, error: null };
  }

  try {
    const safeModel = (deviceModel || "A3004").slice(0, 64);
    await Promise.all(
      presets.map((preset) => {
        const safeId = preset.id.slice(0, 120);
        const updatedIso = preset.updatedAt ?? new Date().toISOString();
        const payload: Record<string, unknown> = {
          id: safeId,
          deviceModel: safeModel,
          name: (preset.label || "Untitled Preset").slice(0, 80),
          bands: toBands8(preset.bands),
          updatedAt: updatedIso,
        };
        if (preset.deletedAt !== undefined) {
          payload.deletedAt = preset.deletedAt ?? null;
        }
        return setDoc(
          doc(db!, "users", userId, "eq_presets", safeId),
          payload,
          { merge: true },
        );
      }),
    );
    return { synced: presets.length, error: null };
  } catch (err) {
    return {
      synced: 0,
      error: err instanceof Error ? err.message : "Failed to sync presets to Firestore.",
    };
  }
}

/** Fetches saved EQ presets for the signed-in user from `users/{userId}/eq_presets`. */
export async function fetchCloudPresets(
  userId: string,
): Promise<{ presets: OfflinePreset[]; error: string | null }> {
  if (!db) {
    return { presets: [], error: "Firebase is not configured." };
  }

  try {
    const q = query(
      collection(db, "users", userId, "eq_presets"),
      orderBy("updatedAt", "desc"),
    );
    const snap = await getDocs(q);
    const presets: OfflinePreset[] = snap.docs.map((snapDoc) => {
      const data = snapDoc.data() as {
        id?: string;
        name?: string;
        deviceModel?: string;
        bands?: number[];
        updatedAt?: string | { toDate?: () => Date } | null;
        deletedAt?: string | { toDate?: () => Date } | null;
      };
      const toIso = (val: string | { toDate?: () => Date } | null | undefined): string | null => {
        if (!val) return null;
        if (typeof val === "string") return val;
        if (typeof val.toDate === "function") return val.toDate().toISOString();
        return null;
      };
      return {
        id: data.id ?? snapDoc.id,
        label: data.name ?? "Untitled Preset",
        description: `Synced from cloud (${data.deviceModel ?? "A3004"})`,
        bands: toBands8(data.bands),
        isCustom: true,
        updatedAt: toIso(data.updatedAt) ?? new Date(0).toISOString(),
        deletedAt: toIso(data.deletedAt),
      };
    });
    return { presets, error: null };
  } catch (err) {
    return {
      presets: [],
      error: err instanceof Error ? err.message : "Failed to load presets from Firestore.",
    };
  }
}

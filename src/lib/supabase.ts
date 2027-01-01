import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isTauriRuntime, type EqBands8, type OfflinePreset } from "./audioBridge";

const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? "";
const rawAnonKey =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? "";

export const isSupabaseConfigured = Boolean(rawUrl && rawAnonKey);

export const SUPABASE_TAURI_REDIRECT = "siren://auth/callback";

/**
 * Shared Supabase client configured for PKCE OAuth.
 * Returns `null` when `VITE_SUPABASE_URL` or `VITE_SUPABASE_ANON_KEY` is missing
 * so the UI can show an honest configuration notice and stay usable in Guest mode.
 */
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(rawUrl, rawAnonKey, {
      auth: {
        flowType: "pkce",
        autoRefreshToken: true,
        persistSession: true,
        // In Tauri desktop builds, OAuth redirects come back through `siren://auth/callback`
        // and are exchanged explicitly via `exchangeCodeForSession` in AuthContext.
        detectSessionInUrl: !isTauriRuntime(),
      },
    })
  : null;

export interface CloudPresetRow {
  id: string;
  user_id: string;
  device_model: string;
  name: string;
  bands_json: number[];
  updated_at: string;
}

/** Upserts the signed-in user's profile row without blocking hardware controls. */
export async function upsertCloudProfile(
  userId: string,
  displayName: string,
): Promise<void> {
  if (!supabase) return;
  await supabase.from("profiles").upsert(
    {
      user_id: userId,
      display_name: displayName,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" },
  );
}

/**
 * Pushes local custom EQ presets to Supabase while keeping local `profiles.json`
 * as the fast offline source of truth.
 */
export async function syncPresetsToCloud(
  userId: string,
  deviceModel: string,
  presets: OfflinePreset[],
): Promise<{ synced: number; error: string | null }> {
  if (!supabase) {
    return { synced: 0, error: "Supabase is not configured." };
  }
  const rows = presets.map((preset) => ({
    id: preset.id,
    user_id: userId,
    device_model: deviceModel,
    name: preset.label,
    bands_json: preset.bands,
    updated_at: new Date().toISOString(),
  }));

  if (rows.length === 0) {
    return { synced: 0, error: null };
  }

  const { error } = await supabase
    .from("eq_presets")
    .upsert(rows, { onConflict: "user_id,id" });

  if (error) {
    return { synced: 0, error: error.message };
  }
  return { synced: rows.length, error: null };
}

/** Fetches saved EQ presets for the signed-in user from Supabase. */
export async function fetchCloudPresets(
  userId: string,
): Promise<{ presets: OfflinePreset[]; error: string | null }> {
  if (!supabase) {
    return { presets: [], error: "Supabase is not configured." };
  }

  const { data, error } = await supabase
    .from("eq_presets")
    .select("id, user_id, device_model, name, bands_json, updated_at")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false });

  if (error) {
    return { presets: [], error: error.message };
  }

  const presets: OfflinePreset[] = ((data ?? []) as CloudPresetRow[]).map((row) => {
    const raw = Array.isArray(row.bands_json) ? row.bands_json : [];
    const bands: EqBands8 = [
      Math.round(Number(raw[0] ?? 0)),
      Math.round(Number(raw[1] ?? 0)),
      Math.round(Number(raw[2] ?? 0)),
      Math.round(Number(raw[3] ?? 0)),
      Math.round(Number(raw[4] ?? 0)),
      Math.round(Number(raw[5] ?? 0)),
      Math.round(Number(raw[6] ?? 0)),
      Math.round(Number(raw[7] ?? 0)),
    ];
    return {
      id: row.id,
      label: row.name,
      description: `Synced from cloud (${row.device_model})`,
      bands,
      isCustom: true,
    };
  });

  return { presets, error: null };
}

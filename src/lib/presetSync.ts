import type { EqPreset } from "../types/audio";
import type { EqBands8, OfflinePreset } from "./audioBridge";

export type CloudSyncState = "idle" | "syncing" | "synced" | "pending" | "guest";

export interface MergeResult {
  merged: OfflinePreset[];
  toPush: OfflinePreset[];
  remoteApplied: number;
}

function toMs(iso?: string | null): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function toOfflinePreset(p: EqPreset): OfflinePreset {
  const bands: EqBands8 = [
    Math.round(p.bands[0] ?? 0),
    Math.round(p.bands[1] ?? 0),
    Math.round(p.bands[2] ?? 0),
    Math.round(p.bands[3] ?? 0),
    Math.round(p.bands[4] ?? 0),
    Math.round(p.bands[5] ?? 0),
    Math.round(p.bands[6] ?? 0),
    Math.round(p.bands[7] ?? 0),
  ];
  return {
    id: p.id,
    label: p.label,
    description: p.description,
    bands,
    isCustom: true,
    updatedAt: p.updatedAt ?? new Date(0).toISOString(),
    deletedAt: p.deletedAt ?? null,
  };
}

export function fromOfflinePreset(p: OfflinePreset): EqPreset {
  return {
    id: p.id,
    label: p.label,
    description: p.description,
    bands: [...p.bands],
    isCustom: true,
    updatedAt: p.updatedAt ?? null,
    deletedAt: p.deletedAt ?? null,
  };
}

/**
 * Conflict-safe Last-Write-Wins two-way merge keyed by `preset.id`.
 * Keeps `deletedAt` tombstones so deletions propagate instead of resurrecting.
 */
export function mergePresetsLww(
  local: readonly OfflinePreset[],
  remote: readonly OfflinePreset[],
): MergeResult {
  const byId = new Map<string, OfflinePreset>();
  const remoteMap = new Map<string, OfflinePreset>();

  for (const r of remote) {
    remoteMap.set(r.id, r);
    byId.set(r.id, r);
  }

  const toPush: OfflinePreset[] = [];
  let remoteApplied = 0;

  for (const l of local) {
    const r = remoteMap.get(l.id);
    if (!r) {
      toPush.push(l);
      byId.set(l.id, l);
      continue;
    }
    const localMs = toMs(l.updatedAt);
    const remoteMs = toMs(r.updatedAt);
    if (localMs > remoteMs) {
      toPush.push(l);
      byId.set(l.id, l);
    } else if (remoteMs > localMs) {
      remoteApplied += 1;
      byId.set(r.id, r);
    }
  }

  for (const r of remote) {
    if (!local.some((l) => l.id === r.id)) {
      remoteApplied += 1;
    }
  }

  const merged = Array.from(byId.values()).sort(
    (a, b) => toMs(b.updatedAt) - toMs(a.updatedAt),
  );

  return { merged, toPush, remoteApplied };
}

export function formatSyncStatusLabel(
  state: CloudSyncState,
  lastSyncedAt: number | null,
): string {
  switch (state) {
    case "guest":
      return "GUEST · LOCAL ONLY";
    case "syncing":
      return "SYNCING…";
    case "pending":
      return "PENDING (OFFLINE)";
    case "synced": {
      if (!lastSyncedAt) return "SYNCED";
      const diffSec = Math.floor((Date.now() - lastSyncedAt) / 1000);
      if (diffSec < 45) return "SYNCED · JUST NOW";
      return `SYNCED · ${new Date(lastSyncedAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })}`;
    }
    default:
      return "LOCAL READY";
  }
}

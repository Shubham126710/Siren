import { ancModeToCapability, getDeviceCapabilities } from "./deviceCapabilities";
import type { AncMode } from "../types/audio";

export const DUAL_CONNECTION_FACTOR = 0.92;

export function estimateListeningMinutes(
  model: string | undefined,
  batteryPercent: number,
  ancMode: AncMode,
  dualConnections = false,
): number {
  const { batteryHours } = getDeviceCapabilities(model);
  const baseHours = batteryHours[ancModeToCapability(ancMode)];
  const clamped = Math.max(0, Math.min(100, batteryPercent));
  const multiplier = dualConnections ? DUAL_CONNECTION_FACTOR : 1;
  return Math.round((clamped / 100) * baseHours * multiplier * 60);
}

export function formatMinutesAsHours(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

export function formatListeningEstimate(params: {
  model: string | undefined;
  batteryPercent: number;
  ancMode: AncMode;
  isConnected: boolean;
  charging?: boolean;
  dualConnections?: boolean;
}): string {
  if (!params.isConnected) return "—";
  if (params.charging) return "Charging";
  return formatMinutesAsHours(
    estimateListeningMinutes(
      params.model,
      params.batteryPercent,
      params.ancMode,
      params.dualConnections ?? false,
    ),
  );
}

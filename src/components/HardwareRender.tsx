import { useState } from "react";
import type { DeviceProfileId } from "../types/audio";

export interface HardwareRenderProps {
  deviceId: DeviceProfileId;
  name: string;
  formFactor?: "Over-Ear" | "Earbuds";
  src?: string;
  className?: string;
}

// Per-asset revision stamps matching public/devices/*.png mtimes to force reload on swap.
const ASSET_REV: Record<DeviceProfileId, string> = {
  "space-q45": "be607114",
  "liberty-4-nc": "f042f9c9",
  "life-q30": "f406f362",
  q20i: "3e0dc382",
  "realme-t310": "253a7e6f",
};

/**
 * Renders a crisp studio monochrome product image from /devices/<id>.png
 * floating on pure #000000, with a clean flat SVG silhouette fallback if
 * the image asset is missing or fails to load.
 */
export function HardwareRender({
  deviceId,
  name,
  formFactor = "Over-Ear",
  src,
  className = "w-full h-full",
}: HardwareRenderProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const resolvedSrc = src ?? `/devices/${deviceId}.png?v=${ASSET_REV[deviceId]}`;
  const showFallback = failedSrc === resolvedSrc;

  if (showFallback) {
    return (
      <div
        className={`flex items-center justify-center bg-black overflow-hidden ${className}`}
        aria-label={name}
      >
        <div
          key={`fallback-${deviceId}`}
          className="animate-device w-full h-full flex items-center justify-center"
        >
          {formFactor === "Earbuds" ? (
            <svg
              viewBox="0 0 240 180"
              className="w-4/5 h-4/5"
              fill="none"
              aria-hidden="true"
            >
              <rect x="64" y="96" width="112" height="58" stroke="#3f3f46" strokeWidth="1.2" />
              <path d="M64 96V64h112v32" stroke="#27272a" strokeWidth="1" />
              <circle cx="96" cy="64" r="14" stroke="#f4f4f5" strokeWidth="1.25" />
              <path d="M90 77l-3 36h8l4-36" stroke="#f4f4f5" strokeWidth="1.25" />
              <circle cx="144" cy="64" r="14" stroke="#a1a1aa" strokeWidth="1.25" />
              <path d="M150 77l3 36h-8l-4-36" stroke="#a1a1aa" strokeWidth="1.25" />
              <line x1="88" y1="126" x2="152" y2="126" stroke="#27272a" strokeWidth="1" />
            </svg>
          ) : (
            <svg
              viewBox="0 0 240 200"
              className="w-4/5 h-4/5"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M58 118V92c0-34.24 27.76-62 62-62s62 27.76 62 62v26"
                stroke="#f4f4f5"
                strokeWidth="1.35"
              />
              <path
                d="M68 114V92c0-28.72 23.28-52 52-52s52 23.28 52 52v22"
                stroke="#3f3f46"
                strokeWidth="1"
              />
              <rect x="44" y="108" width="26" height="58" stroke="#f4f4f5" strokeWidth="1.3" />
              <rect x="170" y="108" width="26" height="58" stroke="#f4f4f5" strokeWidth="1.3" />
              <line x1="57" y1="120" x2="57" y2="154" stroke="#27272a" strokeWidth="1" />
              <line x1="183" y1="120" x2="183" y2="154" stroke="#27272a" strokeWidth="1" />
            </svg>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={`flex items-center justify-center bg-black overflow-hidden ${className}`}>
      <img
        key={resolvedSrc}
        src={resolvedSrc}
        alt={name}
        draggable={false}
        onError={() => setFailedSrc(resolvedSrc)}
        className="animate-device w-full h-full object-contain select-none"
        style={{
          filter: "contrast(1.06) saturate(0.1)",
          mixBlendMode: "lighten",
        }}
      />
    </div>
  );
}

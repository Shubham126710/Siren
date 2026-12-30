import { EQ_MAX_DB, EQ_MIN_DB } from "../types/audio";

export interface CurvePoint {
  x: number;
  y: number;
}

export interface CurveGeometry {
  points: CurvePoint[];
  linePath: string;
  areaPath: string;
  zeroY: number;
}

/**
 * Generates a smooth Catmull-Rom cubic Bezier SVG path through EQ band values.
 */
export function buildEqCurveGeometry(
  bands: readonly number[],
  width: number,
  height: number,
  paddingX = 0,
  paddingY = 8,
): CurveGeometry {
  const usableWidth = Math.max(1, width - paddingX * 2);
  const usableHeight = Math.max(1, height - paddingY * 2);
  const range = EQ_MAX_DB - EQ_MIN_DB;
  const zeroY = paddingY + usableHeight / 2;

  const count = bands.length;
  const points: CurvePoint[] = bands.map((raw, index) => {
    const clamped = Math.max(EQ_MIN_DB, Math.min(EQ_MAX_DB, raw));
    const x =
      count <= 1
        ? width / 2
        : paddingX + (index / (count - 1)) * usableWidth;
    const normalized = (EQ_MAX_DB - clamped) / range; // 0 top .. 1 bottom
    const y = paddingY + normalized * usableHeight;
    return { x, y };
  });

  if (points.length === 0) {
    return { points, linePath: "", areaPath: "", zeroY };
  }

  if (points.length === 1) {
    const p = points[0];
    return {
      points,
      linePath: `M ${p.x} ${p.y}`,
      areaPath: `M ${p.x} ${zeroY} L ${p.x} ${p.y} L ${p.x} ${zeroY} Z`,
      zeroY,
    };
  }

  const tension = 0.22;
  let linePath = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) * tension;
    const cp1y = p1.y + (p2.y - p0.y) * tension;
    const cp2x = p2.x - (p3.x - p1.x) * tension;
    const cp2y = p2.y - (p3.y - p1.y) * tension;

    // Keep Bezier handles inside vertical bounds to avoid overshoot spikes
    const clampedCp1y = Math.max(paddingY - 2, Math.min(height - paddingY + 2, cp1y));
    const clampedCp2y = Math.max(paddingY - 2, Math.min(height - paddingY + 2, cp2y));

    linePath += ` C ${cp1x.toFixed(2)} ${clampedCp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${clampedCp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }

  const first = points[0];
  const last = points[points.length - 1];
  const bottomY = height;
  const areaPath = `${linePath} L ${last.x.toFixed(2)} ${bottomY.toFixed(2)} L ${first.x.toFixed(2)} ${bottomY.toFixed(2)} Z`;

  return { points, linePath, areaPath, zeroY };
}

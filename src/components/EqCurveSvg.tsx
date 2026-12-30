import { buildEqCurveGeometry } from "../lib/svgCurve";

interface EqCurveSvgProps {
  bands: readonly number[];
  width?: number;
  height?: number;
  paddingX?: number;
  paddingY?: number;
  showNodes?: boolean;
  showGrid?: boolean;
  strokeWidth?: number;
  muted?: boolean;
  className?: string;
}

/**
 * Strictly flat 2D monochrome EQ curve — zero gradients, zero glow fills.
 */
export function EqCurveSvg({
  bands,
  width = 480,
  height = 140,
  paddingX = 12,
  paddingY = 14,
  showNodes = true,
  showGrid = false,
  strokeWidth = 1.5,
  muted = false,
  className = "w-full h-full",
}: EqCurveSvgProps) {
  const { points, linePath, zeroY } = buildEqCurveGeometry(
    bands,
    width,
    height,
    paddingX,
    paddingY,
  );

  const strokeColor = muted ? "#52525b" : "#f4f4f5";

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className={className}
      aria-hidden="true"
    >
      {showGrid ? (
        <g stroke="#1c1c1f" strokeWidth="1">
          <line x1={paddingX} y1={paddingY} x2={width - paddingX} y2={paddingY} />
          <line
            x1={paddingX}
            y1={zeroY}
            x2={width - paddingX}
            y2={zeroY}
            stroke="#27272a"
          />
          <line
            x1={paddingX}
            y1={height - paddingY}
            x2={width - paddingX}
            y2={height - paddingY}
          />
        </g>
      ) : (
        <line
          x1={paddingX}
          y1={zeroY}
          x2={width - paddingX}
          y2={zeroY}
          stroke="#1c1c1f"
          strokeWidth="1"
        />
      )}

      <path
        d={linePath}
        fill="none"
        stroke={strokeColor}
        strokeWidth={strokeWidth}
        strokeLinecap="square"
        strokeLinejoin="miter"
        vectorEffect="non-scaling-stroke"
      />

      {showNodes &&
        points.map((point, idx) => (
          <rect
            key={idx}
            x={point.x - 2.5}
            y={point.y - 2.5}
            width={5}
            height={5}
            fill="#000000"
            stroke={strokeColor}
            strokeWidth={1.2}
            vectorEffect="non-scaling-stroke"
          />
        ))}
    </svg>
  );
}

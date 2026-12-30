import { useEffect, useId, useRef } from "react";
import { ART_CLASS, PROCESS_ART } from "../data/processArt";

export interface ProcessStepItem {
  id: string;
  label: string;
  title: string;
  description: string;
}

export interface ProcessStepperProps {
  steps: readonly ProcessStepItem[];
  activeIndex: number;
  onStepChange: (index: number) => void;
  drawSpeed?: number;
  compact?: boolean;
  className?: string;
}

const TOTAL_TICKS = 33;

/**
 * Flat 2D hairline-ruled SVG line-drawing stepper paired with extracted
 * PROCESS_ART schematics. Keyboard accessible (ArrowLeft / ArrowRight).
 */
export function ProcessStepper({
  steps,
  activeIndex,
  onStepChange,
  drawSpeed = 1,
  compact = false,
  className = "",
}: ProcessStepperProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const clipId = useId().replace(/:/g, "");
  const art = PROCESS_ART[activeIndex % PROCESS_ART.length];

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const paths = svg.querySelectorAll<SVGPathElement>("path.ps-l");
    paths.forEach((path, idx) => {
      try {
        const len = Math.ceil(path.getTotalLength());
        path.style.setProperty("--ps-len", `${len}`);
        path.style.animationDuration = `${(0.8 / Math.max(0.2, drawSpeed)).toFixed(2)}s`;
        path.style.animationDelay = `${Math.min(0.35, idx * 0.03).toFixed(3)}s`;
      } catch {
        // Ignore detached node errors
      }
    });
  }, [activeIndex, drawSpeed]);

  const progressRatio =
    steps.length <= 1 ? 1 : activeIndex / (steps.length - 1);

  return (
    <div className={`flex flex-col ${className}`}>
      {/* Flat hairline step selector */}
      <div
        role="tablist"
        aria-label="Onboarding steps"
        className="grid border-b border-[#1c1c1f]"
        style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") {
            e.preventDefault();
            onStepChange(Math.min(steps.length - 1, activeIndex + 1));
          } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            onStepChange(Math.max(0, activeIndex - 1));
          }
        }}
      >
        {steps.map((step, idx) => {
          const isCurrent = idx === activeIndex;
          const isDone = idx < activeIndex;
          return (
            <button
              key={step.id}
              type="button"
              role="tab"
              aria-selected={isCurrent}
              aria-current={isCurrent ? "step" : undefined}
              onClick={() => onStepChange(idx)}
              className={`relative py-2.5 pr-3 text-left transition-colors cursor-pointer ${
                isCurrent
                  ? "text-[#f4f4f5]"
                  : isDone
                    ? "text-[#a1a1aa] hover:text-[#f4f4f5]"
                    : "text-[#52525b] hover:text-[#a1a1aa]"
              }`}
            >
              <span className="font-mono text-[10px] tabular-nums mr-1.5">
                0{idx + 1}
              </span>
              <span className="text-[11.5px] font-medium">{step.label}</span>
              <span
                aria-hidden="true"
                className="absolute left-0 right-0 -bottom-px h-px transition-colors"
                style={{
                  backgroundColor: isCurrent ? "#f4f4f5" : "transparent",
                }}
              />
            </button>
          );
        })}
      </div>

      {/* Architectural monochrome tick ruler */}
      <div
        aria-hidden="true"
        className="flex items-end justify-between h-4 py-1 select-none border-b border-[#1c1c1f]"
      >
        {Array.from({ length: TOTAL_TICKS }).map((_, idx) => {
          const pos = idx / (TOTAL_TICKS - 1);
          const dist = Math.abs(pos - progressRatio);
          const height = Math.round(Math.max(3, 11 - dist * 28));
          const isPast = pos <= progressRatio + 0.01;
          return (
            <span
              key={idx}
              className="w-px transition-all duration-300"
              style={{
                height: `${height}px`,
                backgroundColor:
                  dist < 0.03 ? "#f4f4f5" : isPast ? "#71717a" : "#1c1c1f",
              }}
            />
          );
        })}
      </div>

      {/* Flat hairline SVG schematic viewport */}
      <div
        className={`relative w-full border-b border-[#1c1c1f] bg-black overflow-hidden ${
          compact ? "h-[112px]" : "h-[144px]"
        }`}
      >
        <svg
          key={activeIndex}
          ref={svgRef}
          viewBox="0 0 616 400"
          className="w-full h-full"
          aria-hidden="true"
        >
          <defs>
            <clipPath id={clipId}>
              <rect x="0" y="0" width="616" height="400" />
            </clipPath>
          </defs>
          <g clipPath={`url(#${clipId})`}>
            {art.p.map(([kind, , d], idx) => (
              <path
                key={idx}
                d={d}
                className={`${ART_CLASS[kind]} ${kind === "l" ? "ps-draw-active" : ""}`}
              />
            ))}
            {art.t.map(([text, x, y, anchor], idx) => (
              <text
                key={idx}
                x={x}
                y={y}
                textAnchor={anchor}
                className="fill-[#71717a] text-[10px] font-mono tracking-[0.06em]"
              >
                {text}
              </text>
            ))}
          </g>
        </svg>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { hapticLevelChange } from "../lib/haptics";
import {
  getSystemVolume,
  setSystemVolume,
  toggleSystemMute,
  type SystemVolumeState,
} from "../lib/systemVolume";
import { uiAudio } from "../lib/uiAudio";

const POLL_MS = 1500;
const DRAG_COOLDOWN_MS = 450;

export interface VolumeTickBarProps {
  ticks?: number;
}

/**
 * Interactive segmented vertical tick-bar OS output volume control matching
 * `TickBatteryMeter` geometry pixel-for-pixel.
 * Supports click/drag scrubbing, scroll wheel nudges (±2%), mute toggle, and
 * lightweight external volume key sync (F10/F11/F12) without fighting drags.
 */
export function VolumeTickBar({ ticks = 28 }: VolumeTickBarProps) {
  const [state, setState] = useState<SystemVolumeState>({
    volume: 0,
    muted: false,
    available: false,
  });
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const lastDragEndRef = useRef(0);
  const lastTickStepRef = useRef(-1);
  const lastWriteRef = useRef(0);

  const syncFromOs = useCallback(async () => {
    if (draggingRef.current) return;
    if (Date.now() - lastDragEndRef.current < DRAG_COOLDOWN_MS) return;
    const next = await getSystemVolume();
    if (draggingRef.current) return;
    if (Date.now() - lastDragEndRef.current < DRAG_COOLDOWN_MS) return;
    setState(next);
  }, []);

  useEffect(() => {
    void syncFromOs();
    const timer = window.setInterval(() => {
      if (!document.hidden) void syncFromOs();
    }, POLL_MS);
    const onFocus = () => void syncFromOs();
    const onMuteEvent = () => {
      void syncFromOs();
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("siren:volume-changed", onMuteEvent);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("siren:volume-changed", onMuteEvent);
    };
  }, [syncFromOs]);

  const applyVolume = useCallback((nextPercent: number, feedback = true) => {
    const clamped = Math.max(0, Math.min(100, Math.round(nextPercent)));
    setState((prev) => ({
      ...prev,
      volume: clamped,
      muted: clamped > 0 ? false : prev.muted,
    }));

    if (feedback) {
      const step = Math.round(clamped / 4);
      if (step !== lastTickStepRef.current) {
        lastTickStepRef.current = step;
        uiAudio.playTick();
        if (clamped === 0 || clamped === 100) {
          hapticLevelChange();
        }
      }
    }

    const now = performance.now();
    if (now - lastWriteRef.current >= 28 || clamped === 0 || clamped === 100) {
      lastWriteRef.current = now;
      void setSystemVolume(clamped).catch(() => {
        void syncFromOs();
      });
    }
  }, [syncFromOs]);

  const percentFromClientX = useCallback((clientX: number): number => {
    const el = trackRef.current;
    if (!el) return state.volume;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return state.volume;
    const ratio = (clientX - rect.left) / rect.width;
    return Math.max(0, Math.min(100, Math.round(ratio * 100)));
  }, [state.volume]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!state.available || e.button !== 0) return;
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    applyVolume(percentFromClientX(e.clientX), true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || !state.available) return;
    applyVolume(percentFromClientX(e.clientX), true);
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    lastDragEndRef.current = Date.now();
    const finalVal = percentFromClientX(e.clientX);
    void setSystemVolume(finalVal)
      .then((res) => setState(res))
      .catch(() => void syncFromOs());
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer already released
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!state.available) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 2 : -2;
    const next = Math.max(0, Math.min(100, state.volume + delta));
    lastDragEndRef.current = Date.now();
    applyVolume(next, true);
  };

  const handleMuteToggle = () => {
    if (!state.available) return;
    hapticLevelChange();
    uiAudio.playToggle(state.muted);
    lastDragEndRef.current = Date.now();
    void toggleSystemMute()
      .then((res) => setState(res))
      .catch(() => void syncFromOs());
  };

  const filledCount = state.available
    ? Math.round((state.volume / 100) * ticks)
    : 0;
  const mutedVisual = !state.available || state.muted;

  return (
    <div
      className={`py-3.5 flex items-center justify-between gap-6 ${
        state.available ? "" : "opacity-50"
      }`}
    >
      <span className="w-28 shrink-0 font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#71717a]">
        Volume
      </span>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={state.available ? 0 : -1}
        aria-label="System output volume"
        aria-disabled={!state.available}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={state.available ? state.volume : 0}
        aria-valuetext={
          !state.available
            ? "Unavailable"
            : state.muted
              ? "Muted"
              : `${state.volume}%`
        }
        data-fx="custom"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onWheel={handleWheel}
        onKeyDown={(e) => {
          if (!state.available) return;
          if (e.key === "ArrowRight" || e.key === "ArrowUp") {
            e.preventDefault();
            applyVolume(state.volume + 5, true);
          } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
            e.preventDefault();
            applyVolume(state.volume - 5, true);
          } else if (e.key.toLowerCase() === "m") {
            e.preventDefault();
            handleMuteToggle();
          }
        }}
        className={`flex-1 flex items-center justify-between gap-[3px] h-4 select-none touch-none focus:outline-none ${
          state.available ? "cursor-ew-resize" : "cursor-not-allowed"
        }`}
      >
        {Array.from({ length: ticks }).map((_, idx) => {
          const isFilled = idx < filledCount;
          return (
            <span
              key={idx}
              className="w-[2px] h-full shrink-0 transition-colors duration-100 ease-out pointer-events-none"
              style={{
                backgroundColor: isFilled
                  ? mutedVisual
                    ? "#52525b"
                    : "#ffffff"
                  : "#1f1f22",
              }}
            />
          );
        })}
      </div>

      <div className="w-32 shrink-0 text-right font-mono tabular-nums flex items-center justify-end gap-2">
        <button
          type="button"
          data-fx="custom"
          disabled={!state.available}
          onClick={handleMuteToggle}
          title={
            !state.available
              ? "OS volume control unavailable"
              : state.muted
                ? "Unmute (M / ⌘M)"
                : "Mute (M / ⌘M)"
          }
          aria-label={state.muted ? "Unmute system audio" : "Mute system audio"}
          className="inline-flex items-center gap-1.5 text-[#a1a1aa] hover:text-[#f4f4f5] transition-colors cursor-pointer disabled:cursor-not-allowed"
        >
          <span
            className={`text-[13px] ${
              !state.available
                ? "text-[#52525b]"
                : state.muted
                  ? "text-[#71717a]"
                  : "text-[#f4f4f5]"
            }`}
          >
            {!state.available ? "—" : state.muted ? "MUTED" : `${state.volume}%`}
          </span>
          {state.muted ? (
            <VolumeX className="w-3.5 h-3.5 text-[#71717a]" strokeWidth={1.6} />
          ) : (
            <Volume2 className="w-3.5 h-3.5 text-[#71717a]" strokeWidth={1.6} />
          )}
        </button>
      </div>
    </div>
  );
}

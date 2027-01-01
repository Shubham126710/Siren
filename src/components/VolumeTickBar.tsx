import { useCallback, useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { hapticAlignment, hapticLevelChange } from "../lib/haptics";
import {
  getSystemVolume,
  setSystemVolume,
  toggleSystemMute,
  type SystemVolumeState,
} from "../lib/systemVolume";
import { uiAudio } from "../lib/uiAudio";

const POLL_MS = 1800;
const DRAG_COOLDOWN_MS = 320;
const WRITE_THROTTLE_MS = 33;
const DETENT_MIN_DELTA = 3;
const DETENT_MIN_GAP_MS = 34;

export interface VolumeTickBarProps {
  ticks?: number;
}

/**
 * Interactive segmented vertical tick-bar OS output volume control matching
 * `TickBatteryMeter` geometry pixel-for-pixel.
 *
 * Performance & feel:
 * - Zero CSS lag during drags; tick heights & fills update instantaneously.
 * - Single-flight coalesced IPC queue: at most ONE CoreAudio write is ever in
 *   flight, dropping stale intermediate values so dragging never lags on BT.
 * - Tactile detent ticks + subtle leading-edge tick pop on every bar crossing.
 */
export function VolumeTickBar({ ticks = 28 }: VolumeTickBarProps) {
  const [state, setState] = useState<SystemVolumeState>({
    volume: 0,
    muted: false,
    available: false,
  });
  const [isDragging, setIsDragging] = useState(false);
  const [hoverTick, setHoverTick] = useState<number | null>(null);

  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const rectRef = useRef<DOMRect | null>(null);
  const lastDragEndRef = useRef(0);
  const lastTickPercentRef = useRef(-10);
  const lastDetentAtRef = useRef(0);
  const lastWriteStartRef = useRef(0);
  const throttleTimerRef = useRef<number | null>(null);

  // Single-flight coalesced CoreAudio write queue (drops stale intermediate moves).
  const inFlightWriteRef = useRef(false);
  const queuedVolumeRef = useRef<number | null>(null);

  const flushWriteQueue = useCallback(() => {
    if (inFlightWriteRef.current) return;
    const next = queuedVolumeRef.current;
    if (next === null) return;

    const elapsed = performance.now() - lastWriteStartRef.current;
    if (elapsed < WRITE_THROTTLE_MS && next !== 0 && next !== 100) {
      if (throttleTimerRef.current === null) {
        throttleTimerRef.current = window.setTimeout(() => {
          throttleTimerRef.current = null;
          flushWriteQueue();
        }, Math.max(4, WRITE_THROTTLE_MS - elapsed));
      }
      return;
    }

    queuedVolumeRef.current = null;
    inFlightWriteRef.current = true;
    lastWriteStartRef.current = performance.now();

    void setSystemVolume(next)
      .catch(() => {
        // Ignore transient write errors while dragging; final sync reconciles.
      })
      .finally(() => {
        inFlightWriteRef.current = false;
        if (queuedVolumeRef.current !== null) {
          flushWriteQueue();
        }
      });
  }, []);

  useEffect(() => {
    return () => {
      if (throttleTimerRef.current !== null) {
        window.clearTimeout(throttleTimerRef.current);
      }
    };
  }, []);

  const enqueueVolumeWrite = useCallback(
    (percent: number) => {
      queuedVolumeRef.current = Math.max(0, Math.min(100, Math.round(percent)));
      flushWriteQueue();
    },
    [flushWriteQueue],
  );

  const syncFromOs = useCallback(async () => {
    if (draggingRef.current || inFlightWriteRef.current) return;
    if (Date.now() - lastDragEndRef.current < DRAG_COOLDOWN_MS) return;
    const next = await getSystemVolume();
    if (draggingRef.current || inFlightWriteRef.current) return;
    if (Date.now() - lastDragEndRef.current < DRAG_COOLDOWN_MS) return;
    setState((prev) =>
      prev.volume === next.volume &&
      prev.muted === next.muted &&
      prev.available === next.available
        ? prev
        : next,
    );
  }, []);

  useEffect(() => {
    void syncFromOs();
    const timer = window.setInterval(() => {
      if (!document.hidden) void syncFromOs();
    }, POLL_MS);
    const onFocus = () => void syncFromOs();
    const onMuteEvent = () => {
      lastDragEndRef.current = 0;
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

  const applyVolume = useCallback(
    (nextPercent: number, feedback = true) => {
      const clamped = Math.max(0, Math.min(100, Math.round(nextPercent)));
      setState((prev) => ({
        ...prev,
        volume: clamped,
        muted: clamped > 0 ? false : prev.muted,
      }));

      if (feedback) {
        if (Math.abs(clamped - lastTickPercentRef.current) >= DETENT_MIN_DELTA || clamped === 0 || clamped === 100) {
          const now = performance.now();
          if (now - lastDetentAtRef.current >= DETENT_MIN_GAP_MS) {
            lastTickPercentRef.current = clamped;
            lastDetentAtRef.current = now;
            uiAudio.playTick();
            if (clamped === 0 || clamped === 100) {
              hapticLevelChange();
            } else {
              hapticAlignment();
            }
          }
        }
      }

      enqueueVolumeWrite(clamped);
    },
    [enqueueVolumeWrite],
  );

  const percentFromClientX = useCallback((clientX: number): number => {
    const rect = rectRef.current ?? trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return state.volume;
    const ratio = (clientX - rect.left) / rect.width;
    return Math.max(0, Math.min(100, Math.round(ratio * 100)));
  }, [state.volume]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!state.available || e.button !== 0) return;
    rectRef.current = e.currentTarget.getBoundingClientRect();
    draggingRef.current = true;
    setIsDragging(true);
    lastTickPercentRef.current = -10;
    uiAudio.unlock();
    e.currentTarget.setPointerCapture(e.pointerId);
    const val = percentFromClientX(e.clientX);
    setHoverTick(Math.round((val / 100) * (ticks - 1)));
    applyVolume(val, true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!state.available) return;
    const val = percentFromClientX(e.clientX);
    setHoverTick(Math.round((val / 100) * (ticks - 1)));
    if (!draggingRef.current) return;
    applyVolume(val, true);
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setIsDragging(false);
    rectRef.current = null;
    lastDragEndRef.current = Date.now();
    const finalVal = percentFromClientX(e.clientX);
    enqueueVolumeWrite(finalVal);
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
    const nextMuted = !state.muted;
    hapticLevelChange();
    uiAudio.playToggle(!nextMuted);
    lastDragEndRef.current = Date.now();
    // Optimistic instant visual toggle before IPC resolves.
    setState((prev) => ({ ...prev, muted: nextMuted }));
    void toggleSystemMute()
      .then((res) => setState(res))
      .catch(() => void syncFromOs());
  };

  const filledCount = state.available
    ? Math.round((state.volume / 100) * ticks)
    : 0;
  const mutedVisual = !state.available || state.muted;
  const activeEdgeIdx = Math.max(0, filledCount - 1);

  return (
    <div
      className={`py-2.5 flex items-center justify-between gap-6 ${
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
        onPointerLeave={() => {
          if (!draggingRef.current) setHoverTick(null);
        }}
        onWheel={handleWheel}
        onKeyDown={(e) => {
          if (!state.available) return;
          if (e.key === "ArrowRight" || e.key === "ArrowUp") {
            e.preventDefault();
            lastDragEndRef.current = Date.now();
            applyVolume(state.volume + 5, true);
          } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
            e.preventDefault();
            lastDragEndRef.current = Date.now();
            applyVolume(state.volume - 5, true);
          } else if (e.key.toLowerCase() === "m") {
            e.preventDefault();
            handleMuteToggle();
          }
        }}
        className={`flex-1 flex items-center justify-between gap-[3px] h-5 select-none touch-none focus:outline-none ${
          state.available
            ? isDragging
              ? "cursor-grabbing"
              : "cursor-ew-resize"
            : "cursor-not-allowed"
        }`}
      >
        {Array.from({ length: ticks }).map((_, idx) => {
          const isFilled = idx < filledCount;
          const isEdge = isDragging && idx === activeEdgeIdx;
          const isHoverNear =
            !isDragging &&
            hoverTick !== null &&
            Math.abs(idx - hoverTick) === 0;
          const heightPx = isEdge ? 20 : isHoverNear ? 18 : 16;

          return (
            <span
              key={idx}
              className="w-[2px] shrink-0 pointer-events-none"
              style={{
                height: `${heightPx}px`,
                backgroundColor: isFilled
                  ? mutedVisual
                    ? "#52525b"
                    : "#ffffff"
                  : isHoverNear
                    ? "#3f3f46"
                    : "#1f1f22",
                transition: isDragging ? "none" : "height 90ms ease-out, background-color 80ms ease-out",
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

export interface TickBatteryMeterProps {
  label: string;
  percent: number;
  estimate?: string;
  ticks?: number;
  muted?: boolean;
  /** Highlight meter in restrained amber for low-battery warnings. */
  alert?: boolean;
  /** Change this key (e.g. deviceId + connection state) to replay sequential fill. */
  sequenceKey?: string;
}

/**
 * Sharp, blocky 1px-2px vertical tick-bar meter with sequential left-to-right
 * mechanical detent stagger (13ms per tick) on connect / device switch.
 */
export function TickBatteryMeter({
  label,
  percent,
  estimate,
  ticks = 28,
  muted = false,
  alert = false,
  sequenceKey,
}: TickBatteryMeterProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const filledCount = Math.round((clamped / 100) * ticks);

  return (
    <div className="py-3.5 flex items-center justify-between gap-6">
      <span className="w-28 shrink-0 font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#71717a]">
        {label}
      </span>

      <div
        key={sequenceKey}
        role="meter"
        aria-label={`${label} level`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clamped}
        className="flex-1 flex items-center justify-between gap-[3px] h-4"
      >
        {Array.from({ length: ticks }).map((_, idx) => {
          const isFilled = idx < filledCount;
          return (
            <span
              key={idx}
              className={`w-[2px] h-full shrink-0 transition-colors duration-300 ease-out ${
                isFilled && !muted ? "animate-tick" : ""
              }`}
              style={{
                backgroundColor: isFilled
                  ? muted
                    ? "#52525b"
                    : alert
                      ? "#f59e0b"
                      : "#ffffff"
                  : "#1f1f22",
                animationDelay: isFilled && !muted ? `${idx * 12}ms` : undefined,
              }}
            />
          );
        })}
      </div>

      <div className="w-32 shrink-0 text-right font-mono tabular-nums flex items-baseline justify-end gap-2.5">
        <span
          className={`text-[13px] ${
            muted ? "text-[#52525b]" : alert ? "text-[#fbbf24]" : "text-[#f4f4f5]"
          }`}
        >
          {clamped}%
        </span>
        {estimate && (
          <span className="text-[10.5px] text-[#52525b]">{estimate}</span>
        )}
      </div>
    </div>
  );
}

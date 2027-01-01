import { useState } from "react";
import { useApp } from "../../context/AppContext";
import {
  checkRfcommContention,
  isTauriRuntime,
  probeRealmeCh6,
  type Opov1ProbeReport,
  type RfcommContentionReport,
} from "../../lib/audioBridge";
import { getDeviceCapabilities, supportsMutatingControls } from "../../lib/deviceCapabilities";

/**
 * Dedicated Diagnostics tab holding adapter telemetry, codec state, and
 * live IPC run log (moved out of Overview so the main hero stays uncluttered).
 */
export function DiagnosticsTab() {
  const {
    device,
    telemetryCodec,
    telemetryStale,
    lastOpov1Error,
    forceReopenCh6,
    isReopeningCh6,
    ancMode,
    eqBands,
    runLog,
    passiveTrace,
    usageStats,
    refreshPassiveTrace,
    togglePassiveTrace,
    experimentalWrites,
    toggleExperimentalWrites,
    clearRunLog,
    syncAll,
    webglPaused,
    showParticleStage,
  } = useApp();

  const isTauri = isTauriRuntime();
  const isConnected = device?.isConnected ?? false;
  const caps = getDeviceCapabilities(device?.model);
  const canMutate = supportsMutatingControls(caps.supportStatus);
  const channelMatch = telemetryCodec.match(/ch\.(\d+)/i);
  const isOpov1 = telemetryCodec.toLowerCase().includes("opov1");
  const isReadOnlyProbe =
    caps.supportStatus === "probe_only" ||
    telemetryCodec.toLowerCase().includes("probe");
  const [probeReport, setProbeReport] = useState<Opov1ProbeReport | null>(null);
  const [probeBusy, setProbeBusy] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [contentionReport, setContentionReport] =
    useState<RfcommContentionReport | null>(null);
  const [contentionBusy, setContentionBusy] = useState(false);
  const [traceDrawerOpen, setTraceDrawerOpen] = useState(false);

  const redactSensitive = (text: string) =>
    text.replace(/00\s*b5\s*50\s*a0\s*69/gi, "[REDACTED_AUTH]");

  const handleCheckContention = async () => {
    setContentionBusy(true);
    try {
      const report = await checkRfcommContention(
        passiveTrace?.deviceAddress ?? null,
      );
      setContentionReport(report);
    } finally {
      setContentionBusy(false);
    }
  };

  const handleRunCh6Probe = async () => {
    setProbeBusy(true);
    setProbeError(null);
    try {
      const report = await probeRealmeCh6();
      setProbeReport(report);
      void refreshPassiveTrace();
    } catch (err) {
      setProbeError(typeof err === "string" ? err : err instanceof Error ? err.message : "Probe failed");
    } finally {
      setProbeBusy(false);
    }
  };
  const adapterLabel = isTauri
    ? isOpov1 && isConnected
      ? "IOBluetooth OPOv1 (ch.6)"
      : isReadOnlyProbe
        ? "macOS pmset · Read-only probe"
        : channelMatch && isConnected
          ? `IOBluetooth RFCOMM (ch.${channelMatch[1]})`
          : "IOBluetooth (idle)"
    : "Browser Preview";
  const codecLabel = isTauri
    ? telemetryCodec || "Not reported"
    : "Browser Preview";

  return (
    <div className="min-h-full flex flex-col bg-black">
      <div className="px-6 py-4 border-b border-[#1c1c1f] flex items-center justify-between gap-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a]">
            Adapter Telemetry & IPC Trace
          </p>
          <h2 className="mt-1 text-[20px] font-medium tracking-[-0.025em] text-[#f4f4f5]">
            Diagnostics
          </h2>
        </div>

        <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            void syncAll();
            void refreshPassiveTrace();
          }}
          className="h-8 px-3 border border-[#1c1c1f] hover:border-[#f4f4f5] font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#f4f4f5] cursor-pointer"
        >
          Sync State
        </button>
          {runLog.length > 0 && (
            <button
              type="button"
              onClick={clearRunLog}
              className="h-8 px-3 border border-[#1c1c1f] hover:border-[#52525b] font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#71717a] hover:text-[#f4f4f5] cursor-pointer"
            >
              Clear Log
            </button>
          )}
        </div>
      </div>

      {/* Adapter & transport ledger */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-[#1c1c1f] border-b border-[#1c1c1f]">
        <Cell label="ADAPTER" value={adapterLabel} />
        <Cell
          label="LINK"
          value={isConnected ? "CONNECTED" : "OFFLINE"}
        />
        <Cell
          label="MODEL / FW"
          value={
            device
              ? `${device.model} · ${device.firmware && device.firmware !== "—" ? device.firmware : "Not reported"}`
              : "—"
          }
        />
        <Cell label="CODEC / LINK" value={codecLabel} />
        <Cell
          label="ANC MODE"
          value={!isConnected ? "—" : canMutate ? ancMode : "Not reported"}
        />
        <Cell
          label="EQ VECTOR"
          value={!isConnected ? "—" : canMutate ? `[${eqBands.join(",")}]` : "Not reported"}
        />
        <Cell
          label="WEBGL STAGE"
          value={showParticleStage ? (webglPaused ? "PAUSED" : "READY") : "HIDDEN"}
        />
        <Cell label="EVENTS" value={String(runLog.length).padStart(2, "0")} />
      </div>

      {/* Opt-in passive read-only frame tracer (`SIREN_BT_TRACE=1` or UI toggle) */}
      {passiveTrace?.enabled ? (
        <section className="border-b border-[#1c1c1f] bg-black">
          <div className="px-6 py-2.5 border-b border-[#1c1c1f] flex items-center justify-between gap-4 flex-wrap font-mono text-[10px] uppercase tracking-[0.1em]">
            <span className="text-[#f4f4f5] inline-flex items-center gap-2">
              <span className="w-1.5 h-1.5 bg-[#f4f4f5]" />
              {experimentalWrites ? "Frame Trace (Exp ch.6 Unlocked)" : "Passive Frame Trace (Zero Writes)"}
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[#71717a] tabular-nums mr-1">
                {String(passiveTrace.events.length).padStart(2, "0")} EVENTS
              </span>
              {isReadOnlyProbe && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={experimentalWrites}
                  onClick={() => void toggleExperimentalWrites()}
                  className={`h-6 px-2.5 border text-[9.5px] uppercase tracking-[0.08em] cursor-pointer ${
                    experimentalWrites
                      ? "border-[#fbbf24] text-[#fbbf24] bg-[#0a0702]"
                      : "border-[#27272a] hover:border-[#f4f4f5] text-[#a1a1aa] hover:text-[#f4f4f5]"
                  }`}
                >
                  {experimentalWrites ? "Exp ch.6 ON" : "Unlock Exp ch.6"}
                </button>
              )}
              {isReadOnlyProbe && experimentalWrites && (
                <button
                  type="button"
                  disabled={probeBusy}
                  onClick={() => void handleRunCh6Probe()}
                  className="h-6 px-2.5 border border-[#f4f4f5] text-[#f4f4f5] hover:bg-[#f4f4f5] hover:text-black text-[9.5px] uppercase tracking-[0.08em] cursor-pointer disabled:opacity-40"
                >
                  {probeBusy ? "Probing…" : "Test ch.6 Handshake"}
                </button>
              )}
              <button
                type="button"
                role="switch"
                aria-checked="true"
                onClick={() => void togglePassiveTrace(false)}
                className="h-6 px-2.5 border border-[#f4f4f5] bg-[#f4f4f5] text-black text-[9.5px] uppercase tracking-[0.08em] cursor-pointer"
              >
                Trace On
              </button>
            </div>
          </div>

          {(probeReport || probeError) && (
            <div className="px-6 py-2 border-b border-[#1c1c1f] bg-[#070708] font-mono text-[10px] text-[#d4d4d8]">
              {probeError ? (
                <span className="text-[#f87171]">ch.6 probe error: {probeError}</span>
              ) : (
                probeReport?.summary
              )}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-[#1c1c1f] border-b border-[#1c1c1f]">
            <div className="bg-black px-5 py-3 min-w-0">
              <div className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-[#52525b]">
                CH.{passiveTrace.fastPairChannel} FAST PAIR · {passiveTrace.fastPairUuid}
              </div>
              <div className="mt-1 font-mono text-[11px] text-[#f4f4f5] truncate">
                {passiveTrace.fastPairStatus}
              </div>
            </div>
            <div className="bg-black px-5 py-3 min-w-0">
              <div className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-[#52525b]">
                CH.{passiveTrace.vendorChannel} VENDOR SPP · {passiveTrace.vendorUuid}
              </div>
              <div className="mt-1 font-mono text-[11px] text-[#a1a1aa] truncate">
                {passiveTrace.vendorStatus}
              </div>
            </div>
          </div>

          {passiveTrace.events.length === 0 ? (
            <div className="px-6 py-4 font-mono text-[10.5px] text-[#52525b]">
              Waiting for unsolicited passive RX bytes on ch.{passiveTrace.fastPairChannel}…
            </div>
          ) : (
            <div className="max-h-[180px] overflow-y-auto siren-scroll divide-y divide-[#141417]">
              {passiveTrace.events.map((ev, idx) => (
                <div
                  key={`${ev.timestampMs}-${idx}`}
                  className="px-6 py-2 grid grid-cols-12 items-center gap-3 font-mono text-[10.5px]"
                >
                  <span className="col-span-2 text-[#f4f4f5] tabular-nums">
                    {ev.direction} · ch.{ev.channel}
                  </span>
                  <span className="col-span-4 text-[#a1a1aa] truncate">
                    {ev.summary}
                  </span>
                  <span className="col-span-6 text-[#71717a] truncate tabular-nums">
                    {ev.hex || ev.uuid}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : (
        isReadOnlyProbe && (
          <>
          <div className="px-6 py-2.5 border-b border-[#1c1c1f] bg-[#050506] font-mono text-[10px] text-[#71717a] flex items-center justify-between gap-4 flex-wrap">
            <span className="truncate">
              Passive Fast Pair ch.5 trace off (ch.6 {experimentalWrites ? "experimental unlocked" : "write-gated"}).
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                role="switch"
                aria-checked={experimentalWrites}
                onClick={() => void toggleExperimentalWrites()}
                className={`h-6 px-2.5 border text-[9.5px] uppercase tracking-[0.08em] cursor-pointer ${
                  experimentalWrites
                    ? "border-[#fbbf24] text-[#fbbf24] bg-[#0a0702]"
                    : "border-[#27272a] hover:border-[#f4f4f5] text-[#a1a1aa] hover:text-[#f4f4f5]"
                }`}
              >
                {experimentalWrites ? "Exp ch.6 ON" : "Unlock Exp ch.6"}
              </button>
              {experimentalWrites && (
                <button
                  type="button"
                  disabled={probeBusy}
                  onClick={() => void handleRunCh6Probe()}
                  className="h-6 px-2.5 border border-[#f4f4f5] text-[#f4f4f5] hover:bg-[#f4f4f5] hover:text-black text-[9.5px] uppercase tracking-[0.08em] cursor-pointer disabled:opacity-40"
                >
                  {probeBusy ? "Probing…" : "Test ch.6 Handshake"}
                </button>
              )}
              <button
                type="button"
                role="switch"
                aria-checked="false"
                onClick={() => void togglePassiveTrace(true)}
                className="h-6 px-2.5 border border-[#27272a] hover:border-[#f4f4f5] text-[#d4d4d8] hover:text-[#f4f4f5] text-[9.5px] uppercase tracking-[0.08em] cursor-pointer"
              >
                Enable Trace
              </button>
            </div>
          </div>
          {(probeReport || probeError) && (
            <div className="px-6 py-2 border-b border-[#1c1c1f] bg-[#070708] font-mono text-[10px] text-[#d4d4d8]">
              {probeError ? (
                <span className="text-[#f87171]">ch.6 probe error: {probeError}</span>
              ) : (
                probeReport?.summary
              )}
            </div>
          )}
          </>
        )
      )}

      {/* ch.6 Recovery & Contention Check (realme OPOv1) */}
      {isReadOnlyProbe && (
        <section className="border-b border-[#1c1c1f] bg-[#050506]">
          <div className="px-6 py-2.5 border-b border-[#1c1c1f] flex items-center justify-between gap-4 flex-wrap font-mono text-[10px] uppercase tracking-[0.1em]">
            <span className="text-[#f4f4f5] inline-flex items-center gap-2">
              <span
                className="w-1.5 h-1.5"
                style={{
                  backgroundColor: lastOpov1Error
                    ? "#fbbf24"
                    : isOpov1 && !telemetryStale
                      ? "#f4f4f5"
                      : "#52525b",
                }}
              />
              ch.6 Recovery & Contention Check
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={isReopeningCh6}
                title={lastOpov1Error ?? "Refresh SDP record and reopen OPOv1 ch.6"}
                onClick={() => void forceReopenCh6()}
                className="h-6 px-2.5 border border-[#3f2a0f] bg-[#0a0702] text-[#fbbf24] hover:border-[#fbbf24] text-[9.5px] uppercase tracking-[0.08em] cursor-pointer disabled:opacity-40"
              >
                {isReopeningCh6 ? "Reopening…" : "Force Re-SDP / Reopen"}
              </button>
              <button
                type="button"
                disabled={contentionBusy}
                onClick={() => void handleCheckContention()}
                className="h-6 px-2.5 border border-[#27272a] hover:border-[#f4f4f5] text-[#d4d4d8] hover:text-[#f4f4f5] text-[9.5px] uppercase tracking-[0.08em] cursor-pointer disabled:opacity-40"
              >
                {contentionBusy ? "Checking…" : "Check Contention"}
              </button>
            </div>
          </div>

          {lastOpov1Error && (
            <div className="px-6 py-2 border-b border-[#1c1c1f] bg-[#0a0702] font-mono text-[10px] text-[#fbbf24]">
              Last IOBluetooth error: {lastOpov1Error}
            </div>
          )}

          {contentionReport ? (
            <div className="px-6 py-3 space-y-2 font-mono text-[10px]">
              <div className="text-[#d4d4d8]">
                <span className="text-[#52525b] uppercase tracking-[0.08em]">OS Link: </span>
                {contentionReport.bluetoothLinkSummary}
              </div>
              <div className="text-[#a1a1aa]">
                <span className="text-[#52525b] uppercase tracking-[0.08em]">Processes: </span>
                {contentionReport.lingeringProcesses.length > 0
                  ? contentionReport.lingeringProcesses.join(" · ")
                  : "None detected"}
              </div>
              <div className="text-[#71717a] leading-relaxed">
                {contentionReport.recoveryHint}
              </div>
              <div className="text-[#52525b]">
                Terminal check:{" "}
                <code className="text-[#d4d4d8]">
                  pgrep -lf &quot;siren|opov1|t310&quot;
                </code>
              </div>
            </div>
          ) : (
            <div className="px-6 py-2.5 font-mono text-[10px] text-[#71717a] leading-relaxed">
              If <code className="text-[#d4d4d8]">ch.6</code> fails with{" "}
              <code className="text-[#d4d4d8]">0xe00002bc</code> or{" "}
              <code className="text-[#d4d4d8]">0xe00002d6</code>, check lingering{" "}
              <code className="text-[#d4d4d8]">siren</code>/<code className="text-[#d4d4d8]">opov1</code>{" "}
              processes, disconnect multipoint peers (<span className="text-[#a1a1aa]">realme GT 6T</span>,{" "}
              <span className="text-[#a1a1aa]">Shyama&apos;s F36</span>), or Forget &amp; Re-pair in macOS Bluetooth Settings.
            </div>
          )}
        </section>
      )}

      {/* Local-only, hard-capped 7-day Usage Stats */}
      <section className="border-b border-[#1c1c1f] bg-black px-6 py-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.1em]">
          <span className="text-[#f4f4f5]">Usage Stats (Local · 7-Day Cap)</span>
          <span className="text-[#52525b] tabular-nums">
            Sessions: {usageStats?.sessionCount ?? 0} · Drain Samples:{" "}
            {usageStats?.drainSamples.length ?? 0}/48
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-7 flex items-end gap-2 h-16 border border-[#1c1c1f] bg-[#050506] px-3 py-2">
            {(usageStats?.days?.length ?? 0) === 0 ? (
              <span className="font-mono text-[10px] text-[#52525b] self-center">
                No local listening sessions recorded yet.
              </span>
            ) : (
              (() => {
                const days = usageStats!.days.slice(-7);
                const max = Math.max(1, ...days.map((d) => Math.max(d.listeningMinutes, d.sessions)));
                return days.map((d) => {
                  const val = Math.max(d.listeningMinutes, d.sessions);
                  const hPct = Math.max(12, Math.round((val / max) * 100));
                  return (
                    <div key={d.date} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                      <div
                        className="w-full max-w-[26px] bg-[#f4f4f5]/85"
                        style={{ height: `${hPct}%` }}
                        title={`${d.date}: ${d.sessions} session(s), ${d.listeningMinutes}m`}
                      />
                      <span className="font-mono text-[8px] text-[#52525b] tabular-nums">
                        {d.date.slice(5)}
                      </span>
                    </div>
                  );
                });
              })()
            )}
          </div>

          <div className="md:col-span-5 grid grid-cols-2 gap-px bg-[#1c1c1f] border border-[#1c1c1f] font-mono text-[9.5px]">
            <div className="bg-black px-3 py-2">
              <div className="text-[#52525b] uppercase tracking-[0.08em]">Last Connect</div>
              <div className="mt-1 text-[#f4f4f5] tabular-nums truncate">
                {usageStats?.lastConnectAt
                  ? new Date(usageStats.lastConnectAt).toLocaleString()
                  : "—"}
              </div>
            </div>
            <div className="bg-black px-3 py-2">
              <div className="text-[#52525b] uppercase tracking-[0.08em]">Last Disconnect</div>
              <div className="mt-1 text-[#a1a1aa] tabular-nums truncate">
                {usageStats?.lastDisconnectAt
                  ? new Date(usageStats.lastDisconnectAt).toLocaleString()
                  : "—"}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Collapsed Protocol / Hex Trace Drawer (token-redacted) */}
      <section className="border-b border-[#1c1c1f] bg-[#050506]">
        <button
          type="button"
          onClick={() => setTraceDrawerOpen((open) => !open)}
          className="w-full px-6 py-2.5 flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.1em] text-[#a1a1aa] hover:text-[#f4f4f5] cursor-pointer"
        >
          <span>
            Protocol / Hex Trace Drawer (Redacted) · {passiveTrace?.events.length ?? 0} Frames
          </span>
          <span className="text-[#f4f4f5]">{traceDrawerOpen ? "Hide" : "Show"}</span>
        </button>
        {traceDrawerOpen && (
          <div className="border-t border-[#1c1c1f] max-h-[180px] overflow-y-auto siren-scroll divide-y divide-[#141417] bg-black font-mono text-[10px]">
            {(passiveTrace?.events.length ?? 0) === 0 ? (
              <div className="px-6 py-3 text-[#52525b]">
                No protocol TX/RX frames captured yet.
              </div>
            ) : (
              passiveTrace!.events.map((ev, i) => (
                <div key={`drawer-${ev.timestampMs}-${i}`} className="px-6 py-1.5 grid grid-cols-12 gap-2">
                  <span className="col-span-2 text-[#f4f4f5] tabular-nums">
                    {ev.direction} ch.{ev.channel}
                  </span>
                  <span className="col-span-4 text-[#a1a1aa] truncate">{ev.summary}</span>
                  <span className="col-span-6 text-[#71717a] truncate tabular-nums">
                    {redactSensitive(ev.hex || ev.uuid)}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </section>

      {/* Execution trace / Run Log */}
      <div className="px-6 py-3 border-b border-[#1c1c1f] flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.1em] text-[#71717a]">
        <span>Execution Trace</span>
        <span>Command · Payload · Latency · Time</span>
      </div>

      <div className="flex-1 divide-y divide-[#141417]">
        {runLog.length === 0 ? (
          <div className="px-6 py-12 font-mono text-[11px] text-[#52525b]">
            No IPC events recorded in this session yet.
          </div>
        ) : (
          runLog.map((entry) => (
            <div
              key={entry.id}
              className="px-6 py-3 grid grid-cols-12 items-center gap-3 font-mono text-[11px]"
            >
              <div className="col-span-3 flex items-center gap-2 text-[#f4f4f5] truncate">
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{
                    backgroundColor:
                      entry.status === "error" ? "#dc2626" : "#52525b",
                  }}
                />
                <span className="truncate">{entry.command}</span>
              </div>
              <div className="col-span-5 text-[#71717a] truncate">
                {entry.detail}
              </div>
              <div className="col-span-2 text-right tabular-nums text-[#a1a1aa]">
                {entry.durationMs}ms
              </div>
              <div className="col-span-2 text-right tabular-nums text-[#52525b]">
                {entry.timestamp}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-black px-5 py-4 min-w-0">
      <div className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-[#52525b]">
        {label}
      </div>
      <div className="mt-1.5 font-mono text-[12px] tabular-nums text-[#f4f4f5] truncate">
        {value}
      </div>
    </div>
  );
}

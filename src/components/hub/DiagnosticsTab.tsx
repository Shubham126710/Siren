import { useApp } from "../../context/AppContext";
import { isTauriRuntime } from "../../lib/audioBridge";
import { getDeviceCapabilities, supportsMutatingControls } from "../../lib/deviceCapabilities";

/**
 * Dedicated Diagnostics tab holding adapter telemetry, codec state, and
 * live IPC run log (moved out of Overview so the main hero stays uncluttered).
 */
export function DiagnosticsTab() {
  const {
    device,
    telemetryCodec,
    ancMode,
    eqBands,
    runLog,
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
  const isReadOnlyProbe = telemetryCodec.toLowerCase().includes("read-only probe");
  const adapterLabel = isTauri
    ? isReadOnlyProbe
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
            onClick={() => void syncAll()}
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

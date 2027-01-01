import { AnimatePresence, motion } from "motion/react";
import { Keycap, MacActionButton } from "./MacActionButton";
import { useApp, type DocsModalKind } from "../context/AppContext";
import { isTauriRuntime } from "../lib/audioBridge";
import { MODAL_SPRING } from "../lib/motion";

const TABS: readonly { id: Exclude<DocsModalKind, null>; label: string }[] = [
  { id: "shortcuts", label: "Shortcuts" },
  { id: "codec", label: "Codec Info" },
  { id: "acoustic", label: "Acoustic Ref" },
  { id: "diagnostics", label: "Diagnostics" },
];

const SHORTCUT_ROWS: readonly [string, string][] = [
  ["Devices / EQ / Isolation / Profiles / Diag", "⌘1–⌘5"],
  ["Acoustic Stage Switch (Cover / Setup)", "1–7"],
  ["Quick Command Palette", "⌘K"],
  ["Cycle ANC / Transparency / Normal", "⌘⇧A"],
  ["Bypass / Restore EQ", "⌘B"],
  ["Reset EQ to Flat", "⌘0"],
  ["Save Current EQ Preset", "⌘S"],
  ["Connect / Disconnect Headphone", "⌘N"],
  ["Toggle Particle Stage", "⌘P"],
  ["Dashboard View", "⌘D"],
  ["Compact Mini-Player", "⌘M"],
  ["Focus Stage (Fullscreen)", "⌘⌃F"],
  ["Preferences / Settings", "⌘,"],
  ["Keyboard Shortcuts", "⌘/"],
  ["Quit Siren", "⌘Q"],
  ["Forward / Confirm / Next", "⏎"],
  ["Back / Cancel / Dismiss", "esc"],
  ["Onboarding Stage Switch", "← →"],
];

export function ShortcutsModal() {
  const {
    activeModal,
    setActiveModal,
    device,
    telemetryCodec,
    ancMode,
    eqBands,
    runLog,
    webglPaused,
    showParticleStage,
  } = useApp();

  const isTauri = isTauriRuntime();
  const isConnected = device?.isConnected ?? false;
  const channelMatch = telemetryCodec.match(/ch\.(\d+)/i);
  const rfcommLabel = isTauri
    ? channelMatch && isConnected
      ? `IOBluetooth RFCOMM (ch.${channelMatch[1]})`
      : "IOBluetooth RFCOMM"
    : "Browser Preview (in-memory)";

  return (
    <AnimatePresence>
      {activeModal && (
        <motion.div
          key="shortcuts-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-6"
          onClick={() => setActiveModal(null)}
        >
          <motion.div
            key="shortcuts-dialog"
            role="dialog"
            aria-label="Siren Documentation and Diagnostics"
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.97 }}
            transition={MODAL_SPRING}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[600px] bg-black border border-[#2e2e33] flex flex-col max-h-[82vh]"
          >
        <div className="h-11 px-5 border-b border-[#1c1c1f] flex items-center justify-between">
          <div className="flex items-center gap-4">
            {TABS.map((tab) => {
              const active = activeModal === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveModal(tab.id)}
                  className={`relative h-11 font-mono text-[10.5px] uppercase tracking-[0.08em] cursor-pointer ${
                    active ? "text-[#f4f4f5]" : "text-[#52525b] hover:text-[#a1a1aa]"
                  }`}
                >
                  {tab.label}
                  <span
                    aria-hidden="true"
                    className="absolute left-0 right-0 bottom-0 h-px"
                    style={{ backgroundColor: active ? "#f4f4f5" : "transparent" }}
                  />
                </button>
              );
            })}
          </div>

          <MacActionButton
            label="Close"
            keycap="esc"
            className="h-7 px-2.5 text-[11px]"
            onClick={() => setActiveModal(null)}
          />
        </div>

        <div className="siren-scroll flex-1 overflow-y-auto p-5">
          {activeModal === "shortcuts" && (
            <div className="divide-y divide-[#1c1c1f]">
              {SHORTCUT_ROWS.map(([label, key]) => (
                <div
                  key={label}
                  className="py-2 flex items-center justify-between text-[12px]"
                >
                  <span className="text-[#d4d4d8]">{label}</span>
                  <Keycap>{key}</Keycap>
                </div>
              ))}
            </div>
          )}

          {activeModal === "codec" && (
            <div className="divide-y divide-[#1c1c1f] font-mono text-[11.5px]">
              <InfoRow label="DEVICE" value={device?.name ?? "—"} />
              <InfoRow
                label="CODEC"
                value={
                  isTauri
                    ? telemetryCodec || "AAC (macOS Bluetooth)"
                    : "AAC · Browser Preview"
                }
              />
              <InfoRow
                label="SAMPLE RATE"
                value={isTauri ? "Managed by CoreAudio" : "Browser Preview"}
              />
              <InfoRow label="TRANSPORT" value={rfcommLabel} />
              <InfoRow
                label="BITRATE"
                value={isTauri ? "Not exposed over RFCOMM" : "Browser Preview"}
              />
              <InfoRow label="CHANNEL" value="Stereo" />
            </div>
          )}

          {activeModal === "acoustic" && (
            <div className="space-y-4 text-[12.5px] leading-relaxed text-[#a1a1aa]">
              <p>
                Siren controls an 8-band graphic EQ spanning{" "}
                <span className="font-mono text-[#f4f4f5]">63Hz–8kHz</span> over{" "}
                <span className="font-mono text-[#f4f4f5]">±12 dB</span>. Every
                adjustment is validated in Rust before updating adapter state.
              </p>
              <div className="divide-y divide-[#1c1c1f] font-mono text-[11px]">
                <InfoRow label="63 – 125 Hz" value="Sub-bass weight & warmth" />
                <InfoRow label="250 – 500 Hz" value="Body & lower midrange clarity" />
                <InfoRow label="1 – 2 kHz" value="Vocal presence & intelligibility" />
                <InfoRow label="4 – 8 kHz" value="Detail, air & transient snap" />
              </div>
            </div>
          )}

          {activeModal === "diagnostics" && (
            <div className="divide-y divide-[#1c1c1f] font-mono text-[11.5px]">
              <InfoRow label="ADAPTER" value={rfcommLabel} />
              <InfoRow label="MODEL / FW" value={device ? `${device.model} / ${device.firmware}` : "—"} />
              <InfoRow label="CONNECTED" value={device?.isConnected ? "TRUE" : "FALSE"} />
              <InfoRow label="ANC MODE" value={ancMode} />
              <InfoRow label="EQ VECTOR" value={`[${eqBands.join(", ")}]`} />
              <InfoRow label="WEBGL STAGE" value={showParticleStage ? "MOUNTED" : "HIDDEN"} />
              <InfoRow label="RAF LOOP" value={webglPaused ? "PAUSED" : "ACTIVE"} />
              <InfoRow label="IPC EVENTS" value={String(runLog.length)} />
            </div>
          )}
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="py-2.5 flex items-center justify-between gap-4">
      <span className="text-[10px] tracking-[0.1em] text-[#52525b]">{label}</span>
      <span className="text-[#f4f4f5] tabular-nums text-right">{value}</span>
    </div>
  );
}

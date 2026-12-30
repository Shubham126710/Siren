import { HardwareRender } from "../HardwareRender";
import { useApp } from "../../context/AppContext";
import { MOCK_DEVICES } from "../../lib/presets";

export function DevicesTab() {
  const {
    device,
    selectedDeviceId,
    isSwitchingDevice,
    isConnUpdating,
    switchDevice,
    toggleConnection,
    setActiveTab,
  } = useApp();

  const isConnected = device?.isConnected ?? false;

  return (
    <div className="min-h-full flex flex-col bg-black">
      <div className="px-6 py-4 border-b border-[#1c1c1f] flex items-center justify-between gap-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a]">
            Paired Hardware · 0{MOCK_DEVICES.length} Profiles
          </p>
          <h2 className="mt-1 text-[20px] font-medium tracking-[-0.025em] text-[#f4f4f5]">
            Devices
          </h2>
        </div>

        <button
          type="button"
          disabled={isConnUpdating}
          onClick={() => void toggleConnection()}
          className="h-8 px-3.5 border border-[#1c1c1f] hover:border-[#f4f4f5] font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#f4f4f5] inline-flex items-center gap-2 cursor-pointer disabled:opacity-40"
        >
          <span
            className="w-1.5 h-1.5"
            style={{ backgroundColor: isConnected ? "#f4f4f5" : "#3f3f46" }}
          />
          <span>{isConnected ? "Disconnect" : "Connect"}</span>
        </button>
      </div>

      {/* Collapsed 3-column hairline hardware grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-px bg-[#1c1c1f] border-b border-[#1c1c1f]">
        {MOCK_DEVICES.map((meta) => {
          const active = meta.id === selectedDeviceId;
          return (
            <div
              key={meta.id}
              className={`relative min-w-0 p-5 flex flex-col justify-between gap-5 ${
                active ? "bg-[#070708]" : "bg-black"
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 right-0 top-0 h-px bg-[#f4f4f5]"
                />
              )}

              <div>
                <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.08em] mb-4">
                  <span className="text-[#52525b]">{meta.model}</span>
                  <span className={active ? "text-[#f4f4f5]" : "text-[#52525b]"}>
                    {active ? (isConnected ? "CONNECTED" : "PAIRED") : "AVAILABLE"}
                  </span>
                </div>

                <div className="h-44 w-full bg-black border border-[#1c1c1f] p-3">
                  <HardwareRender
                    deviceId={meta.id}
                    name={meta.name}
                    formFactor={meta.formFactor}
                  />
                </div>

                <div className="mt-4">
                  <h3 className="text-[15px] font-medium text-[#f4f4f5]">
                    {meta.name}
                  </h3>
                  <p className="mt-1 font-mono text-[10.5px] tabular-nums text-[#71717a]">
                    {meta.formFactor} · FW {meta.firmware} · {meta.batteryPreview}%
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={isSwitchingDevice || active}
                onClick={async () => {
                  await switchDevice(meta.id);
                  setActiveTab("overview");
                }}
                className={`h-8 w-full border font-mono text-[10.5px] uppercase tracking-[0.08em] transition-colors cursor-pointer disabled:cursor-not-allowed ${
                  active
                    ? "bg-[#f4f4f5] text-black border-[#f4f4f5]"
                    : "bg-black text-[#d4d4d8] border-[#1c1c1f] hover:border-[#f4f4f5] hover:text-[#f4f4f5]"
                }`}
              >
                {active ? "Active Instrument" : isSwitchingDevice ? "Switching…" : "Select Device"}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

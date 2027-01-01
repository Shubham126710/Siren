import { useState } from "react";
import {
  Activity,
  Bookmark,
  Headphones,
  LayoutDashboard,
  LogOut,
  Power,
  RotateCcw,
  Settings,
  SlidersVertical,
  Waves,
} from "lucide-react";
import { motion } from "motion/react";
import { useApp } from "../context/AppContext";
import { getAuthDisplayName, useAuth } from "../context/AuthContext";
import { getDeviceCapabilities, isOpov1LiveCodec } from "../lib/deviceCapabilities";
import { INDICATOR_SPRING } from "../lib/motion";
import type { HubTab } from "../types/audio";

const NAV_ITEMS: readonly {
  id: HubTab;
  label: string;
  shortcut?: string;
  Icon: typeof LayoutDashboard;
}[] = [
  { id: "overview", label: "Overview", shortcut: "⌘1", Icon: LayoutDashboard },
  { id: "equalizer", label: "Equalizer", shortcut: "⌘2", Icon: SlidersVertical },
  { id: "ambient", label: "Ambient Sound", shortcut: "⌘3", Icon: Waves },
  { id: "presets", label: "Presets", shortcut: "⌘4", Icon: Bookmark },
  { id: "devices", label: "Device", Icon: Headphones },
  { id: "diagnostics", label: "Diagnostics", shortcut: "⌘5", Icon: Activity },
  { id: "settings", label: "Settings", shortcut: "⌘,", Icon: Settings },
];

function shortCode(name?: string): string {
  if (!name) return "—";
  const lower = name.toLowerCase();
  if (lower.includes("t310")) return "T310";
  if (lower.includes("q45")) return "Q45";
  if (lower.includes("q30")) return "Q30";
  if (lower.includes("q20")) return "Q20";
  if (lower.includes("liberty")) return "L4N";
  return name.slice(0, 3).toUpperCase();
}

export function Sidebar() {
  const {
    activeTab,
    setActiveTab,
    device,
    telemetryCodec,
    preferences,
    isConnUpdating,
    toggleConnection,
    replayOnboarding,
    signOut: appSignOut,
  } = useApp();

  const { user, isAuthenticated, signOut: authSignOut } = useAuth();
  const userName = isAuthenticated ? getAuthDisplayName(user, false) : null;
  const userEmail = isAuthenticated ? user?.email ?? null : null;
  const userPhoto = isAuthenticated ? user?.photoURL ?? null : null;
  const [avatarBroken, setAvatarBroken] = useState(false);
  const userInitial = (userName ?? userEmail ?? "S").trim().charAt(0).toUpperCase();

  const handleSignOut = async () => {
    await authSignOut();
    appSignOut();
  };

  const collapsed = preferences.sidebarCollapsed;
  const isConnected = device?.isConnected ?? false;
  const caps = getDeviceCapabilities(device?.model);
  const isProbeOnly = caps.supportStatus === "probe_only";
  const isOpov1Live = isConnected && isOpov1LiveCodec(telemetryCodec);
  const batteryAvg =
    device && isConnected && device.batteryReported !== false
      ? Math.round((device.batteryLeft + device.batteryRight) / 2)
      : null;

  return (
    <aside
      className={`relative z-20 shrink-0 h-full flex flex-col bg-black border-r border-[#1c1c1f] transition-[width] duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
        collapsed ? "w-14" : "w-[212px]"
      }`}
    >
      {/* Connected device header / stacked tabular badge when collapsed */}
      <button
        type="button"
        onClick={() => setActiveTab("overview")}
        className={`group relative h-12 shrink-0 border-b border-[#1c1c1f] flex items-center hover:bg-[#050506] transition-colors cursor-pointer ${
          collapsed ? "justify-center px-0" : "px-4 gap-2.5 text-left"
        }`}
      >
        {collapsed ? (
          <>
            <div className="flex flex-col items-center justify-center leading-none gap-1">
              <div className="flex items-center gap-1">
                <span
                  className="w-1 h-1 shrink-0"
                  style={{ backgroundColor: isConnected ? "#f4f4f5" : "#3f3f46" }}
                />
                <span className="font-mono text-[10px] tabular-nums text-[#f4f4f5]">
                  {batteryAvg !== null ? batteryAvg : "—"}
                </span>
              </div>
              <span className="font-mono text-[8.5px] tracking-[0.06em] text-[#52525b]">
                {shortCode(device?.name)}
              </span>
            </div>
            <Tooltip label={device?.name ?? "No Device"} shortcut={batteryAvg !== null ? `${batteryAvg}%` : undefined} />
          </>
        ) : (
          <>
            <span
              className="w-1.5 h-1.5 shrink-0"
              style={{ backgroundColor: isConnected ? "#f4f4f5" : "#3f3f46" }}
            />
            <div className="min-w-0 flex-1">
              <div className="text-[12.5px] font-medium text-[#f4f4f5] truncate leading-tight">
                {device?.name.replace(/^soundcore\s+/i, "") ?? "No Device"}
              </div>
              <div className="font-mono text-[9.5px] uppercase tracking-[0.08em] text-[#52525b] mt-0.5 truncate">
                {isConnected
                  ? isOpov1Live
                    ? "Connected · Live"
                    : isProbeOnly
                      ? "Connected · Probe"
                      : "Connected"
                  : "Offline"}
              </div>
            </div>
          </>
        )}
      </button>

      {/* Primary navigation */}
      <nav
        aria-label="Workspace navigation"
        className={`flex-1 py-2.5 overflow-visible ${
          collapsed ? "flex flex-col items-center gap-1 px-0" : ""
        }`}
      >
        {NAV_ITEMS.map(({ id, label, shortcut, Icon }) => {
          const isActive = activeTab === id;
          if (collapsed) {
            return (
              <button
                key={id}
                type="button"
                aria-label={shortcut ? `${label} (${shortcut})` : label}
                onClick={() => setActiveTab(id)}
                className={`group relative w-9 h-9 flex items-center justify-center border transition-colors cursor-pointer ${
                  isActive
                    ? "border-neutral-700 bg-neutral-950 text-[#f4f4f5]"
                    : "border-transparent text-[#71717a] hover:text-[#f4f4f5] hover:border-[#1c1c1f]"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" strokeWidth={1.6} />
                <Tooltip label={label} shortcut={shortcut} />
              </button>
            );
          }

          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`relative w-full h-9 flex items-center px-4 gap-2.5 transition-colors cursor-pointer ${
                isActive
                  ? "text-[#f4f4f5] bg-[#0a0a0c] border-y border-[#1c1c1f]"
                  : "text-[#71717a] hover:text-[#d4d4d8] hover:bg-[#050506] border-y border-transparent"
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="sidebar-active-indicator"
                  transition={INDICATOR_SPRING}
                  aria-hidden="true"
                  className="absolute left-0 top-0 bottom-0 w-px bg-[#f4f4f5]"
                />
              )}
              <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.6} />
              <span
                className={`text-[12.5px] font-medium whitespace-nowrap overflow-hidden text-left flex-1 transition-opacity duration-[80ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  collapsed ? "opacity-0" : "opacity-100"
                }`}
              >
                {label}
              </span>
              {shortcut && (
                <span
                  className={`font-mono text-[9.5px] text-[#3f3f46] tabular-nums whitespace-nowrap transition-opacity duration-[80ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    collapsed ? "opacity-0" : "opacity-100"
                  }`}
                >
                  {shortcut}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Signed-in account summary */}
      {isAuthenticated && (
        <div
          className={`border-t border-[#1c1c1f] h-10 flex items-center shrink-0 ${
            collapsed ? "justify-center px-0" : "px-3 gap-2"
          }`}
        >
          {userPhoto && !avatarBroken ? (
            <img
              src={userPhoto}
              alt={userName ?? "Account"}
              referrerPolicy="no-referrer"
              onError={() => setAvatarBroken(true)}
              className="w-5 h-5 shrink-0 border border-[#27272a] object-cover grayscale contrast-110"
            />
          ) : (
            <span
              aria-hidden="true"
              className="w-5 h-5 shrink-0 border border-[#27272a] bg-[#0a0a0c] font-mono text-[9.5px] font-medium text-[#f4f4f5] inline-flex items-center justify-center"
            >
              {userInitial}
            </span>
          )}
          {!collapsed && (
            <>
              <span
                title={userEmail ?? userName ?? undefined}
                className="min-w-0 flex-1 text-[11.5px] font-medium text-[#e4e4e7] truncate"
              >
                {userName ?? userEmail}
              </span>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                title="Sign Out"
                aria-label="Sign Out"
                className="w-6 h-6 shrink-0 flex items-center justify-center text-[#52525b] hover:text-[#dc2626] transition-colors cursor-pointer"
              >
                <LogOut className="w-3 h-3" strokeWidth={1.6} />
              </button>
            </>
          )}
        </div>
      )}

      {/* Minimal Setup / Drop actions */}
      <div
        className={`border-t border-[#1c1c1f] grid ${
          collapsed ? "grid-cols-1 divide-y" : "grid-cols-2 divide-x"
        } divide-[#1c1c1f]`}
      >
        <button
          type="button"
          onClick={replayOnboarding}
          aria-label="Setup / Onboarding"
          className="group relative h-9 flex items-center justify-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.06em] text-[#71717a] hover:text-[#f4f4f5] transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3 h-3 shrink-0" strokeWidth={1.6} />
          {!collapsed && <span className="whitespace-nowrap overflow-hidden">Setup</span>}
          {collapsed && <Tooltip label="Setup" />}
        </button>

        <button
          type="button"
          disabled={isConnUpdating}
          onClick={() => void toggleConnection()}
          aria-label={isConnected ? "Disconnect" : "Connect"}
          className="group relative h-9 flex items-center justify-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.06em] text-[#71717a] hover:text-[#f4f4f5] transition-colors cursor-pointer disabled:opacity-40"
        >
          <Power className="w-3 h-3 shrink-0" strokeWidth={1.6} />
          {!collapsed && (
            <span className="whitespace-nowrap overflow-hidden">
              {isConnected ? "Drop" : "Link"}
            </span>
          )}
          {collapsed && (
            <Tooltip label={isConnected ? "Disconnect" : "Connect"} shortcut="⌘N" />
          )}
        </button>
      </div>
    </aside>
  );
}

function Tooltip({ label, shortcut }: { label: string; shortcut?: string }) {
  return (
    <span
      role="tooltip"
      className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-100 absolute left-[calc(100%+10px)] top-1/2 -translate-y-1/2 z-50 whitespace-nowrap bg-black border border-[#2e2e33] px-2.5 py-1 font-mono text-[10.5px] text-[#f4f4f5] flex items-center gap-2"
    >
      <span>{label}</span>
      {shortcut && <span className="text-[#71717a]">[{shortcut}]</span>}
    </span>
  );
}

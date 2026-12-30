import type { ButtonHTMLAttributes } from "react";

export interface KeycapProps {
  children: string;
  inverted?: boolean;
  active?: boolean;
  className?: string;
}

/**
 * Flat native macOS hairline keycap badge (1px border, #0A0A0A surface, monospace, zero shadow).
 */
export function Keycap({
  children,
  inverted = false,
  active = false,
  className = "",
}: KeycapProps) {
  const tone = active
    ? inverted
      ? "keycap-active bg-black text-[#f4f4f5] border-[#ffffff]"
      : "keycap-active bg-[#f4f4f5] text-black border-[#ffffff]"
    : inverted
      ? "bg-transparent text-black/75 border-black/30"
      : "bg-[#0a0a0a] text-[#a1a1aa] border-[#27272a]";

  return (
    <kbd
      className={`keycap inline-flex items-center justify-center font-mono text-[10px] leading-none px-1.5 py-[3px] border tabular-nums ${tone} ${className}`}
    >
      {children}
    </kbd>
  );
}

export interface MacActionButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  keycap?: "⏎" | "esc" | "←" | "→" | string;
  variant?: "primary" | "ghost";
  keyActive?: boolean;
}

/**
 * Monochrome button pairing a label with its native macOS shortcut keycap.
 * Leading keycap for Back/Cancel (`esc`), trailing keycap for confirm/forward actions.
 */
export function MacActionButton({
  label,
  keycap,
  variant = "ghost",
  keyActive = false,
  className = "",
  ...props
}: MacActionButtonProps) {
  const isPrimary = variant === "primary";
  const leading = keycap === "esc" || keycap === "←";

  return (
    <button
      {...props}
      className={[
        "inline-flex items-center justify-center gap-2 h-9 px-3.5 text-[12px] font-medium transition-colors border cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed",
        isPrimary
          ? "bg-[#f4f4f5] text-black border-[#f4f4f5] hover:bg-white"
          : "bg-black text-[#d4d4d8] border-[#1c1c1f] hover:border-[#52525b] hover:text-[#f4f4f5]",
        keyActive && !isPrimary ? "border-[#f4f4f5] text-[#f4f4f5]" : "",
        className,
      ].join(" ")}
    >
      {leading && keycap && (
        <Keycap inverted={isPrimary} active={keyActive}>
          {keycap}
        </Keycap>
      )}
      <span>{label}</span>
      {!leading && keycap && (
        <Keycap inverted={isPrimary} active={keyActive}>
          {keycap}
        </Keycap>
      )}
    </button>
  );
}

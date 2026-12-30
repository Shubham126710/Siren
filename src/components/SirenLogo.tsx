export type SirenLogoSize = 16 | 20 | 24 | 32 | 64 | 128;

export interface SirenLogoProps {
  size?: SirenLogoSize;
  priority?: boolean;
  alt?: string;
  bordered?: boolean;
  className?: string;
}

/**
 * Canonical Siren brand mark backed by `/public/logo.png`.
 *
 * Asset notes:
 * - `/public/logo.png` is a 2048x2048 RGBA squircle with ~9.8% transparent
 *   outer padding and a transparent-cutout S-wave glyph inside a pure #000000
 *   silhouette. Scaling the image by 1.246 fills the clipped squircle
 *   edge-to-edge while the inset #F4F4F5 backing lights only the wave cutout
 *   (0 outer leaks, 0 clipped wave pixels) with matte #000000 edges.
 * - Use `/public/logo.png` as the source asset when regenerating
 *   `src-tauri/icons/icon.icns` for macOS `.dmg` packaging.
 */
export function SirenLogo({
  size = 24,
  priority = false,
  alt = "Siren",
  bordered = true,
  className = "",
}: SirenLogoProps) {
  return (
    <span
      className={`siren-squircle relative inline-flex shrink-0 items-center justify-center overflow-hidden bg-black select-none ${
        bordered ? "border border-[#1c1c1f]" : ""
      } ${className}`}
      style={{ width: size, height: size }}
    >
      {/* Inset monochrome fill visible strictly through the transparent S-wave cutout */}
      <span
        aria-hidden="true"
        className="siren-squircle pointer-events-none absolute inset-[6%] bg-[#f4f4f5]"
      />
      <img
        src="/logo.png"
        alt={alt}
        width={size}
        height={size}
        draggable={false}
        loading={priority ? "eager" : "lazy"}
        decoding={priority ? "sync" : "async"}
        fetchPriority={priority ? "high" : "auto"}
        className="relative z-10 h-full w-full max-w-none object-contain pointer-events-none"
        style={{
          transform: "scale(1.246)",
          filter: "contrast(1.08)",
        }}
      />
    </span>
  );
}

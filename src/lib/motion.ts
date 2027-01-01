/** Tight, restrained motion presets tuned for a matte-black precision audio tool. */
export const INDICATOR_SPRING = {
  type: "spring",
  stiffness: 420,
  damping: 36,
  mass: 0.8,
} as const;

export const MODAL_SPRING = {
  type: "spring",
  stiffness: 460,
  damping: 38,
  mass: 0.7,
} as const;

export const TAB_TRANSITION = {
  duration: 0.16,
  ease: [0.22, 1, 0.36, 1],
} as const;

export const TAP_SCALE = { scale: 0.985 } as const;

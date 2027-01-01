import { EQ_FREQUENCIES } from "../types/audio";

export interface EqBandRow {
  freqHz: number;
  label: string;
  gainDb: number;
  q: number;
}

const BAND_HZ: readonly number[] = [63, 125, 250, 500, 1000, 2000, 4000, 8000];
const DEFAULT_PK_Q = 1.41;

export function buildEqBandRows(bands: readonly number[]): EqBandRow[] {
  return BAND_HZ.map((freqHz, idx) => ({
    freqHz,
    label: EQ_FREQUENCIES[idx] ?? `${freqHz}Hz`,
    gainDb: Math.max(-12, Math.min(12, Number((bands[idx] ?? 0).toFixed(1)))),
    q: DEFAULT_PK_Q,
  }));
}

/**
 * Generates Equalizer APO parametric config (`Preamp` + `Filter: ON PK ...`)
 * matching Siren's 8-band EQ curve with headroom protection against clipping.
 */
export function buildEqualizerApoText(
  bands: readonly number[],
  profileLabel: string,
): string {
  const rows = buildEqBandRows(bands);
  const maxBoost = rows.reduce((m, r) => Math.max(m, r.gainDb), 0);
  const preampDb = maxBoost > 0 ? -Math.min(12, Number(maxBoost.toFixed(1))) : 0;

  const lines = [
    `# Siren Equalizer APO Profile — ${profileLabel}`,
    `# Place in C:\\Program Files\\EqualizerAPO\\config\\siren_realme_eq.txt`,
    `# Add this line to config.txt: Include: siren_realme_eq.txt`,
    `Preamp: ${preampDb.toFixed(1)} dB`,
    ...rows.map(
      (r, i) =>
        `Filter ${i + 1}: ON PK Fc ${r.freqHz} Hz Gain ${r.gainDb.toFixed(1)} dB Q ${r.q.toFixed(2)}`,
    ),
    "",
  ];
  return lines.join("\n");
}

/** Generates Apple AU Lab (`AUNBandEQ`) friendly band copy-paste summary. */
export function buildBandSummaryText(
  bands: readonly number[],
  profileLabel: string,
): string {
  const rows = buildEqBandRows(bands);
  const maxBoost = rows.reduce((m, r) => Math.max(m, r.gainDb), 0);
  const preampDb = maxBoost > 0 ? -Math.min(12, Number(maxBoost.toFixed(1))) : 0;

  return [
    `Siren EQ Curve — ${profileLabel}`,
    `Global Gain (Preamp): ${preampDb.toFixed(1)} dB`,
    `Freq        Gain        Q`,
    ...rows.map(
      (r) =>
        `${String(r.freqHz + " Hz").padEnd(11)} ${(r.gainDb >= 0 ? "+" : "") + r.gainDb.toFixed(1) + " dB"}`.padEnd(23) +
        ` ${r.q.toFixed(2)}`,
    ),
  ].join("\n");
}

/** Generates structured JSON export for Siren / third-party DSP tools. */
export function buildEqJsonText(
  bands: readonly number[],
  profileLabel: string,
  deviceModel: string,
): string {
  const rows = buildEqBandRows(bands);
  return JSON.stringify(
    {
      schema: "siren.eq.v1",
      profile: profileLabel,
      deviceModel,
      exportedAt: new Date().toISOString(),
      bands: rows,
    },
    null,
    2,
  );
}

export function triggerBrowserDownload(filename: string, content: string, mime = "text/plain;charset=utf-8"): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

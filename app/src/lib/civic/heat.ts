/** Map heat classes: pure math, no color library, so it is testable and server-safe. */
export const HEAT_BINS = 5;

/** Quantile class breaks (about the same number of states per color), rounded to two significant digits. */
export function heatBreaks(values: number[], bins = HEAT_BINS): number[] {
  const sorted = values.filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  if (sorted.length < bins) return [];
  const breaks: number[] = [];
  for (let index = 1; index < bins; index += 1) {
    const limit = niceRound(sorted[Math.floor((sorted.length * index) / bins)]);
    if (!breaks.length || limit > breaks[breaks.length - 1]) breaks.push(limit);
  }
  return breaks.length === bins - 1 ? breaks : [];
}

/** Class 1..bins for a value; 0 means no data. */
export function heatBin(value: number | null | undefined, breaks: number[]): number {
  if (value == null || !Number.isFinite(value) || value <= 0) return 0;
  let bin = 1;
  for (const limit of breaks) if (value >= limit) bin += 1;
  return bin;
}

function niceRound(value: number): number {
  const magnitude = 10 ** (Math.floor(Math.log10(value)) - 1);
  return Math.round(value / magnitude) * magnitude;
}

export function compactMoney(value: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 }).format(value);
}

/** WCAG relative luminance of a #rrggbb or rgb() color. */
export function luminance(color: string): number {
  const hex = color.startsWith("#") ? color.slice(1) : null;
  const parts = hex
    ? [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16))
    : (color.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
  const [r, g, b] = parts.map((channel) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Ink for text on a fill: whichever of the app's dark or light ink reads better. */
export function inkFor(fill: string, dark = "#0b0d10", light = "#f7f4ee"): string {
  return contrast(fill, dark) >= contrast(fill, light) ? dark : light;
}

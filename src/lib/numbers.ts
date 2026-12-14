/**
 * Numeric helpers for user-entered set values.
 *
 * Set values are stored as strings so a half-typed value ("62.") survives
 * re-renders. Every calculation must go through these helpers so that
 * free text such as "8-12", "6/side" or "AMRAP" can never turn a saved
 * session's volume into NaN (which JSON serialises as null).
 */

/** Parses a user-entered number. Accepts "," as a decimal separator. */
export function parseNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const trimmed = value.trim().replace(",", ".");
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Number or 0, for sums. Negative values are treated as invalid. */
export function numberOrZero(value: unknown) {
  const parsed = parseNumber(value);
  return parsed !== null && parsed > 0 ? parsed : 0;
}

/**
 * The lower bound of a rep target, as a string suitable for a reps field:
 * "8–12" → "8", "8-12" → "8", "6/side" → "6", "10" → "10",
 * "AMRAP" / "30 sec" → "" (no sensible default).
 */
export function repTargetDefault(repTarget: string | undefined) {
  if (!repTarget) return "";
  const match = repTarget
    .trim()
    .match(/^(\d+)(?:\s*[–—-]\s*\d+)?(?:\s*\/\s*side)?$/i);
  return match ? match[1] : "";
}

/** Rounds to at most 2 decimals and drops trailing zeros. */
export function formatNumber(value: number) {
  return String(Math.round(value * 100) / 100);
}

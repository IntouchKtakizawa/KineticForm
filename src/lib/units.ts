import { parseNumber } from "@/lib/numbers";

export type WeightUnit = "kg" | "lb";

export const KG_PER_LB = 0.45359237;

export function convertWeight(value: number, from: WeightUnit, to: WeightUnit) {
  if (from === to) return value;
  return from === "kg" ? value / KG_PER_LB : value * KG_PER_LB;
}

/**
 * Converts a stored weight string recorded in `from` into a display string in
 * `to`. Non-numeric strings are returned unchanged so nothing is lost.
 */
export function convertWeightText(
  value: string,
  from: WeightUnit | undefined,
  to: WeightUnit,
) {
  const parsed = parseNumber(value);
  if (parsed === null || !from || from === to) return value;
  // 0.1 precision: enough for plates and machines, and it matches how the
  // value is shown elsewhere.
  return String(Math.round(convertWeight(parsed, from, to) * 10) / 10);
}

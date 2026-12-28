import { formatInteger, tn, type PluralKey } from "@/i18n";

// Бройки на български: formatCount(80, "common.count.guests") → "80 гости"; 1 → "1 гост".

export function formatCount(count: number, key: PluralKey): string {
  return tn(key, count);
}

/** Само числото с интервал между хилядите: 12000 → "12 000". */
export function formatNumber(value: number): string {
  return formatInteger(value);
}

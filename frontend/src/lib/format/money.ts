import { formatInteger, t } from "@/i18n";
import type { Money } from "@/lib/api/types";

// Пари от сървъра (низ като "1500.00") → "1 500 €". Без float: низът се чете на ръка.
// Интервалите между хилядите и пред знака на валутата не се пренасят (\u00a0).

const NBSP = "\u00a0";

function currencySign(currency: string): string {
  return currency.toUpperCase() === "EUR" ? t("common.money.euro") : currency.toUpperCase();
}

/** Само числото: "1500.00" → "1 500"; "1500.50" → "1 500,50"; невалидно → null. */
export function formatAmount(value: Money | number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const raw = typeof value === "number" ? (Number.isFinite(value) ? value.toFixed(2) : "") : value.trim();
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) return null;
  const [, minus = "", whole = "0", fraction = ""] = match;
  const cents = fraction.padEnd(2, "0").slice(0, 2);
  const integer = formatInteger(Number(whole));
  const sign = minus && (Number(whole) > 0 || Number(cents) > 0) ? "-" : "";
  return Number(cents) > 0 ? `${sign}${integer},${cents}` : `${sign}${integer}`;
}

/** Сума с валута: formatMoney("1500.00") → "1 500 €"; null → null. */
export function formatMoney(value: Money | number | null | undefined, currency = "EUR"): string | null {
  const amount = formatAmount(value);
  return amount === null ? null : `${amount}${NBSP}${currencySign(currency)}`;
}

/**
 * Обхват на цените: ("1500.00", "3000.00") → "от 1 500 до 3 000 €";
 * само от → "от 1 500 €"; само до → "до 3 000 €"; еднакви → "1 500 €"; нищо → null.
 */
export function formatPriceRange(
  from: Money | null | undefined,
  to: Money | null | undefined,
  currency = "EUR",
): string | null {
  const low = formatAmount(from);
  const high = formatAmount(to);
  const sign = currencySign(currency);
  if (low !== null && high !== null) {
    if (low === high) return `${low}${NBSP}${sign}`;
    return t("common.money.range", { from: low, to: `${high}${NBSP}${sign}` });
  }
  if (low !== null) return t("common.money.from", { amount: `${low}${NBSP}${sign}` });
  if (high !== null) return t("common.money.to", { amount: `${high}${NBSP}${sign}` });
  return null;
}

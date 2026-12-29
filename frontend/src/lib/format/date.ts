import { dictionary, t, tn } from "@/i18n";
import type { IsoDate, IsoDateTime } from "@/lib/api/types";

// Дати на български: "2027-06-14" → "14 юни 2027 г.". Без библиотека.
// Датите без час ("ГГГГ-ММ-ДД") се четат както са — без смяна на часовата зона.
// „Днес“ се смята по часа в България (Europe/Sofia), както и на сървъра.

export const SITE_TIME_ZONE = "Europe/Sofia";

interface DateParts {
  year: number;
  month: number;
  day: number;
}

/** Чете "ГГГГ-ММ-ДД"; невалидна дата → null. */
export function parseIsoDate(value: string | null | undefined): DateParts | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return { year, month, day };
}

/** Датата в България за даден миг: { year, month, day }. */
export function sofiaDateParts(instant: Date): DateParts {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SITE_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day") };
}

/** Днешната дата в България като "ГГГГ-ММ-ДД" (за полета за дата и за free_on). */
export function todayIso(now: Date = new Date()): IsoDate {
  const { year, month, day } = sofiaDateParts(now);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function monthName(month: number): string {
  return dictionary.common.date.months[month - 1] ?? "";
}

/** "2027-06-14" → "14 юни 2027 г."; невалидно → null. */
export function formatDate(value: IsoDate | null | undefined): string | null {
  const parts = parseIsoDate(value);
  if (!parts) return null;
  return t("common.date.full", { day: parts.day, month: monthName(parts.month), year: parts.year });
}

/** "2027-06-14" → "14 юни" (без годината). */
export function formatDayMonth(value: IsoDate | null | undefined): string | null {
  const parts = parseIsoDate(value);
  if (!parts) return null;
  return t("common.date.dayMonth", { day: parts.day, month: monthName(parts.month) });
}

/** Дата и час в ISO (UTC) → датата в България: "14 юни 2027 г.". */
export function formatDateTime(value: IsoDateTime | null | undefined): string | null {
  if (!value) return null;
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) return null;
  const parts = sofiaDateParts(instant);
  return t("common.date.full", { day: parts.day, month: monthName(parts.month), year: parts.year });
}

/** Колко дни остават до датата (по българския календар); минала дата → отрицателно; невалидна → null. */
export function daysUntil(value: IsoDate | null | undefined, now: Date = new Date()): number | null {
  const target = parseIsoDate(value);
  if (!target) return null;
  const today = sofiaDateParts(now);
  const ms = Date.UTC(target.year, target.month - 1, target.day) - Date.UTC(today.year, today.month - 1, today.day);
  return Math.round(ms / 86_400_000);
}

/** Дата и час в ISO (UTC) → ден и час в България: "14 юни 2027 г., 18:05 ч."; невалидно → null. */
export function formatDateAndTime(value: IsoDateTime | null | undefined): string | null {
  const date = formatDateTime(value);
  if (!value || date === null) return null;
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: SITE_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));
  return t("common.date.withTime", { date, time });
}

/** "днес", "утре", "остават 12 дни", "мина"; невалидна дата → null. */
export function formatDaysLeft(value: IsoDate | null | undefined, now: Date = new Date()): string | null {
  const days = daysUntil(value, now);
  if (days === null) return null;
  if (days < 0) return t("common.date.passed");
  if (days === 0) return t("common.date.today");
  if (days === 1) return t("common.date.tomorrow");
  return tn("common.date.daysLeft", days);
}

// Линия setup-home.
/** "2027-09-30" → "септември 2027": когато се знае само месецът, денят не се показва. */
export function formatMonthYear(value: IsoDate | null | undefined): string | null {
  const parts = parseIsoDate(value);
  if (!parts) return null;
  return t("common.date.monthYear", { month: monthName(parts.month), year: parts.year });
}

// „Кога“ е сватбата и „от – до“ за гостите и бюджета — за всеки екран, който ги показва (модул MG).
// Правилата са на сървъра (backend/apps/weddings/when.py); тук се четат записаните полета и се
// правят думите. Ден на сватбата има само при „точна дата“: последният ден на месец не е ден.
import { formatInteger, t, tn } from "@/i18n";
import type { IsoDate, Money, Wedding } from "@/lib/api/types";
import {
  formatAmount,
  formatDate,
  formatDayMonth,
  formatDaysLeft,
  formatMoney,
  formatMonthYear,
  parseIsoDate,
  todayIso,
} from "@/lib/format";

// Редът е като във въпросите без регистрация (WHEN_KINDS в mg/setup/answers.ts).
export const WHEN_FORMS = ["unknown", "seasons", "exact", "dates", "period", "month"] as const;
export type WhenForm = (typeof WHEN_FORMS)[number];

export const SEASONS = ["spring", "summer", "autumn", "winter"] as const;
export type Season = (typeof SEASONS)[number];
/** Колко сезона се избират най-много (както на сървъра). */
export const SEASONS_MAX = 4;
/** Колко възможни дни предлага сайтът, ако сървърът не е казал своята граница. */
export const DATE_CHOICES_DEFAULT = 5;

// Първият и последният месец на сезона; зимата свършва в следващата година.
const SEASON_MONTHS: Record<Season, readonly [number, number]> = {
  spring: [3, 5],
  summer: [6, 8],
  autumn: [9, 11],
  winter: [12, 2],
};

export interface SeasonCode {
  year: number;
  season: Season;
}

export function seasonCode(code: string): SeasonCode | null {
  const match = /^(\d{4})-(spring|summer|autumn|winter)$/.exec(code);
  return match ? { year: Number(match[1]), season: match[2] as Season } : null;
}

/** Последният ден на месеца: ("2028", 2) → "2028-02-29". */
export function lastDayOfMonth(year: number, month: number): IsoDate {
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function seasonLastDay({ year, season }: SeasonCode): IsoDate {
  const [first, last] = SEASON_MONTHS[season];
  return lastDayOfMonth(last < first ? year + 1 : year, last);
}

/** Как е зададено „кога“. */
export function whenForm(wedding: Pick<Wedding, "date" | "date_month_only" | "date_form">): WhenForm {
  if (wedding.date_form) return wedding.date_form;
  if (!wedding.date) return "unknown";
  return wedding.date_month_only ? "month" : "exact";
}

/** Има варианти или само месец: сроковете са приблизителни, а един ден още не е избран. */
export function isUndecided(form: WhenForm): boolean {
  return form !== "exact" && form !== "unknown";
}

function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Изброяване с „или“ накрая: „12, 19 или 26“. */
function anyOf(items: string[]): string {
  if (items.length < 2) return items.join("");
  return `${items.slice(0, -1).join(", ")}${t("wedding.ranges.when.or")}${items[items.length - 1]}`;
}

/** "12, 19 или 26 юни 2027 г." — месецът и годината се пишат веднъж за своите дни. */
function daysText(days: IsoDate[]): string | null {
  const known = days.filter((day) => parseIsoDate(day) !== null);
  if (known.length === 0) return null;
  return anyOf(
    known.map((day, index) => {
      const next = known[index + 1];
      if (next?.slice(0, 7) === day.slice(0, 7)) return String(Number(day.slice(8)));
      return (next?.slice(0, 4) === day.slice(0, 4) ? formatDayMonth(day) : formatDate(day)) ?? "";
    }),
  );
}

/** Зимата започва през декември и свършва в следващата година: „2027/2028“. */
export function seasonYearText({ year, season }: SeasonCode): string {
  return season === "winter" ? `${year}/${year + 1}` : String(year);
}

export function seasonName(season: Season): string {
  return t(`wedding.ranges.when.seasonNames.${season}`);
}

/** "лято или есен 2027" — без „г.“, както месецът (formatMonthYear). */
function seasonsText(codes: string[]): string | null {
  const parts = codes.map(seasonCode).filter((code) => code !== null);
  if (parts.length === 0) return null;
  return anyOf(
    parts.map((code, index) => {
      const year = seasonYearText(code);
      const next = parts[index + 1];
      const last = next === undefined || seasonYearText(next) !== year;
      return last ? `${seasonName(code.season)} ${year}` : seasonName(code.season);
    }),
  );
}

function periodText(from: IsoDate | null | undefined, to: IsoDate | null | undefined): string | null {
  const first = parseIsoDate(from);
  const last = parseIsoDate(to);
  if (!first || !last) return null;
  let start = formatDate(from) ?? "";
  if (first.year === last.year) {
    start = first.month === last.month ? String(first.day) : (formatDayMonth(from) ?? "");
  }
  return t("wedding.ranges.when.period", { from: start, to: formatDate(to) ?? "" });
}

/** „септември 2027“, когато се знае само месецът; иначе null. */
export function monthText(wedding: MonthFields): string | null {
  return whenForm(wedding) === "month" ? formatMonthYear(wedding.date) : null;
}

/** Кога е сватбата с думи, с главна буква; null — още нищо не е казано. */
export function whenText(
  wedding: Pick<Wedding, "date" | "date_month_only" | "date_form" | "date_choices" | "date_from" | "date_to">,
): string | null {
  const form = whenForm(wedding);
  if (form === "unknown") return null;
  if (form === "exact") return formatDate(wedding.date);
  const text =
    form === "month"
      ? monthText(wedding)
      : form === "dates"
        ? daysText(wedding.date_choices ?? [])
        : form === "seasons"
          ? seasonsText(wedding.date_choices ?? [])
          : periodText(wedding.date_from, wedding.date_to);
  return text ? capitalized(text) : null;
}

/** Същото вътре в бележка: завършва с точка („Юни 2027.“, но „12 или 19 юни 2027 г.“). */
export function whenSentence(wedding: Parameters<typeof whenText>[0]): string {
  const text = whenText(wedding) ?? "";
  return text === "" || text.endsWith(".") ? text : `${text}.`;
}

/**
 * Оставащите дни — само до избран ден, никога до последния ден на месец или до вариант. Минал
 * месец е минала сватба и се казва както при точна дата („мина“).
 */
export function weddingDaysLeft(wedding: MonthFields, now: Date = new Date()): string | null {
  return whenForm(wedding) === "exact" || monthPassed(wedding, now) ? formatDaysLeft(wedding.date, now) : null;
}

/**
 * Всички възможни дни са минали, а един още не е избран. Минал месец не е такъв случай:
 * той е минала сватба (monthPassed), както я броят сървърът и isActiveWedding.
 */
export function whenPassed(wedding: Pick<Wedding, "date_form" | "date_to">, now: Date = new Date()): boolean {
  return Boolean(wedding.date_form) && Boolean(wedding.date_to) && (wedding.date_to as IsoDate) < todayIso(now);
}

type MonthFields = Pick<Wedding, "date" | "date_month_only" | "date_form">;

/** Сватба само с месец, който вече е минал. */
export function monthPassed(wedding: MonthFields, now: Date = new Date()): boolean {
  return whenForm(wedding) === "month" && (wedding.date as IsoDate) < todayIso(now);
}

/** Един ден още се чака: сроковете са приблизителни и се предлага „Избрахме дата“. */
export function needsDay(wedding: MonthFields, now: Date = new Date()): boolean {
  return isUndecided(whenForm(wedding)) && !monthPassed(wedding, now);
}

/** "80 – 120 гости", "120 гости"; null — не е казано. */
export function guestsText(wedding: Pick<Wedding, "expected_guests" | "guests_from">): string | null {
  const to = wedding.expected_guests;
  if (!(to > 0)) return null;
  const upper = tn("common.count.guests", to);
  const from = wedding.guests_from;
  return from && from !== to ? t("wedding.ranges.range", { from: formatInteger(from), to: upper }) : upper;
}

/** "15 000 – 18 000 €", "18 000 €"; null — не е казано. */
export function budgetText(
  from: Money | null | undefined,
  to: Money | null | undefined,
  currency = "EUR",
): string | null {
  const upper = formatMoney(to, currency);
  if (upper === null) return null;
  const lower = formatAmount(from);
  return lower !== null && lower !== formatAmount(to) ? t("wedding.ranges.range", { from: lower, to: upper }) : upper;
}

import { dictionary, t } from "@/i18n";
import type { IsoDate } from "@/lib/api/types";

// Месецът на календара: "2027-06". Смята се без часове и часови зони; седмицата тръгва
// от понеделник.

const MONTH = /^(20\d\d)-(0[1-9]|1[0-2])$/;

/** Месецът от адреса; боклук → null. */
export function parseMonth(raw: string | string[] | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value && MONTH.test(value) ? value : null;
}

export const monthOf = (day: IsoDate): string => day.slice(0, 7);

function parts(month: string): [number, number] {
  return [Number(month.slice(0, 4)), Number(month.slice(5, 7))];
}

const iso = (date: Date): IsoDate => date.toISOString().slice(0, 10);

export function shiftMonth(month: string, step: number): string {
  const [year, number] = parts(month);
  return iso(new Date(Date.UTC(year, number - 1 + step, 1))).slice(0, 7);
}

export const firstDayOf = (month: string): IsoDate => `${month}-01`;

export function daysAfter(day: IsoDate, count: number): IsoDate {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return iso(date);
}

/** Седмиците на месеца: по седем клетки, понеделник първи; null е ден извън месеца. */
export function monthWeeks(month: string): (IsoDate | null)[][] {
  const [year, number] = parts(month);
  const days = new Date(Date.UTC(year, number, 0)).getUTCDate();
  const before = (new Date(Date.UTC(year, number - 1, 1)).getUTCDay() + 6) % 7;
  const cells: (IsoDate | null)[] = Array.from({ length: before }, () => null);
  for (let day = 1; day <= days; day += 1) cells.push(`${month}-${String(day).padStart(2, "0")}`);
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7));
}

/** "2027-06" → „Юни 2027 г.“ */
export function monthTitle(month: string): string {
  const [year, number] = parts(month);
  return t("firmPage.busy.monthTitle", { month: dictionary.firmPage.busy.monthNames[number - 1] ?? "", year });
}

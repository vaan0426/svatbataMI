import { describe, expect, it } from "vitest";

import {
  daysUntil,
  formatAmount,
  formatCount,
  formatDate,
  formatDateAndTime,
  formatDateTime,
  formatDayMonth,
  formatDaysLeft,
  formatMoney,
  formatMonthYear,
  formatNumber,
  formatPriceRange,
  parseIsoDate,
  todayIso,
} from "./index";

const S = "\u00a0";

describe("пари", () => {
  it('"1500.00" → "1 500 €"', () => {
    expect(formatMoney("1500.00")).toBe(`1${S}500${S}€`);
    expect(formatMoney("1500.50")).toBe(`1${S}500,50${S}€`);
    expect(formatMoney("0.00")).toBe(`0${S}€`);
    expect(formatMoney("1234567.8")).toBe(`1${S}234${S}567,80${S}€`);
    expect(formatMoney(null)).toBeNull();
    expect(formatMoney("abc")).toBeNull();
    expect(formatMoney("100.00", "BGN")).toBe(`100${S}BGN`);
  });

  it("само числото", () => {
    expect(formatAmount("4100.00")).toBe(`4${S}100`);
    expect(formatAmount(900)).toBe("900");
  });

  it("обхват „от … до …“", () => {
    expect(formatPriceRange("1500.00", "3000.00")).toBe(`от 1${S}500 до 3${S}000${S}€`);
    expect(formatPriceRange("1500.00", null)).toBe(`от 1${S}500${S}€`);
    expect(formatPriceRange(null, "3000.00")).toBe(`до 3${S}000${S}€`);
    expect(formatPriceRange("50.00", "50.00")).toBe(`50${S}€`);
    expect(formatPriceRange(null, null)).toBeNull();
  });
});

describe("дати", () => {
  it('"2027-06-14" → "14 юни 2027 г."', () => {
    expect(formatDate("2027-06-14")).toBe("14 юни 2027\u00a0г.");
    expect(formatDate("2027-01-01")).toBe("1 януари 2027\u00a0г.");
    expect(formatDayMonth("2027-12-31")).toBe("31 декември");
    expect(formatDate("2027-02-30")).toBeNull();
    expect(formatDate("14.06.2027")).toBeNull();
    expect(formatDate(null)).toBeNull();
    expect(parseIsoDate("2028-02-29")).toEqual({ year: 2028, month: 2, day: 29 });
  });

  it("дата и час в UTC → датата в България", () => {
    // 22:30 UTC на 13 юни е вече 14 юни в София (лятно време, +3).
    expect(formatDateTime("2027-06-13T22:30:00Z")).toBe("14 юни 2027\u00a0г.");
    expect(formatDateTime("nope")).toBeNull();
    expect(formatDateAndTime("2027-06-13T22:05:00Z")).toBe("14 юни 2027\u00a0г., 01:05 ч.");
    expect(formatDateAndTime("2027-01-13T22:05:00Z")).toBe("14 януари 2027\u00a0г., 00:05 ч.");
    expect(formatDateAndTime("nope")).toBeNull();
    expect(formatDateAndTime(null)).toBeNull();
  });

  it("днес по българския календар", () => {
    expect(todayIso(new Date("2026-12-31T22:30:00Z"))).toBe("2027-01-01");
  });

  it("остават дни", () => {
    const now = new Date("2027-06-01T09:00:00Z");
    expect(daysUntil("2027-06-14", now)).toBe(13);
    expect(daysUntil("2027-05-31", now)).toBe(-1);
    expect(formatDaysLeft("2027-06-14", now)).toBe("остават 13 дни");
    expect(formatDaysLeft("2027-06-02", now)).toBe("утре");
    expect(formatDaysLeft("2027-06-01", now)).toBe("днес");
    expect(formatDaysLeft("2027-05-01", now)).toBe("мина");
    expect(formatDaysLeft("2027-06-23", new Date("2027-06-01T21:30:00Z"))).toBe("остават 21 дни");
    expect(formatDaysLeft(null, now)).toBeNull();
  });
});

describe("бройки", () => {
  it("едно и много", () => {
    expect(formatCount(1, "common.count.guests")).toBe("1 гост");
    expect(formatCount(0, "common.count.guests")).toBe("0 гости");
    expect(formatCount(21, "common.count.guests")).toBe("21 гости");
    expect(formatCount(1200, "common.count.firms")).toBe(`1${S}200 фирми`);
    expect(formatNumber(12000)).toBe(`12${S}000`);
  });
});

// Линия setup-home.
describe("formatMonthYear", () => {
  it("месецът и годината, без деня", () => {
    expect(formatMonthYear("2027-09-30")).toBe("септември 2027");
    expect(formatMonthYear("2027-01-31")).toBe("януари 2027");
  });

  it("липсваща или невалидна дата → null", () => {
    expect(formatMonthYear(null)).toBeNull();
    expect(formatMonthYear("2027-02-30")).toBeNull();
  });
});

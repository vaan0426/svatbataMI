// @vitest-environment node
import { describe, expect, it } from "vitest";

import { t } from "@/i18n";
import { describeError } from "@/i18n/errors";
import type { OwnerPage } from "@/lib/api/firmPage";
import { toFailure } from "@/lib/api/core";

import {
  moneyInput,
  parseDetailsForm,
  parseMoney,
  parseNewFirmForm,
  parsePackageForm,
  parsePlaceForm,
  parseRangeForm,
  placeValues,
  parseWebsite,
} from "./form";
import { monthTitle, monthWeeks, parseMonth, shiftMonth } from "./month";
import { readDone, readMarked, DONE } from "./steps";

function form(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

const errorsOf = (parsed: { ok: boolean; state?: { fieldErrors?: Record<string, string> } }) =>
  Object.keys(parsed.state?.fieldErrors ?? {}).sort();

describe("пари и адрес на сайт", () => {
  it.each([
    ["1 200,50 €", "1200.50"],
    ["500", "500.00"],
    ["0", "0.00"],
    ["007.5", "7.50"],
    ["", null],
  ])("%s → %s", (raw, expected) => {
    expect(parseMoney(raw)).toBe(expected);
  });

  it.each(["-5", "сто", "1.234", "12345678901"])("%s не е сума", (raw) => {
    expect(parseMoney(raw)).toBeUndefined();
  });

  it("сумата от сървъра в полето", () => {
    expect([moneyInput("900.00"), moneyInput("900.50"), moneyInput(null)]).toEqual(["900", "900,50", ""]);
  });

  it("сайт без https:// го получава; друга схема и боклук не минават", () => {
    expect(parseWebsite("primer.bg")).toBe("https://primer.bg");
    expect(parseWebsite(" http://www.primer.bg/za-nas ")).toBe("http://www.primer.bg/za-nas");
    expect(parseWebsite("")).toBe("");
    for (const bad of ["javascript:alert(1)", "ftp://primer.bg", "primer", "два адреса.bg и друг", "https://"]) {
      expect(parseWebsite(bad), bad).toBeNull();
    }
  });
});

describe("формите на страницата", () => {
  it("нова фирма: и трите полета са нужни, името е до 160 знака", () => {
    expect(errorsOf(parseNewFirmForm(form({})))).toEqual(["category", "city", "name"]);
    expect(errorsOf(parseNewFirmForm(form({ name: "а".repeat(161), category: "photo", city: "sofia" })))).toEqual(["name"]);
    const good = parseNewFirmForm(form({ name: "  Фото  ", category: "photo", city: "sofia" }));
    expect(good.ok && good.input).toEqual({ name: "Фото", category: "photo", city: "sofia" });
  });

  it("„Име и място“ праща само своите три полета", () => {
    const parsed = parsePlaceForm(form({ name: "Фото", city: "sofia", address: "", status: "approved" }));
    expect(parsed.ok && parsed.input).toEqual({ name: "Фото", city: "sofia", address: "" });
    expect(errorsOf(parsePlaceForm(form({ name: "", city: "", address: "а".repeat(256) })))).toEqual(["address", "city", "name"]);
  });

  const PLACE = { name: "Фото", city: "sofia", address: "" };

  it("точката тръгва като две числа; празни полета значат „няма точка“", () => {
    const put = parsePlaceForm(form({ ...PLACE, latitude: "42.690123", longitude: "23.32" }));
    expect(put.ok && put.input).toEqual({ ...PLACE, latitude: 42.690123, longitude: 23.32 });
    const none = parsePlaceForm(form({ ...PLACE, latitude: "", longitude: "" }));
    expect(none.ok && none.input).toEqual({ ...PLACE, latitude: null, longitude: null });
  });

  it.each([
    [{ latitude: "42.69" }],
    [{ latitude: "42.69", longitude: "" }],
    [{ latitude: "", longitude: "23.32" }],
    [{ latitude: "тук", longitude: "23.32" }],
    [{ latitude: "42.69", longitude: "Infinity" }],
  ])("половин точка и боклук не тръгват към сървъра: %o", (pin) => {
    const parsed = parsePlaceForm(form({ ...PLACE, ...pin }));
    expect(parsed.ok === false && parsed.state.fieldErrors).toEqual({ latitude: t("errors.placeIncomplete") });
  });

  it("описанието, телефонът, сайтът и цените: празните цени стават null", () => {
    const parsed = parseDetailsForm(form({ description: "Ред 1\r\nРед 2", phone: "0888", website: "primer.bg", price_from: "", price_to: "" }));
    expect(parsed.ok && parsed.input).toEqual({
      description: "Ред 1\nРед 2",
      phone: "0888",
      website: "https://primer.bg",
      price_from: null,
      price_to: null,
    });
  });

  it("цена „до“ под „от“, букви вместо сума и лош сайт се казват до полето", () => {
    const lower = parseDetailsForm(form({ price_from: "500", price_to: "400" }));
    expect(lower.ok === false && lower.state.fieldErrors).toEqual({ price_to: t("errors.byContext.firmPage.price_to") });
    expect(errorsOf(parseDetailsForm(form({ price_from: "евтино", website: "не" })))).toEqual(["price_from", "website"]);
    // Въведеното остава в полетата.
    expect(lower.values.price_from).toBe("500");
  });

  it("услуга: име и цена са нужни; отметката решава дали се вижда", () => {
    expect(errorsOf(parsePackageForm(form({ unit: "year" })))).toEqual(["name", "price", "unit"]);
    const hidden = parsePackageForm(form({ name: "Репортаж", price: "800", unit: "event" }));
    expect(hidden.ok && hidden.input).toEqual({ name: "Репортаж", description: "", price: "800.00", unit: "event", is_active: false });
    const shown = parsePackageForm(form({ name: "Репортаж", price: "800", unit: "hour", is_active: "on" }));
    expect(shown.ok && shown.input.is_active).toBe(true);
  });

  it("услуга „при запитване“: цената и мярката не се четат и не се пращат", () => {
    const parsed = parsePackageForm(form({ name: "Извън града", pricing: "request", price: "боклук", unit: "year" }));
    expect(parsed.ok && parsed.input).toEqual({ name: "Извън града", description: "", price: null, is_active: false });
    // Без избора формата е „с цена“, както досега.
    expect(errorsOf(parsePackageForm(form({ name: "А", pricing: "priced", price: "", unit: "event" })))).toEqual(["price"]);
  });

  it("заети дни: минал, твърде далечен и обърнат период не тръгват", () => {
    const window = { today: "2026-12-29", last_day: "2029-12-29" };
    expect(errorsOf(parseRangeForm(form({ ...window })))).toEqual(["date_from"]);
    const past = parseRangeForm(form({ ...window, date_from: "2026-12-28" }));
    expect(past.ok === false && past.state.fieldErrors?.date_from).toBe(t("firmPage.busy.errors.past"));
    const far = parseRangeForm(form({ ...window, date_from: "2029-12-30" }));
    expect(far.ok === false && far.state.fieldErrors?.date_from).toContain("29 декември 2029");
    expect(errorsOf(parseRangeForm(form({ ...window, date_from: "2027-06-10", date_to: "2027-06-09" })))).toEqual(["date_to"]);
    expect(errorsOf(parseRangeForm(form({ ...window, date_from: "2027-02-30" })))).toEqual(["date_from"]);
    expect(errorsOf(parseRangeForm(form({ ...window, date_from: "2027-06-10", note: "а".repeat(161) })))).toEqual(["note"]);
    const one = parseRangeForm(form({ ...window, date_from: "2027-06-10" }));
    expect(one.ok && one.input).toEqual({ date_from: "2027-06-10" });
  });
});

describe("отказите на сървъра — на български", () => {
  it.each([
    ["firm_limit_reached", "errors.firmLimitReached"],
    ["package_limit_reached", "errors.packageLimitReached"],
    ["page_hidden", "errors.pageHidden"],
    ["page_incomplete", "errors.pageIncomplete"],
    ["page_not_sendable", "errors.pageNotSendable"],
    ["page_not_deletable", "errors.pageNotDeletable"],
  ] as const)("%s", (code, key) => {
    const failure = toFailure(400, { detail: "English", code, missing: ["phone"] });
    expect(describeError(failure, "firmPage").message).toBe(t(key));
  });
});

describe("месецът на календара", () => {
  it("чете само ГГГГ-ММ; боклук → нищо", () => {
    expect(parseMonth("2027-06")).toBe("2027-06");
    expect(parseMonth(["2027-06", "x"])).toBe("2027-06");
    for (const bad of [undefined, "", "2027-13", "2027-6", "1999-01", "2027-06-01", "abc"]) expect(parseMonth(bad), String(bad)).toBeNull();
  });

  it("седмиците тръгват от понеделник; февруари във високосна година има 29 дни", () => {
    const june = monthWeeks("2027-06");
    // 1 юни 2027 г. е вторник.
    expect(june[0]).toEqual([null, "2027-06-01", "2027-06-02", "2027-06-03", "2027-06-04", "2027-06-05", "2027-06-06"]);
    expect(june.every((week) => week.length === 7)).toBe(true);
    const february = monthWeeks("2028-02").flat().filter(Boolean);
    expect(february).toHaveLength(29);
    expect(monthWeeks("2027-02").flat().filter(Boolean)).toHaveLength(28);
    // 1 ноември 2026 г. е неделя — последното място в първата седмица.
    expect(monthWeeks("2026-11")[0]?.[6]).toBe("2026-11-01");
  });

  it("предишен и следващ месец минават и през годината", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(monthTitle("2027-06")).toBe("Юни 2027 г.");
  });
});

describe("бележките от адреса", () => {
  it("само познатите кодове за екрана", () => {
    expect(readDone({ gotovo: DONE.sent }, [DONE.sent])).toBe(t("firmPage.steps.done.sent"));
    expect(readDone({ gotovo: DONE.sent }, [DONE.created])).toBeNull();
    expect(readDone({ gotovo: "<b>" }, [DONE.sent])).toBeNull();
  });

  it("броят отбелязани дни; боклук вместо брой → 0", () => {
    expect(readMarked({ gotovo: DONE.marked, broi: "3", veche: "0" })).toBe("Отбелязани дни: 3.");
    expect(readMarked({ gotovo: DONE.marked, broi: "x", veche: "2" })).toContain("Вече заети: 2");
    expect(readMarked({ gotovo: "drugo", broi: "3" })).toBeNull();
  });
});

describe("placeValues: какво показва формата „Име и място“", () => {
  const live = { name: "Зала Липа", city: { slug: "sofia" }, address: "ул. Липа 1" };
  const asked = { name: "Зала Рози", city: { slug: "varna" }, address: "" };
  const page = (change: unknown) => ({ ...live, change }) as unknown as OwnerPage;

  it("чакаща промяна — чакащото; върната или никаква — страницата", () => {
    expect(placeValues(page({ ...asked, state: "waiting" }))).toEqual({ name: "Зала Рози", city: "varna", address: "" });
    for (const change of [{ ...asked, state: "returned" }, null, undefined]) {
      expect(placeValues(page(change))).toEqual({ name: "Зала Липа", city: "sofia", address: "ул. Липа 1" });
    }
  });
});

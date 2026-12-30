// @vitest-environment node
// Проверката на изпратената форма: всичко пратено е непроверено.
import { describe, expect, it } from "vitest";

import { t } from "@/i18n";

import { parseSetupForm } from "./parse";

const options = { today: "2026-12-29", citySlugs: ["sofia", "plovdiv"] };

function parse(entries: Array<[string, string]>, extra: Partial<typeof options> = {}) {
  const data = new FormData();
  for (const [key, value] of entries) data.append(key, value);
  return parseSetupForm(data, { ...options, ...extra });
}

const when = (kind: string, ...rest: Array<[string, string]>) => parse([["when", kind], ...rest]);
const errorText = (key: Parameters<typeof t>[0]) => t(key);

describe("град, гости, бюджет и имена", () => {
  it("пипат се само частите от формата", () => {
    expect(parse([["city", "sofia"]])).toMatchObject({ patch: { city: "sofia" }, errors: {} });
    expect(Object.keys(parse([["city", "sofia"]]).patch)).toEqual(["city"]);
    expect(Object.keys(parse([["bride", ""]]).patch)).toEqual(["bride"]);
    expect(parse([]).patch).toEqual({});
  });

  it("празно поле изчиства отговора", () => {
    const parsed = parse([["city", ""], ["guests_from", ""], ["guests_to", ""], ["budget_from", ""], ["budget_to", ""], ["bride", "  "], ["groom", ""]]);
    expect(parsed.errors).toEqual({});
    expect(parsed.patch).toEqual({
      city: null,
      guestsFrom: null,
      guestsTo: null,
      budgetFrom: null,
      budgetTo: null,
      bride: null,
      groom: null,
    });
  });

  it("непознат град се отказва; без списък се приема само по вид", () => {
    expect(parse([["city", "ruse"]]).errors).toEqual({ city: errorText("setup.errors.city") });
    expect(parse([["city", "ruse"]], { citySlugs: null as never }).patch.city).toBe("ruse");
    expect(parse([["city", "../x"]], { citySlugs: null as never }).errors).toHaveProperty("city");
  });

  it("числата приемат интервали и „€“; само едното стига", () => {
    expect(parse([["budget_from", ""], ["budget_to", "15 000 €"]]).patch).toEqual({ budgetFrom: null, budgetTo: 15000 });
    expect(parse([["guests_from", "80"], ["guests_to", ""]]).patch).toEqual({ guestsFrom: 80, guestsTo: null });
    expect(parse([["guests_from", "120"], ["guests_to", "120"]]).errors).toEqual({});
  });

  it.each(["0", "-5", "към сто", "1.5", "8 000,50", "100000", "1e3"])("гости „%s“ → грешка под полето", (value) => {
    expect(parse([["guests_to", value]]).errors).toEqual({ guests_to: errorText("setup.errors.guests") });
  });

  it("твърде голям бюджет се отказва", () => {
    expect(parse([["budget_from", "10000000"]]).errors).toEqual({ budget_from: errorText("setup.errors.budget") });
    expect(parse([["budget_from", "9999999"]]).errors).toEqual({});
  });

  it("„до“ по-малко от „от“ → грешка под „до“, написаното остава", () => {
    const parsed = parse([["guests_from", "200"], ["guests_to", "100"], ["budget_from", "9"], ["budget_to", "8"]]);
    expect(parsed.errors).toEqual({
      guests_to: errorText("setup.errors.upsideDown"),
      budget_to: errorText("setup.errors.upsideDown"),
    });
    expect(parsed.fields).toMatchObject({ guests_from: "200", guests_to: "100" });
  });

  it("имената: само букви; без имейл, телефон и много дълги", () => {
    expect(parse([["bride", " Ана   Мария "], ["groom", "Жан-Пол"]]).patch).toEqual({ bride: "Ана Мария", groom: "Жан-Пол" });
    for (const bad of ["ana@primer.bg", "0888111222", "Ана <b>", "Ана2"]) {
      expect(parse([["bride", bad]]).errors, bad).toEqual({ bride: errorText("setup.errors.name") });
    }
    expect(parse([["groom", "а".repeat(41)]]).errors).toEqual({ groom: errorText("setup.errors.nameLong") });
  });
});

describe("„Кога“", () => {
  it("„Още не знаем“ и непознат избор", () => {
    expect(when("unknown").patch.when).toEqual({ kind: "unknown" });
    expect(when("tomorrow").errors).toEqual({ when: errorText("setup.errors.when") });
  });

  it("полетата на неизбрания вариант не се четат, дори да са пратени и сгрешени", () => {
    const parsed = when("month", ["month", "2027-06"], ["date", "минало"], ["day", "2000-01-01"], ["period_from", "x"], ["season", "monsoon"], ["year", "1"]);
    expect(parsed.errors).toEqual({});
    expect(parsed.patch.when).toEqual({ kind: "month", month: "2027-06" });
  });

  it("точна дата: днес минава, вчера и твърде далеч — не", () => {
    expect(when("date", ["date", "2026-12-29"]).patch.when).toEqual({ kind: "date", date: "2026-12-29" });
    expect(when("date", ["date", ""]).patch.when).toEqual({ kind: "unknown" });
    expect(when("date", ["date", "2026-12-28"]).errors).toEqual({ date: errorText("setup.errors.datePassed") });
    expect(when("date", ["date", "2027-02-30"]).errors).toEqual({ date: errorText("setup.errors.date") });
    expect(when("date", ["date", "2207-06-12"]).errors).toEqual({ date: errorText("setup.errors.dateFar") });
  });

  it("няколко дати: по ред, без повторения; една е точна дата", () => {
    expect(when("dates", ["day", "2027-06-19"], ["day", ""], ["day", "2027-06-12"], ["day", "2027-06-19"]).patch.when).toEqual({
      kind: "dates",
      dates: ["2027-06-12", "2027-06-19"],
    });
    expect(when("dates", ["day", ""], ["day", "2027-06-12"]).patch.when).toEqual({ kind: "date", date: "2027-06-12" });
    expect(when("dates", ["day", ""], ["day", ""]).patch.when).toEqual({ kind: "unknown" });
    expect(when("dates", ["day", "2027-06-12"], ["day", "2020-01-01"]).errors).toEqual({
      day_1: errorText("setup.errors.datePassed"),
    });
  });

  it("повече от пет дати се отказват", () => {
    const days = ["01", "02", "03", "04", "05", "06"].map((day): [string, string] => ["day", `2027-06-${day}`]);
    expect(when("dates", ...days).errors).toEqual({ day_0: errorText("setup.errors.tooManyDates") });
  });

  it("период: двата края, по ред", () => {
    expect(when("period", ["period_from", "2027-05-01"], ["period_to", "2027-06-30"]).patch.when).toEqual({
      kind: "period",
      from: "2027-05-01",
      to: "2027-06-30",
    });
    expect(when("period", ["period_from", ""], ["period_to", ""]).patch.when).toEqual({ kind: "unknown" });
    expect(when("period", ["period_from", "2027-05-01"], ["period_to", ""]).errors).toEqual({
      period_to: errorText("setup.errors.periodOpen"),
    });
    expect(when("period", ["period_from", "2027-06-01"], ["period_to", "2027-05-01"]).errors).toEqual({
      period_to: errorText("setup.errors.periodUpsideDown"),
    });
    expect(when("period", ["period_from", "2020-06-01"], ["period_to", "2027-05-01"]).errors).toEqual({
      period_from: errorText("setup.errors.datePassed"),
    });
  });

  it("период от един ден е точната дата — както една възможна дата", () => {
    const parsed = when("period", ["period_from", "2027-06-05"], ["period_to", "2027-06-05"]);
    expect(parsed.errors).toEqual({});
    expect(parsed.patch.when).toEqual({ kind: "date", date: "2027-06-05" });
    // Минал ден си остава грешка и под двете полета.
    expect(Object.keys(when("period", ["period_from", "2020-06-05"], ["period_to", "2020-06-05"]).errors)).toEqual([
      "period_from",
      "period_to",
    ]);
  });

  it("месец: само от списъка", () => {
    expect(when("month", ["month", "2026-12"]).errors).toEqual({});
    expect(when("month", ["month", "2029-12"]).errors).toEqual({});
    for (const bad of ["2030-01", "юни"]) {
      expect(when("month", ["month", bad]).errors, bad).toEqual({ month: errorText("setup.errors.month") });
    }
    // Миналият месец (записан отдавна) се казва с истинската причина.
    expect(when("month", ["month", "2026-11"]).errors).toEqual({ month: errorText("setup.errors.monthPassed") });
  });

  it("сезони: по реда на годината; годината може да е неизвестна", () => {
    expect(when("seasons", ["season", "autumn"], ["season", "summer"], ["year", "2027"]).patch.when).toEqual({
      kind: "seasons",
      seasons: ["summer", "autumn"],
      year: 2027,
    });
    expect(when("seasons", ["season", "summer"], ["year", ""]).patch.when).toEqual({ kind: "seasons", seasons: ["summer"], year: null });
    expect(when("seasons", ["year", ""]).patch.when).toEqual({ kind: "unknown" });
  });

  it("сезони: грешките", () => {
    expect(when("seasons", ["year", "2027"]).errors).toEqual({ season: errorText("setup.errors.seasonMissing") });
    expect(when("seasons", ["season", "monsoon"]).errors).toEqual({ season: errorText("setup.errors.season") });
    expect(when("seasons", ["season", "summer"], ["year", "2035"]).errors).toEqual({ year: errorText("setup.errors.year") });
    // На 29 декември 2026 г. лятото на 2026 г. е минало, а зимата — не.
    expect(when("seasons", ["season", "summer"], ["year", "2026"]).errors).toEqual({
      season: errorText("setup.errors.seasonPassed"),
    });
    expect(when("seasons", ["season", "winter"], ["year", "2026"]).errors).toEqual({});
  });

  it("през януари и февруари още може да се избере текущата зима", () => {
    const inMonth = (today: string, season: string) =>
      parse([["when", "seasons"], ["season", season], ["year", "2026"]], { today });
    for (const today of ["2027-01-01", "2027-02-28"]) {
      expect(inMonth(today, "winter").errors, today).toEqual({});
      expect(inMonth(today, "summer").errors, today).toEqual({ season: errorText("setup.errors.seasonPassed") });
    }
    expect(inMonth("2027-03-01", "winter").errors).toEqual({ season: errorText("setup.errors.seasonPassed") });
  });
});

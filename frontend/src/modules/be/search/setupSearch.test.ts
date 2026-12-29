// Отговорите от настройката → търсенето: само това, което то разбира.
import { describe, expect, it } from "vitest";

import { EMPTY_ANSWERS, type SetupAnswers, type SetupWhen } from "../../mg/setup/answers";

import { searchFromSetup } from "./setupSearch";

const today = "2026-12-29";
const href = (answers: Partial<SetupAnswers>, withVenues = true) =>
  searchFromSetup({ ...EMPTY_ANSWERS, ...answers }, { today, withVenues });

describe("searchFromSetup", () => {
  it("празно: само ресторантите", () => {
    expect(href({})).toBe("/tarsene?category=venue");
  });

  it("градът и по-големият брой гости; само „от“ — него", () => {
    expect(href({ city: "sofia", guestsFrom: 80, guestsTo: 120 })).toBe("/tarsene?city=sofia&category=venue&seats=120");
    expect(href({ guestsFrom: 80 })).toBe("/tarsene?category=venue&seats=80");
  });

  it("ден само при точно една дата, която не е минала", () => {
    expect(href({ when: { kind: "date", date: "2027-06-12" } })).toBe("/tarsene?category=venue&free_on=2027-06-12");
    expect(href({ when: { kind: "date", date: "2026-01-12" } })).toBe("/tarsene?category=venue");
  });

  it.each<SetupWhen>([
    { kind: "dates", dates: ["2027-06-12", "2027-06-19"] },
    { kind: "period", from: "2027-05-01", to: "2027-06-30" },
    { kind: "month", month: "2027-06" },
    { kind: "seasons", seasons: ["summer"], year: 2027 },
  ])("$kind не отсява по ден", (when) => {
    expect(href({ when })).toBe("/tarsene?category=venue");
  });

  it("бюджетът никога не става цена на куверт, имената не влизат в адреса", () => {
    expect(href({ budgetFrom: 10000, budgetTo: 15000, bride: "Елена", groom: "Георги" })).toBe("/tarsene?category=venue");
  });

  it("затворен вид „Ресторанти“: без вид и без гости", () => {
    expect(href({ city: "sofia", guestsTo: 120, when: { kind: "date", date: "2027-06-12" } }, false)).toBe(
      "/tarsene?city=sofia&free_on=2027-06-12",
    );
  });
});

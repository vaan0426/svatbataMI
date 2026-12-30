// @vitest-environment node
import { describe, expect, it } from "vitest";

import { t } from "@/i18n";

import { EMPTY_ANSWERS, type SetupAnswers, type SetupWhen } from "./answers";
import { formValuesFromAnswers, formValuesFromInput, weddingFromAnswers } from "./toWedding";

const context = { today: "2026-12-29", citySlugs: ["plovdiv"] };
const made = (answers: Partial<SetupAnswers>) => weddingFromAnswers({ ...EMPTY_ANSWERS, ...answers }, context);
const when = (value: SetupWhen) => made({ when: value });

describe("отговорите → сватба", () => {
  it("пълните отговори тръгват изцяло", () => {
    const { input, skipped, savable } = made({
      city: "plovdiv",
      guestsFrom: 80,
      guestsTo: 120,
      budgetFrom: 8000,
      budgetTo: 12000,
      bride: "Калина",
      groom: "Стоян",
    });
    expect(input).toEqual({
      title: "Калина и Стоян",
      city: "plovdiv",
      guests_from: 80,
      expected_guests: 120,
      budget_from: 8000,
      budget_total: 12000,
    });
    expect(skipped).toEqual([]);
    expect(savable).toBe(true);
  });

  it.each([
    [{ city: "gone" }, "city"],
    [{ guestsFrom: 80 }, "guestsTo"],
    [{ budgetFrom: 8000 }, "budgetTo"],
    [{ bride: "Калина" }, "nameMissing"],
  ] as const)("%o не се преправя, а се казва", (answers, skipped) => {
    const result = made(answers);
    expect(result.skipped).toEqual([skipped]);
    expect(result.input).toEqual({ title: t("answers.title") });
    expect(result.savable).toBe(false);
  });

  it("всеки вид „кога“", () => {
    expect(when({ kind: "date", date: "2027-06-12" }).input).toMatchObject({ date: "2027-06-12", date_form: "" });
    expect(when({ kind: "month", month: "2027-02" }).input).toMatchObject({ date: "2027-02-28", date_month_only: true });
    expect(when({ kind: "dates", dates: ["2027-06-12", "2027-06-19"] }).input).toMatchObject({
      date_form: "dates",
      date_choices: ["2027-06-12", "2027-06-19"],
    });
    expect(when({ kind: "period", from: "2027-06-01", to: "2027-07-01" }).input).toMatchObject({
      date_form: "period",
      date_from: "2027-06-01",
      date_to: "2027-07-01",
    });
    expect(when({ kind: "seasons", seasons: ["summer"], year: 2027 }).input).toMatchObject({
      date_form: "seasons",
      date_choices: ["2027-summer"],
    });
  });

  it.each<[SetupWhen, string]>([
    [{ kind: "date", date: "2026-12-28" }, "passed"],
    [{ kind: "month", month: "2026-11" }, "passed"],
    [{ kind: "dates", dates: ["2026-12-01", "2027-06-19"] }, "passed"],
    [{ kind: "period", from: "2026-12-01", to: "2027-06-01" }, "passed"],
    [{ kind: "seasons", seasons: ["autumn"], year: 2026 }, "passed"],
    [{ kind: "seasons", seasons: ["summer"], year: null }, "seasonYear"],
  ])("минало или без година не се праща: %o", (value, skipped) => {
    const result = when(value);
    expect(result.skipped).toEqual([skipped]);
    expect(result.input).toEqual({ title: t("answers.title") });
  });

  it("без списък с градове градът тръгва, както е", () => {
    const answers = { ...EMPTY_ANSWERS, city: "ruse" };
    expect(weddingFromAnswers(answers, { today: "2026-12-29", citySlugs: null }).input.city).toBe("ruse");
  });

  it("формата получава всичко написано — и което не може да се запази само", () => {
    const values = formValuesFromAnswers(
      { ...EMPTY_ANSWERS, guestsFrom: 80, budgetFrom: 9000, when: { kind: "date", date: "2001-01-01" }, city: "gone" },
      ["plovdiv"],
    );
    expect(values).toMatchObject({
      title: t("answers.title"),
      city: "",
      guests_from: "80",
      expected_guests: "",
      budget_from: "9000",
      budget_total: "",
      when: "exact",
      date: "2001-01-01",
    });
  });

  it("чакащите в профила отговори пълнят същата форма", () => {
    const values = formValuesFromInput(
      { title: "А и Б", budget_total: "12000.00", expected_guests: 120, date: "2027-06-30", date_month_only: true },
      null,
    );
    expect(values).toMatchObject({ budget_total: "12000", expected_guests: "120", when: "month", month: "6", month_year: "2027" });
  });
});

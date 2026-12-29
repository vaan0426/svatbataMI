import { describe, expect, it } from "vitest";

import { t } from "@/i18n";
import type { Wedding } from "@/lib/api/types";

import { weddingFailureState } from "./failure";
import { normalizeMoney, parseWeddingForm, weddingFormValues } from "./form";

function form(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

describe("parseWeddingForm", () => {
  it("праща само попълнените полета, които сървърът приема", () => {
    const result = parseWeddingForm(
      form({ title: "  Елена и Георги ", date: "2027-06-14", city: "sofia", expected_guests: "120", budget_total: "8 000,50" }),
    );
    expect(result).toEqual({
      ok: true,
      input: { title: "Елена и Георги", date: "2027-06-14", city: "sofia", expected_guests: 120, budget_total: "8000.50" },
      values: { title: "Елена и Георги", date: "2027-06-14", city: "sofia", expected_guests: "120", budget_total: "8 000,50" },
    });
  });

  it("празна дата и град → null (още не са избрани); празен бюджет → null", () => {
    const result = parseWeddingForm(form({ title: "А", date: "", city: "", expected_guests: "", budget_total: "" }));
    expect(result.ok && result.input).toEqual({ title: "А", date: null, city: null, expected_guests: 0, budget_total: null });
  });

  it("поле, което формата не показва, не се праща", () => {
    const result = parseWeddingForm(form({ title: "А" }));
    expect(result.ok && result.input).toEqual({ title: "А" });
  });

  it("грешките са на български и пазят написаното", () => {
    const result = parseWeddingForm(
      form({ title: "", date: "2027-02-30", city: "Sofia!", expected_guests: "-3", budget_total: "много" }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.state.message).toBe(t("errors.checkFields"));
    expect(result.state.fieldErrors).toEqual({
      title: t("wedding.fields.titleRequired"),
      date: t("wedding.fields.dateInvalid"),
      city: t("errors.fields.city"),
      expected_guests: t("wedding.fields.guestsInvalid"),
      budget_total: t("wedding.fields.budgetInvalid"),
    });
    expect(result.state.values?.budget_total).toBe("много");
  });

  it("твърде дълго име", () => {
    const result = parseWeddingForm(form({ title: "x".repeat(161) }));
    expect(!result.ok && result.state.fieldErrors?.title).toBe(t("wedding.fields.titleTooLong"));
  });
});

describe("normalizeMoney", () => {
  it.each([
    ["8000", "8000"],
    ["8\u00a0000", "8000"],
    ["8000,5", "8000.5"],
    ["", ""],
    ["8.000.00", null],
    ["-1", null],
    ["1.234", null],
  ])("%s → %s", (raw, expected) => {
    expect(normalizeMoney(raw)).toBe(expected);
  });
});

describe("weddingFormValues", () => {
  it("сватбата → стойности за полетата", () => {
    const wedding = {
      id: 1,
      title: "Елена и Георги",
      date: null,
      city: "sofia",
      expected_guests: 120,
      budget_total: "18000.00",
    } as Wedding;
    expect(weddingFormValues(wedding)).toEqual({
      title: "Елена и Георги",
      date: "",
      city: "sofia",
      expected_guests: "120",
      budget_total: "18000",
      guests_from: "",
      budget_from: "",
      when: "unknown",
      month: "",
      month_year: "",
      date_from: "",
      date_to: "",
      season: "",
      date_choices_max: "5",
    });
  });

  it("без право за бюджета полето е празно", () => {
    const wedding = { id: 1, title: "А", date: "2027-01-01", city: null, expected_guests: 0 } as Wedding;
    expect(weddingFormValues(wedding).budget_total).toBe("");
  });
});

describe("weddingFailureState", () => {
  it("всеки отказ с код има свое обяснение", () => {
    expect(weddingFailureState({ ok: false, status: 403, code: "email_not_verified" }).message).toBe(
      t("wedding.refusals.emailNotVerified"),
    );
    expect(weddingFailureState({ ok: false, status: 403, code: "active_wedding_exists" }).message).toBe(
      t("wedding.refusals.activeWeddingExists"),
    );
    expect(weddingFailureState({ ok: false, status: 403, code: "personal_account_required" }).message).toBe(
      t("wedding.refusals.personalAccountRequired"),
    );
    const texts = new Set(
      ["email_not_verified", "active_wedding_exists", "personal_account_required"].map(
        (code) => weddingFailureState({ ok: false, status: 403, code }).message,
      ),
    );
    expect(texts.size).toBe(3);
  });

  it("403 без код — няма право; сървърът спи — спокоен текст; полетата — на български", () => {
    expect(weddingFailureState({ ok: false, status: 403 }).message).toBe(t("wedding.refusals.forbidden"));
    expect(weddingFailureState({ ok: false, status: 0, code: "unreachable" }).message).toBe(t("errors.unreachable"));
    const state = weddingFailureState(
      { ok: false, status: 400, fieldErrors: { date: ["A paid wedding needs a date."] } },
      { date: "" },
    );
    expect(state.fieldErrors).toEqual({ date: t("errors.fields.date") });
    expect(JSON.stringify(state)).not.toContain("paid wedding");
    expect(state.values).toEqual({ date: "" });
  });
});

import { describe, expect, it } from "vitest";

import { t } from "@/i18n";
import { toFailure } from "@/lib/api/core";
import type { BudgetLine } from "@/lib/api/tasks";

import { budgetFailureState } from "./failure";
import { lineValues, parseLineForm, parseTaskLineForm, TITLE_MAX } from "./form";
import { DONE, readStep } from "./view";

function form(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

const LINE = { title: "Букет", category: "flowers", planned: "", agreed: "", paid: "", due_date: "" };

describe("нов разход", () => {
  it("праща само попълненото; запетая и интервали в сумата са позволени", () => {
    const parsed = parseLineForm(form({ ...LINE, planned: "1 200,50", due_date: "2099-05-01" }), "add");
    expect(parsed).toMatchObject({
      ok: true,
      input: { title: "Букет", category: "flowers", planned: "1200.50", due_date: "2099-05-01" },
    });
    expect(parsed.ok && Object.keys(parsed.input).sort()).toEqual(["category", "due_date", "planned", "title"]);
  });

  it("„Виждам го само аз“ праща is_private; отметката за споделяне тук не значи нищо", () => {
    const hidden = parseLineForm(form({ ...LINE, hidden: "on" }), "add");
    expect(hidden.ok && hidden.input.is_private).toBe(true);
    const share = parseLineForm(form({ ...LINE, share: "on" }), "add");
    expect(share.ok && "is_private" in share.input).toBe(false);
  });

  it.each([
    ["title", { title: "" }, "budget.errors.title"],
    ["title", { title: "а".repeat(TITLE_MAX + 1) }, "budget.errors.title"],
    ["category", { category: "" }, "budget.errors.category"],
    // Залата се смята отделно.
    ["category", { category: "venue" }, "budget.errors.category"],
    ["category", { category: "toString" }, "budget.errors.category"],
    ["planned", { planned: "много" }, "budget.errors.amount"],
    ["agreed", { agreed: "-5" }, "budget.errors.amount"],
    ["paid", { paid: "1,234" }, "budget.errors.amount"],
    ["due_date", { due_date: "2099-02-30" }, "budget.errors.due"],
  ] as const)("грешно поле %s (%o) не се праща, а попълненото остава", (field, extra, text) => {
    const data = { ...LINE, ...extra };
    const parsed = parseLineForm(form(data), "add");
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.state.fieldErrors).toEqual({ [field]: t(text) });
    expect(parsed.state.message).toBe(t("errors.checkFields"));
    expect(parsed.state.values?.title).toBe(data.title);
  });
});

describe("промяна", () => {
  it("празна сума става 0, а празна дата маха срока", () => {
    const parsed = parseLineForm(form({ ...LINE, agreed: "300" }), "edit");
    expect(parsed.ok && parsed.input).toEqual({
      title: "Букет",
      category: "flowers",
      planned: "0",
      agreed: "300",
      paid: "0",
      due_date: null,
    });
  });

  it("споделянето праща is_private: false; скрит ред не се прави скрит наново", () => {
    const shared = parseLineForm(form({ ...LINE, share: "on" }), "edit");
    expect(shared.ok && shared.input.is_private).toBe(false);
    const hidden = parseLineForm(form({ ...LINE, hidden: "on" }), "edit");
    expect(hidden.ok && "is_private" in hidden.input).toBe(false);
  });

  it("ред от задача не праща име, вид и договорена цена, каквото и да дойде с формата", () => {
    const data = form({ ...LINE, planned: "500", agreed: "9999", share: "on", paid: "", due_date: "" });
    const parsed = parseTaskLineForm(data);
    expect(parsed.ok && parsed.input).toEqual({ planned: "500", paid: "0", due_date: null });
  });

  it("записаният ред влиза във формата с български числа, а нулата — като празно поле", () => {
    const line: BudgetLine = {
      id: 1,
      category: "dj",
      title: "DJ",
      planned: "1200.00",
      agreed: "0.00",
      paid: "200.50",
      due_date: null,
      task: null,
      is_private: false,
    };
    expect(lineValues(line)).toEqual({
      title: "DJ",
      category: "dj",
      planned: "1200",
      agreed: "",
      paid: "200,50",
      due_date: "",
    });
  });
});

describe("отказ на сървъра", () => {
  it.each([
    [403, { code: "no_personal_list", detail: "Start." }, "budget.refusals.noPersonalList"],
    [403, { code: "venue_not_a_row", detail: "Venue." }, "budget.refusals.venue"],
    [403, { detail: "No." }, "budget.refusals.forbidden"],
    [403, { code: "email_not_verified" }, "errors.emailNotVerified"],
  ] as const)("%s %o → български текст", (status, body, text) => {
    expect(budgetFailureState(toFailure(status, body)).message).toBe(t(text));
  });

  it("грешка по поле излиза на полето, без английския текст на сървъра", () => {
    const state = budgetFailureState(toFailure(400, { is_private: ["A shared cost cannot be made private."] }));
    expect(state.fieldErrors?.is_private).toBe(t("budget.errors.private"));
  });
});

describe("стъпките в адреса", () => {
  it("чете номера на реда; боклук не е номер", () => {
    expect(readStep({ promyana: "7" }).edit).toBe(7);
    expect(readStep({ iztrivane: ["8", "9"] }).remove).toBe(8);
    for (const raw of ["0", "-1", "1.5", "abc", "9".repeat(20)]) {
      expect(readStep({ promyana: raw, iztrivane: raw })).toMatchObject({ edit: null, remove: null });
    }
  });

  it("бележка само за познат код", () => {
    expect(readStep({ gotovo: DONE.deleted, hod: "a1" })).toMatchObject({ note: t("budget.done.deleted"), turn: "a1" });
    expect(readStep({ gotovo: DONE.missing }).missing).toBe(true);
    for (const code of ["toString", "x", ""]) {
      expect(readStep({ gotovo: code, hod: "a1" })).toMatchObject({ note: null, turn: undefined });
    }
  });
});

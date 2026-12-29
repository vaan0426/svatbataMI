import { beforeEach, describe, expect, it, vi } from "vitest";

import { dictionary, t } from "@/i18n";
import { toFailure } from "@/lib/api/core";
import type { FormState } from "@/lib/forms";

// Действията на двойката по сделките и четенето на формите: кой стига до сървъра, какво му се
// праща и как се казва всеки отказ.

const api = vi.hoisted(() => ({
  markCoupleSum: vi.fn(),
  confirmCoupleMark: vi.fn(),
  takeBackCoupleMark: vi.fn(),
  cancelCoupleDeal: vi.fn(),
}));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ getSession: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
const cache = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/cache", () => cache);
const navigation = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));
vi.mock("next/navigation", () => navigation);

import { cancelDealAction, confirmMarkAction, markSumAction, takeBackMarkAction } from "./couple/actions";
import { amountInput, parseAmount, parseCancelForm, parseMarkForm } from "./shared/form";
import { readDealStep } from "./shared/steps";

type Action = (prev: FormState, data: FormData) => Promise<FormState>;

const IDS = { wedding: "7", deal: "2", instalment: "3", mark: "32" };
const MARK = { ...IDS, amount: "1 200,50", moved_on: "2026-01-15", note: " по банка " };
const CANCEL = { ...IDS, reason: "Отлагаме." };

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

const WRITES: Array<[string, Action, Record<string, string>]> = [
  ["отбелязване", markSumAction, MARK],
  ["потвърждаване", confirmMarkAction, IDS],
  ["връщане", takeBackMarkAction, IDS],
  ["отмяна", cancelDealAction, CANCEL],
];

const ALL_CALLS = () => [api.markCoupleSum, api.confirmCoupleMark, api.takeBackCoupleMark, api.cancelCoupleDeal];

beforeEach(() => {
  vi.clearAllMocks();
  session.getSession.mockResolvedValue({ isDemo: false });
  session.getAccessToken.mockResolvedValue("at");
  for (const call of ALL_CALLS()) call.mockResolvedValue({ ok: true, data: {} });
});

describe("кой стига до сървъра", () => {
  it.each(WRITES)("%s: пробният профил и човек без вход не пращат нищо", async (_name, action, values) => {
    session.getSession.mockResolvedValue({ isDemo: true });
    expect((await action({}, form(values))).message).toBe(t("errors.demoReadOnly"));
    session.getSession.mockResolvedValue(null);
    expect((await action({}, form(values))).message).toBe(t("errors.signInNeeded"));
    for (const call of ALL_CALLS()) expect(call).not.toHaveBeenCalled();
  });

  it.each(WRITES)("%s: подменен номер не стига до сървъра", async (_name, action, values) => {
    for (const bad of ["", "0", "-1", "2/../3", "abc"]) {
      expect((await action({}, form({ ...values, deal: bad }))).ok).toBe(false);
    }
    for (const call of ALL_CALLS()) expect(call).not.toHaveBeenCalled();
  });
});

describe("успешен запис", () => {
  it.each([
    ["otbelyazano", markSumAction, MARK],
    ["potvardeno", confirmMarkAction, IDS],
    ["varnato", takeBackMarkAction, IDS],
    ["otmeneno", cancelDealAction, CANCEL],
  ] as const)("връща на картона с бележка „%s“", async (code, action, values) => {
    await expect(action({}, form(values))).rejects.toThrow(`redirect:/moyata-svatba/sdelki/2?gotovo=${code}`);
    // The browser's "back" must not show the old amounts.
    expect(cache.refresh).toHaveBeenCalledTimes(1);
  });

  it("праща точно прочетеното", async () => {
    await expect(markSumAction({}, form(MARK))).rejects.toThrow("redirect:");
    expect(api.markCoupleSum).toHaveBeenCalledWith("at", 7, 2, 3, {
      amount: "1200.50",
      moved_on: "2026-01-15",
      note: "по банка",
    });
    await expect(cancelDealAction({}, form(CANCEL))).rejects.toThrow("redirect:");
    expect(api.cancelCoupleDeal).toHaveBeenCalledWith("at", 7, 2, "Отлагаме.");
    await expect(takeBackMarkAction({}, form(IDS))).rejects.toThrow("redirect:");
    expect(api.takeBackCoupleMark).toHaveBeenCalledWith("at", 7, 2, 3, 32);
  });
});

describe("отказите на сървъра", () => {
  const refuse = (call: ReturnType<typeof vi.fn>, status: number, body: unknown) =>
    call.mockResolvedValue(toFailure(status, body));

  it("повече от остатъка: грешката стои до сумата, а остатъкът се чете наново", async () => {
    refuse(api.markCoupleSum, 400, { code: "over_instalment", detail: "Still unmarked: 5 EUR." });
    const state = await markSumAction({}, form(MARK));
    expect(state.fieldErrors).toEqual({ amount: t("deals.errors.overInstalment") });
    expect(state.message).toBe(t("errors.checkFields"));
    expect(state.values?.amount).toBe("1 200,50");
    expect(cache.refresh).toHaveBeenCalledTimes(1);
  });

  it("грешките по полета от сървъра са на български, всяка до своето поле", async () => {
    refuse(api.markCoupleSum, 400, { amount: ["x"], moved_on: ["This day has not come yet."], note: ["x"] });
    const state = await markSumAction({}, form(MARK));
    expect(state.fieldErrors).toEqual({
      amount: t("deals.errors.amount"),
      moved_on: t("deals.errors.movedOn"),
      note: t("deals.errors.note"),
    });
    refuse(api.cancelCoupleDeal, 400, { reason: ["x"] });
    expect((await cancelDealAction({}, form(CANCEL))).fieldErrors).toEqual({ reason: t("deals.errors.reason") });
  });

  it.each([
    ["deal_cancelled", 400, "deals.errors.cancelled"],
    ["mark_confirmed", 400, "deals.errors.markConfirmed"],
    ["own_mark", 400, "deals.errors.ownMark"],
    ["not_your_mark", 400, "deals.errors.notYourMark"],
    ["couple_only", 403, "deals.errors.coupleOnly"],
    ["email_not_verified", 403, "errors.emailNotVerified"],
    ["demo_read_only", 403, "errors.demoReadOnly"],
  ] as const)("код %s", async (code, status, key) => {
    refuse(api.confirmCoupleMark, status, { code, detail: "English text" });
    expect((await confirmMarkAction({}, form(IDS))).message).toBe(t(key));
  });

  it("404: вноската или отметката вече я няма", async () => {
    refuse(api.markCoupleSum, 404, { detail: "Not found." });
    expect((await markSumAction({}, form(MARK))).message).toBe(t("deals.errors.instalmentGone"));
    refuse(api.takeBackCoupleMark, 404, { detail: "Not found." });
    expect((await takeBackMarkAction({}, form(IDS))).message).toBe(t("deals.errors.markGone"));
    refuse(api.cancelCoupleDeal, 404, { detail: "Not found." });
    expect((await cancelDealAction({}, form(CANCEL))).message).toBe(t("errors.notFound"));
  });
});

describe("четенето на формите", () => {
  it("сумата", () => {
    expect(parseAmount("300")).toBe("300.00");
    expect(parseAmount("300,5")).toBe("300.50");
    expect(parseAmount("1 200,50 €")).toBe("1200.50");
    expect(parseAmount("0,01")).toBe("0.01");
    for (const bad of ["", "0", "0,00", "-5", "abc", "1,234", "1.2.3", "12345678901"]) expect(parseAmount(bad)).toBeNull();
    expect(amountInput("900.00")).toBe("900");
    expect(amountInput("849.50")).toBe("849,50");
  });

  it("денят не е в бъдещето; бележката е до 200 знака", () => {
    const check = (moved_on: string, note = "") =>
      parseMarkForm(form({ amount: "1", moved_on, note }), "2026-12-29");
    expect(check("2026-12-29").ok).toBe(true);
    for (const bad of ["2026-12-30", "", "2026-02-30", "29.12.2026"]) expect(check(bad).ok).toBe(false);
    expect(check("2026-12-29", "а".repeat(200)).ok).toBe(true);
    expect(check("2026-12-29", "а".repeat(201)).ok).toBe(false);
  });

  it("причината за отмяна е задължителна и до 2000 знака", () => {
    for (const bad of ["", "   ", "а".repeat(2001)]) expect(parseCancelForm(form({ reason: bad })).ok).toBe(false);
    expect(parseCancelForm(form({ reason: "а".repeat(2000) })).ok).toBe(true);
  });

  it("стъпките от адреса", () => {
    expect(readDealStep({ promyana: "suma-3" })).toEqual({ kind: "mark", instalment: 3 });
    expect(readDealStep({ promyana: "potvardi-32" })).toEqual({ kind: "confirm", mark: 32 });
    expect(readDealStep({ iztrivane: ["33"] })).toEqual({ kind: "takeBack", mark: 33 });
    expect(readDealStep({ promyana: "otmyana" })).toEqual({ kind: "cancel" });
    for (const query of [{}, { promyana: "suma-0" }, { promyana: "suma-x" }, { iztrivane: "-1" }]) {
      expect(readDealStep(query)).toBeNull();
    }
  });
});

describe("думите за парите", () => {
  it("нищо в екраните на сделките не казва „платено“ или „получено“", () => {
    expect(JSON.stringify(dictionary.deals)).not.toMatch(/плате|платен|плащан|получен/i);
  });
});

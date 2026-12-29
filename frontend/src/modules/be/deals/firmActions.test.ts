import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import { toFailure } from "@/lib/api/core";
import type { FormState } from "@/lib/forms";

// Действията на фирмата по сделките: кой стига до сървъра, какво му се праща и накъде води.

const api = vi.hoisted(() => ({
  markFirmSum: vi.fn(),
  confirmFirmMark: vi.fn(),
  takeBackFirmMark: vi.fn(),
  cancelFirmDeal: vi.fn(),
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

import { cancelFirmDealAction, confirmFirmMarkAction, markFirmSumAction, takeBackFirmMarkAction } from "./firm/actions";

type Action = (prev: FormState, data: FormData) => Promise<FormState>;

const IDS = { business: "5", deal: "2", instalment: "3", mark: "32" };
const MARK = { ...IDS, amount: "1 200,50", moved_on: "2026-01-15", note: " по банка " };
const CANCEL = { ...IDS, reason: "Болен съм." };

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

const WRITES: Array<[string, Action, Record<string, string>]> = [
  ["отбелязване", markFirmSumAction, MARK],
  ["потвърждаване", confirmFirmMarkAction, IDS],
  ["връщане", takeBackFirmMarkAction, IDS],
  ["отмяна", cancelFirmDealAction, CANCEL],
];

const ALL_CALLS = () => [api.markFirmSum, api.confirmFirmMark, api.takeBackFirmMark, api.cancelFirmDeal];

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
      expect((await action({}, form({ ...values, business: bad }))).ok).toBe(false);
    }
    for (const call of ALL_CALLS()) expect(call).not.toHaveBeenCalled();
  });
});

describe("успешен запис", () => {
  it.each([
    ["otbelyazano", markFirmSumAction, MARK],
    ["potvardeno", confirmFirmMarkAction, IDS],
    ["varnato", takeBackFirmMarkAction, IDS],
    ["otmeneno", cancelFirmDealAction, CANCEL],
  ] as const)("връща на картона на фирмата с „%s“", async (code, action, values) => {
    await expect(action({}, form(values))).rejects.toThrow(`redirect:/moyata-firma/5/sdelki/2?gotovo=${code}`);
    // The browser's "back" must not show the old amounts.
    expect(cache.refresh).toHaveBeenCalledTimes(1);
  });

  it("праща прочетеното: сумата с точка, деня и бележката без излишни интервали", async () => {
    await expect(markFirmSumAction({}, form(MARK))).rejects.toThrow("redirect:");
    expect(api.markFirmSum).toHaveBeenCalledWith("at", 5, 2, 3, {
      amount: "1200.50",
      moved_on: "2026-01-15",
      note: "по банка",
    });
  });
});

describe("грешки и откази", () => {
  it("грешна сума и ден в бъдещето — до полетата, без заявка", async () => {
    const state = await markFirmSumAction({}, form({ ...MARK, amount: "0", moved_on: "2999-01-01" }));
    expect(state.fieldErrors).toEqual({ amount: t("deals.errors.amount"), moved_on: t("deals.errors.movedOn") });
    expect(state.values).toMatchObject({ amount: "0" });
    expect(api.markFirmSum).not.toHaveBeenCalled();
  });

  it("отмяна без причина не стига до сървъра", async () => {
    const state = await cancelFirmDealAction({}, form({ ...CANCEL, reason: "   " }));
    expect(state.fieldErrors).toEqual({ reason: t("deals.errors.reason") });
    expect(api.cancelFirmDeal).not.toHaveBeenCalled();
  });

  it("твърде голяма сума: отказът стои до полето и остатъкът се чете наново", async () => {
    api.markFirmSum.mockResolvedValue(toFailure(400, { detail: "x", code: "over_instalment" }));
    const state = await markFirmSumAction({}, form(MARK));
    expect(state.fieldErrors?.amount).toBe(t("deals.errors.overInstalment"));
    expect(cache.refresh).toHaveBeenCalled();
  });

  it.each([
    ["mark_confirmed", "deals.errors.markConfirmed"],
    ["own_mark", "deals.errors.ownMark"],
    ["not_your_mark", "deals.errors.notYourMark"],
    ["deal_cancelled", "deals.errors.cancelled"],
    ["email_not_verified", "errors.emailNotVerified"],
  ] as const)("отказ %s се казва на български", async (code, key) => {
    api.confirmFirmMark.mockResolvedValue(toFailure(code === "email_not_verified" ? 403 : 400, { detail: "x", code }));
    expect((await confirmFirmMarkAction({}, form(IDS))).message).toBe(t(key));
  });

  it("изчезнала отметка", async () => {
    api.takeBackFirmMark.mockResolvedValue(toFailure(404, { detail: "Not found." }));
    expect((await takeBackFirmMarkAction({}, form(IDS))).message).toBe(t("deals.errors.markGone"));
  });
});

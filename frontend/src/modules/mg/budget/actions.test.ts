import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import { toFailure } from "@/lib/api/core";
import type { FormState } from "@/lib/forms";
import { BUDGET_PATH } from "@/lib/routes";

const api = vi.hoisted(() => ({ createBudgetLine: vi.fn(), updateBudgetLine: vi.fn(), deleteBudgetLine: vi.fn() }));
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

import { addLineAction, deleteLineAction, updateLineAction, updateTaskLineAction } from "./actions";

type Action = (prev: FormState, data: FormData) => Promise<FormState>;

const IDS = { wedding: "7", line: "21" };
const LINE = { ...IDS, title: "Пръстени за изненада", category: "gifts", planned: "900" };

const WRITES: Array<[string, Action, Record<string, string>]> = [
  ["нов разход", addLineAction, LINE],
  ["промяна", updateLineAction, LINE],
  ["промяна на ред от задача", updateTaskLineAction, LINE],
  ["триене", deleteLineAction, IDS],
];

function form(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

function signedIn(isDemo = false) {
  session.getSession.mockResolvedValue({ isDemo });
  session.getAccessToken.mockResolvedValue("at");
}

const written = () => Object.values(api).reduce((sum, fn) => sum + fn.mock.calls.length, 0);
const target = async (run: Promise<FormState>) =>
  new URL((await run.then(() => "", (error: Error) => error.message)).replace("redirect:", ""), "http://x");

beforeEach(() => {
  vi.clearAllMocks();
  signedIn();
  for (const fn of Object.values(api)) fn.mockResolvedValue({ ok: true, data: {} });
});

describe("кой може да пише", () => {
  it.each(WRITES)("пробният профил — %s: отказ на сайта, без заявка", async (_name, action, data) => {
    signedIn(true);
    expect(await action({}, form(data))).toMatchObject({ ok: false, message: t("errors.demoReadOnly") });
    expect(written()).toBe(0);
  });

  it.each(WRITES)("без вход — %s: без заявка", async (_name, action, data) => {
    session.getSession.mockResolvedValue(null);
    expect(await action({}, form(data))).toMatchObject({ ok: false, message: t("errors.signInNeeded") });
    expect(written()).toBe(0);
  });

  it.each(WRITES)("боклук вместо номер — %s: без заявка", async (_name, action, data) => {
    const state = await action({}, form({ ...data, wedding: "7/../8" }));
    expect(state.ok).toBe(false);
    expect(written()).toBe(0);
  });
});

describe("запис", () => {
  it("новият разход се праща и екранът се чете наново; в адреса няма нищо за него", async () => {
    const url = await target(addLineAction({}, form({ ...LINE, hidden: "on" })));
    expect(api.createBudgetLine).toHaveBeenCalledWith("at", 7, {
      title: "Пръстени за изненада",
      category: "gifts",
      planned: "900",
      is_private: true,
    });
    expect(cache.refresh).toHaveBeenCalled();
    expect(url.pathname).toBe(BUDGET_PATH);
    expect([...url.searchParams.keys()]).toEqual(["gotovo", "hod"]);
    expect(url.searchParams.get("gotovo")).toBe("vpisan");
  });

  it("грешна сума: нищо не се праща, попълненото остава", async () => {
    const state = await addLineAction({}, form({ ...LINE, planned: "евтино" }));
    expect(state.fieldErrors?.planned).toBe(t("budget.errors.amount"));
    expect(state.values).toMatchObject({ title: LINE.title, planned: "евтино" });
    expect(written()).toBe(0);
  });

  it.each([
    ["промяна", updateLineAction, "zapisan"],
    ["ред от задача", updateTaskLineAction, "zapisan"],
  ] as const)("%s → бележка", async (_name, action, code) => {
    const url = await target(action({}, form(LINE)));
    expect(url.searchParams.get("gotovo")).toBe(code);
    expect(api.updateBudgetLine).toHaveBeenCalledWith("at", 7, 21, expect.any(Object));
  });

  it("триенето връща към списъка с бележка", async () => {
    const url = await target(deleteLineAction({}, form(IDS)));
    expect(api.deleteBudgetLine).toHaveBeenCalledWith("at", 7, 21);
    expect(url.searchParams.get("gotovo")).toBe("iztrit");
  });

  it.each([
    ["промяна", updateLineAction, "updateBudgetLine"],
    ["триене", deleteLineAction, "deleteBudgetLine"],
  ] as const)("%s на разход, който вече го няма (или е скрит) → бележка", async (_name, action, call) => {
    api[call].mockResolvedValue(toFailure(404, { detail: "Not found." }));
    expect((await target(action({}, form(LINE)))).searchParams.get("gotovo")).toBe("lipsva");
  });

  it("отказ от сървъра остава на формата с български текст и с попълненото", async () => {
    api.createBudgetLine.mockResolvedValue(toFailure(403, { code: "no_personal_list", detail: "Start." }));
    const state = await addLineAction({}, form({ ...LINE, hidden: "on" }));
    expect(state).toMatchObject({ ok: false, message: t("budget.refusals.noPersonalList") });
    expect(state.values?.title).toBe(LINE.title);
    expect(cache.refresh).not.toHaveBeenCalled();
  });
});

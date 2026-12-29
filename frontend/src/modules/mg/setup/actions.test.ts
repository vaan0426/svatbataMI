// @vitest-environment node
// Действията: кой може да пише отговорите и накъде води всяко.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";

const server = vi.hoisted(() => ({ getCities: vi.fn(), getCategories: vi.fn(), searchBusinesses: vi.fn() }));
vi.mock("@/lib/api", () => server);
const jar = vi.hoisted(() => ({ values: {} as Record<string, string>, set: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name in jar.values ? { name, value: jar.values[name] } : undefined),
    set: jar.set,
  }),
  headers: async () => ({ get: () => null }),
}));
const session = vi.hoisted(() => ({ getSessionState: vi.fn() }));
vi.mock("@/lib/session", () => session);
const next = vi.hoisted(() => ({
  refresh: vi.fn(),
  redirect: vi.fn((to: string): never => {
    throw new Error(`redirect:${to}`);
  }),
}));
vi.mock("next/cache", () => ({ refresh: next.refresh }));
vi.mock("next/navigation", () => ({ redirect: next.redirect }));

import { EMPTY_ANSWERS, type SetupAnswers } from "./answers";
import { clearSetupAction, saveStepAction, startSetupAction } from "./actions";
import { decodeDraft, encodeDraft } from "./draft";

const signedOut = { status: "signed-out" };
const unavailable = { status: "unavailable", failure: { ok: false, status: 0, code: "unreachable" } };
const signedIn = (kind: "personal" | "business", isDemo = false) => ({ status: "signed-in", session: { kind, isDemo, weddings: [] } });

function form(entries: Array<[string, string]>) {
  const data = new FormData();
  for (const [key, value] of entries) data.append(key, value);
  return data;
}

/** Накъде е пренасочило действието. */
async function target(action: Promise<unknown>): Promise<string> {
  try {
    await action;
  } catch (error) {
    return (error as Error).message.replace("redirect:", "");
  }
  throw new Error("без пренасочване");
}

const written = () => jar.set.mock.calls.map((call) => decodeDraft(call[1] as string));
const saved = (answers: Partial<SetupAnswers>) => {
  jar.values.sm_su = encodeDraft({ ...EMPTY_ANSWERS, ...answers });
};

const CARD: Array<[string, string]> = [
  ["city", "plovdiv"],
  ["when", "unknown"],
  ["guests_from", "80"],
  ["guests_to", "120"],
  ["budget_from", ""],
  ["budget_to", "15000"],
];

beforeEach(() => {
  vi.clearAllMocks();
  jar.values = {};
  session.getSessionState.mockResolvedValue(signedOut);
  server.getCities.mockResolvedValue({ ok: true, data: [{ slug: "plovdiv", name: "Пловдив" }] });
  server.getCategories.mockResolvedValue({ ok: true, data: [{ value: "venue", label: "Venue", module: "RES", is_open: true }] });
});

describe("картата на началната страница", () => {
  it("посетител: записва, опреснява и отваря ресторантите", async () => {
    expect(await target(startSetupAction({}, form(CARD)))).toBe("/tarsene?city=plovdiv&category=venue&seats=120");
    expect(written()).toEqual([{ ...EMPTY_ANSWERS, city: "plovdiv", guestsFrom: 80, guestsTo: 120, budgetTo: 15000 }]);
    expect(next.refresh.mock.invocationCallOrder[0]).toBeLessThan(next.redirect.mock.invocationCallOrder[0] as number);
  });

  it("бюджетът и другото, което не отсява, не влизат в адреса", async () => {
    const to = await target(
      startSetupAction({}, form([["when", "seasons"], ["season", "summer"], ["budget_to", "15000"]])),
    );
    expect(to).toBe("/tarsene?category=venue");
  });

  it("„Вижте всички въпроси“: записва и отваря /zapochnete", async () => {
    expect(await target(startSetupAction({}, form([...CARD, ["next", "questions"]])))).toBe("/zapochnete");
    expect(written()).toHaveLength(1);
  });

  it("имената, записани по-рано, остават", async () => {
    saved({ bride: "Елена" });
    await target(startSetupAction({}, form(CARD)));
    expect(written()[0]).toMatchObject({ bride: "Елена", city: "plovdiv" });
  });

  it("празна карта: продължава, без да записва и без да трие", async () => {
    saved({ bride: "Елена" });
    const empty = form([["city", ""], ["when", "unknown"], ["guests_from", ""], ["guests_to", ""], ["budget_from", ""], ["budget_to", ""]]);
    expect(await target(startSetupAction({}, empty))).toBe("/tarsene?category=venue");
    expect(jar.set).not.toHaveBeenCalled();
  });

  it("сгрешени граници: грешка под полето, нищо записано, написаното остава", async () => {
    const state = await startSetupAction({}, form([["guests_from", "200"], ["guests_to", "100"]]));
    expect(state.fieldErrors).toEqual({ guests_to: t("setup.errors.upsideDown") });
    expect(state.message).toBe(t("errors.checkFields"));
    expect(state.fields).toMatchObject({ guests_from: "200", guests_to: "100" });
    expect(state.attempt).toBe(1);
    expect(jar.set).not.toHaveBeenCalled();
    expect(next.redirect).not.toHaveBeenCalled();
  });

  it.each([
    ["влязла двойка", signedIn("personal")],
    ["пробната двойка", signedIn("personal", true)],
    ["фирма", signedIn("business")],
    ["пробен ресторант", signedIn("business", true)],
    ["неясен вход", unavailable],
  ])("%s: търси, но не пише нищо на устройството", async (_name, state) => {
    session.getSessionState.mockResolvedValue(state);
    saved({ guestsTo: 500, bride: "Друга" });
    expect(await target(startSetupAction({}, form(CARD)))).toBe("/tarsene?city=plovdiv&category=venue&seats=120");
    expect(jar.set).not.toHaveBeenCalled();
  });
});

describe("въпросите на /zapochnete", () => {
  it("записва отговора и отваря следващия въпрос; другите отговори остават", async () => {
    saved({ city: "plovdiv" });
    expect(await target(saveStepAction({}, form([["step", "gosti"], ["guests_from", ""], ["guests_to", "90"]])))).toBe(
      "/zapochnete?stapka=koga",
    );
    expect(written()).toEqual([{ ...EMPTY_ANSWERS, city: "plovdiv", guestsTo: 90 }]);
    expect(next.refresh).toHaveBeenCalled();
  });

  it("последният въпрос и „Запазете“ от прегледа водят в прегледа", async () => {
    expect(await target(saveStepAction({}, form([["step", "imena"], ["bride", "Елена"], ["groom", ""]])))).toBe(
      "/zapochnete?stapka=pregled",
    );
    expect(await target(saveStepAction({}, form([["step", "kade"], ["city", "plovdiv"], ["from", "pregled"]])))).toBe(
      "/zapochnete?stapka=pregled",
    );
  });

  it.each(["kade", "byudzhet", "imena", "pregled"])("натисната стъпка %s: записва отворения въпрос и отваря нея", async (to) => {
    saved({ city: "plovdiv" });
    const sent = form([["step", "gosti"], ["guests_from", ""], ["guests_to", "90"], ["goto", to]]);
    expect(await target(saveStepAction({}, sent))).toBe(`/zapochnete?stapka=${to}`);
    expect(written()).toEqual([{ ...EMPTY_ANSWERS, city: "plovdiv", guestsTo: 90 }]);
    expect(next.refresh).toHaveBeenCalled();
  });

  it("натисната стъпка при грешка: човекът остава, вижда я и нищо не е записано", async () => {
    const state = await saveStepAction({}, form([["step", "gosti"], ["guests_from", "200"], ["guests_to", "100"], ["goto", "kade"]]));
    expect(state.fieldErrors).toEqual({ guests_to: t("setup.errors.upsideDown") });
    expect(state.fields).toMatchObject({ guests_from: "200", guests_to: "100" });
    expect(jar.set).not.toHaveBeenCalled();
    expect(next.redirect).not.toHaveBeenCalled();
  });

  it("въпрос, отворен от прегледа: друга стъпка отваря нея, а самата отворена пази пътя обратно", async () => {
    const sent = (to: string) => form([["step", "kade"], ["city", "plovdiv"], ["from", "pregled"], ["goto", to]]);
    expect(await target(saveStepAction({}, sent("koga")))).toBe("/zapochnete?stapka=koga");
    expect(await target(saveStepAction({}, sent("kade")))).toBe("/zapochnete?stapka=kade&ot=pregled");
  });

  it("непозната стъпка в „goto“ се брои за „Напред“", async () => {
    const sent = form([["step", "kade"], ["city", "plovdiv"], ["goto", "https://zlo.example"]]);
    expect(await target(saveStepAction({}, sent))).toBe("/zapochnete?stapka=byudzhet");
  });

  it("въпрос без отговор не записва нищо; изчистен единствен отговор маха бисквитката", async () => {
    expect(await target(saveStepAction({}, form([["step", "kade"], ["city", ""]])))).toBe("/zapochnete?stapka=byudzhet");
    expect(jar.set).not.toHaveBeenCalled();
    saved({ city: "plovdiv" });
    await target(saveStepAction({}, form([["step", "kade"], ["city", ""]])));
    expect(jar.set).toHaveBeenCalledWith("sm_su", "", expect.objectContaining({ maxAge: 0 }));
  });

  it("сгрешена дата: грешка под полето и нищо записано", async () => {
    const state = await saveStepAction({ attempt: 2 }, form([["step", "koga"], ["when", "date"], ["date", "2000-01-01"]]));
    expect(state.fieldErrors).toEqual({ date: t("setup.errors.datePassed") });
    expect(state.attempt).toBe(3);
    expect(jar.set).not.toHaveBeenCalled();
  });

  it.each(["", "pregled", "друг"])("непозната стъпка „%s“ не пише нищо", async (step) => {
    expect(await target(saveStepAction({}, form([["step", step], ["city", "plovdiv"]])))).toBe("/zapochnete");
    expect(jar.set).not.toHaveBeenCalled();
  });

  it.each([
    ["влязла двойка", signedIn("personal"), "/moyata-svatba"],
    ["пробната двойка", signedIn("personal", true), "/moyata-svatba"],
    ["фирма", signedIn("business"), "/moyata-firma"],
    ["пробен ресторант", signedIn("business", true), "/moyata-firma"],
  ])("%s не пише: отива на %s", async (_name, state, to) => {
    session.getSessionState.mockResolvedValue(state);
    expect(await target(saveStepAction({}, form([["step", "kade"], ["city", "plovdiv"]])))).toBe(to);
    expect(jar.set).not.toHaveBeenCalled();
  });

  it("сървърът не отговаря: казва, че не е записано", async () => {
    session.getSessionState.mockResolvedValue(unavailable);
    const state = await saveStepAction({}, form([["step", "kade"], ["city", "plovdiv"]]));
    expect(state.message).toBe(t("setup.errors.serverDown"));
    expect(state.fields?.city).toBe("plovdiv");
    expect(jar.set).not.toHaveBeenCalled();
  });
});

describe("„Започнете отначало“", () => {
  it.each([
    ["home", "/"],
    ["", "/zapochnete?gotovo=iztrito"],
  ])("трие отговорите и се връща (%s)", async (from, to) => {
    saved({ city: "plovdiv" });
    expect(await target(clearSetupAction(form([["from", from]])))).toBe(to);
    expect(jar.set).toHaveBeenCalledWith("sm_su", "", expect.objectContaining({ maxAge: 0 }));
    expect(next.refresh).toHaveBeenCalled();
  });

  it("не приема чужд адрес за връщане", async () => {
    expect(await target(clearSetupAction(form([["from", "https://zlo.example"]])))).toBe("/zapochnete?gotovo=iztrito");
  });
});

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
import { clearSetupAction, saveStepAction } from "./actions";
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

beforeEach(() => {
  vi.clearAllMocks();
  jar.values = {};
  session.getSessionState.mockResolvedValue(signedOut);
  server.getCities.mockResolvedValue({ ok: true, data: [{ slug: "plovdiv", name: "Пловдив" }] });
  server.getCategories.mockResolvedValue({ ok: true, data: [{ value: "venue", label: "Venue", module: "RES", is_open: true }] });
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

  it("натисната стъпка без сменен отговор пази „искам да ги запазя“ и „пратени“; сменен — маха първата, а пратените стават предишни", async () => {
    const pressed = Math.floor(Date.now() / 1000) - 60;
    jar.values.sm_su = encodeDraft({ ...EMPTY_ANSWERS, city: "plovdiv", guestsTo: 90 }, Date.now(), pressed, true);
    const press = async (guests: string) => {
      await target(saveStepAction({}, form([["step", "gosti"], ["guests_from", ""], ["guests_to", guests], ["goto", "imena"]])));
      return JSON.parse(jar.set.mock.calls.at(-1)![1] as string) as { save?: number; sent?: boolean | "old" };
    };
    expect(await press("90")).toMatchObject({ save: pressed, sent: true });
    const changed = await press("91");
    expect(changed.save).toBeUndefined();
    expect(changed.sent).toBe("old");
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

  // „Назад“ и „Пропуснете“ пращат „goto“ с предишната и следващата стъпка.
  it.each([
    ["„Назад“", "byudzhet"],
    ["„Пропуснете“", "koga"],
  ])("%s записва написаното и отваря %s", async (_name, to) => {
    saved({ city: "plovdiv" });
    const sent = form([["step", "gosti"], ["guests_from", "80"], ["guests_to", "120"], ["goto", to]]);
    expect(await target(saveStepAction({}, sent))).toBe(`/zapochnete?stapka=${to}`);
    expect(written()).toEqual([{ ...EMPTY_ANSWERS, city: "plovdiv", guestsFrom: 80, guestsTo: 120 }]);
  });

  it.each([
    ["kade", [["city", ""]], "byudzhet"],
    ["gosti", [["guests_from", ""], ["guests_to", ""]], "koga"],
    ["koga", [["when", "unknown"]], "imena"],
    ["imena", [["bride", ""], ["groom", ""]], "pregled"],
  ] as Array<[string, Array<[string, string]>, string]>)("„Пропуснете“ на празния въпрос %s не е грешка", async (step, fields, to) => {
    expect(await target(saveStepAction({}, form([["step", step], ...fields, ["goto", to]])))).toBe(`/zapochnete?stapka=${to}`);
    expect(jar.set).not.toHaveBeenCalled();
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
  it("трие отговорите и се връща при въпросите", async () => {
    saved({ city: "plovdiv" });
    expect(await target(clearSetupAction())).toBe("/zapochnete?gotovo=iztrito");
    expect(jar.set).toHaveBeenCalledWith("sm_su", "", expect.objectContaining({ maxAge: 0 }));
    expect(next.refresh).toHaveBeenCalled();
  });
});

// Записан отговор, остарял с времето, не задържа човека на въпроса.
describe("непипнат въпрос с остарял отговор", () => {
  const old: Array<[string, SetupAnswers["when"], Array<[string, string]>]> = [
    ["точна дата", { kind: "date", date: "2020-05-01" }, [["date", "2020-05-01"]]],
    ["минал ден сред възможните", { kind: "dates", dates: ["2020-05-01", "2099-05-01"] }, [["day", "2020-05-01"], ["day", "2099-05-01"], ["day", ""]]],
    ["минали дни", { kind: "dates", dates: ["2020-05-01", "2020-05-02"] }, [["day", "2020-05-01"], ["day", "2020-05-02"]]],
    ["период", { kind: "period", from: "2020-05-01", to: "2099-05-01" }, [["period_from", "2020-05-01"], ["period_to", "2099-05-01"]]],
    ["месец", { kind: "month", month: "2020-05" }, [["month", "2020-05"]]],
    ["сезон", { kind: "seasons", seasons: ["spring", "summer"], year: 2020 }, [["season", "spring"], ["season", "summer"], ["year", "2020"]]],
  ];
  // Както я праща браузърът: полетата на другите видове са празни.
  const sent = (when: SetupAnswers["when"], own: Array<[string, string]>, more: Array<[string, string]>) => {
    const rest = ["date", "day", "period_from", "period_to", "month", "year"].filter((key) => !own.some(([name]) => name === key));
    return form([["step", "koga"], ["when", when.kind], ...own, ...rest.map((key): [string, string] => [key, ""]), ...more]);
  };

  it.each(old)("%s: „Назад“, „Пропуснете“ и стъпките минават, а отговорът остава", async (_name, when, own) => {
    saved({ city: "plovdiv", when });
    for (const to of ["gosti", "imena", "kade", "pregled"]) {
      expect(await target(saveStepAction({}, sent(when, own, [["goto", to]])))).toBe(`/zapochnete?stapka=${to}`);
    }
    expect(written()).toEqual(Array(4).fill({ ...EMPTY_ANSWERS, city: "plovdiv", when }));
  });

  it.each(old)("%s: „Напред“ обяснява какво не е наред", async (_name, when, own) => {
    saved({ when });
    const state = await saveStepAction({}, sent(when, own, []));
    expect(Object.keys(state.fieldErrors ?? {})).not.toEqual([]);
    expect(jar.set).not.toHaveBeenCalled();
  });

  it("пипнато поле се проверява и при „Назад“", async () => {
    saved({ when: { kind: "month", month: "2020-05" } });
    const state = await saveStepAction({}, form([["step", "koga"], ["when", "month"], ["month", "2020-06"], ["goto", "gosti"]]));
    expect(state.fieldErrors).toEqual({ month: t("setup.errors.monthPassed") });
    const other = await saveStepAction({}, form([["step", "koga"], ["when", "date"], ["date", "2020-06-01"], ["goto", "gosti"]]));
    expect(other.fieldErrors).toEqual({ date: t("setup.errors.datePassed") });
    expect(jar.set).not.toHaveBeenCalled();
  });

  it("другите въпроси: непипнати се напускат без запис; затворен град не се губи мълчаливо", async () => {
    const answers: Partial<SetupAnswers> = { city: "selo", budgetTo: 5000, guestsFrom: 10, bride: "Ана" };
    saved(answers);
    const untouched: Array<Array<[string, string]>> = [
      [["step", "kade"], ["city", ""]],
      [["step", "byudzhet"], ["budget_from", ""], ["budget_to", "5000"]],
      [["step", "gosti"], ["guests_from", "10"], ["guests_to", ""]],
      [["step", "imena"], ["bride", "Ана"], ["groom", ""]],
    ];
    for (const fields of untouched) {
      expect(await target(saveStepAction({}, form([...fields, ["goto", "pregled"]])))).toBe("/zapochnete?stapka=pregled");
    }
    expect(written()).toEqual(Array(4).fill({ ...EMPTY_ANSWERS, ...answers }));
  });
});

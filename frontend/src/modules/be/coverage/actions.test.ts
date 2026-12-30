import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";

const api = vi.hoisted(() => ({ saveOwnerCoverage: vi.fn() }));
vi.mock("@/lib/api", () => api);
const cache = vi.hoisted(() => ({ updateTag: vi.fn(), refresh: vi.fn() }));
vi.mock("next/cache", () => cache);
const session = vi.hoisted(() => ({ getSession: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);

import { saveCoverageAction } from "./actions";

const form = (scope: string, towns: string[] = []) => {
  const data = new FormData();
  data.set("firm", "5");
  data.set("scope", scope);
  for (const town of towns) data.append("towns", town);
  return data;
};
const send = (data: FormData) => saveCoverageAction({ ok: false }, data);

beforeEach(() => {
  vi.clearAllMocks();
  session.getSession.mockResolvedValue({ isDemo: false });
  session.getAccessToken.mockResolvedValue("at");
  api.saveOwnerCoverage.mockResolvedValue({ ok: true, data: { scope: "towns", towns: ["plovdiv", "varna"] } });
});

describe("запис на обхвата", () => {
  it("праща избора, опреснява страницата и връща записаното", async () => {
    const state = await send(form("towns", ["varna", "plovdiv"]));
    expect(api.saveOwnerCoverage).toHaveBeenCalledWith("at", 5, { scope: "towns", towns: ["varna", "plovdiv"] });
    expect(cache.updateTag).toHaveBeenCalledWith("firm-5");
    expect(state).toEqual({ ok: true, message: t("coverage.form.saved"), values: { scope: "towns", towns: "plovdiv,varna" } });
  });

  // Чернова, чакаща, върната и скрита фирма не се виждат: бележката не бива да твърди обратното.
  it("бележката след запис и уводът не твърдят, че страницата вече се вижда", () => {
    expect(t("coverage.form.saved")).toContain("Когато двойките виждат страницата ви,");
    expect(t("coverage.form.saved")).not.toContain("На страницата ви се вижда");
    // Пазената страница на търсенето няма горна граница: срок не се обещава.
    expect(t("coverage.form.saved")).not.toContain("минута");
    expect(t("coverage.form.lead")).not.toContain("Това се вижда на страницата ви");
  });

  it("при другите два избора градовете не се пращат", async () => {
    await send(form("country", ["varna"]));
    expect(api.saveOwnerCoverage).toHaveBeenCalledWith("at", 5, { scope: "country", towns: [] });
  });

  it("„избрани градове“ без град: грешката е при градовете и нищо не тръгва", async () => {
    const state = await send(form("towns"));
    expect(state.fieldErrors).toEqual({ towns: t("errors.byContext.coverage.towns") });
    expect(state.values).toEqual({ scope: "towns", towns: "" });
    expect(api.saveOwnerCoverage).not.toHaveBeenCalled();
  });

  it.each([
    ["coverage_towns_empty", "errors.coverageTownsEmpty"],
    ["coverage_town_unknown", "errors.coverageTownUnknown"],
  ] as const)("отказ %s излиза на български, а отметнатото остава", async (code, key) => {
    api.saveOwnerCoverage.mockResolvedValue({ ok: false, status: 400, fieldErrors: { towns: [code] } });
    const state = await send(form("towns", ["varna"]));
    expect(state.fieldErrors?.towns).toBe(t(key));
    expect(state.values).toEqual({ scope: "towns", towns: "varna" });
    expect(cache.updateTag).not.toHaveBeenCalled();
  });

  it("пробният профил не праща нищо", async () => {
    session.getSession.mockResolvedValue({ isDemo: true });
    const state = await send(form("country"));
    expect(state.message).toBe(t("errors.demoReadOnly"));
    expect(api.saveOwnerCoverage).not.toHaveBeenCalled();
  });
});

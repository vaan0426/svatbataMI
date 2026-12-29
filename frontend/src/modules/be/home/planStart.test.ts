// @vitest-environment node
// „Планирате“ води към planStartHref() — въпросите на /zapochnete. Посетителят ги вижда, а
// влезлия човек страницата праща там, където са отговорите му: никой не започва отначало.
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ cookies: new Map<string, string>() }));
const api = vi.hoisted(() => ({ getMe: vi.fn(), getCities: vi.fn(), getCategories: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (store.cookies.has(name) ? { value: store.cookies.get(name) } : undefined) }),
  headers: async () => new Headers(),
}));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string): never => {
    throw new Error(`redirect:${to}`);
  },
}));
vi.mock("@/lib/api", () => api);

import { renderToStaticMarkup } from "react-dom/server";

import { planStartHref, setupPath } from "@/lib/routes";

import { SetupScreen } from "../../mg/setup/SetupScreen";

const WEDDING = { id: 7, title: "А", date: "2099-06-12", my_role: "owner", rights: ["profile:write"] };

function signedIn(account_kind: "personal" | "business", weddings: object[] = [], is_demo = false) {
  store.cookies.set("sm_at", "key");
  api.getMe.mockResolvedValue({ ok: true, data: { user: { account_kind, is_demo }, weddings, businesses: [] } });
}

beforeEach(() => {
  vi.resetAllMocks();
  store.cookies.clear();
  api.getCities.mockResolvedValue({ ok: true, data: [] });
  api.getCategories.mockResolvedValue({ ok: true, data: [] });
});

describe("началото на планирането", () => {
  it("посетител вижда първия въпрос, без заявка кой е", async () => {
    expect(planStartHref()).toBe(setupPath);
    expect(renderToStaticMarkup(await SetupScreen({}))).toContain("Къде ще е сватбата?");
    expect(api.getMe).not.toHaveBeenCalled();
  });

  it.each([
    ["двойка", false],
    ["пробната двойка", true],
  ])("%s отива в „Основни данни“ на сватбата си", async (_name, isDemo) => {
    signedIn("personal", [WEDDING], isDemo);
    await expect(SetupScreen({})).rejects.toThrow(new Error("redirect:/moyata-svatba/osnovni-danni"));
  });

  it("влязъл човек без сватба отива в „Моята сватба“, където я създава", async () => {
    signedIn("personal");
    await expect(SetupScreen({})).rejects.toThrow(new Error("redirect:/moyata-svatba"));
  });

  it.each([
    ["фирма", false],
    ["пробният ресторант", true],
  ])("%s отива в „Моята фирма“", async (_name, isDemo) => {
    signedIn("business", [], isDemo);
    await expect(SetupScreen({})).rejects.toThrow(new Error("redirect:/moyata-firma"));
  });
});

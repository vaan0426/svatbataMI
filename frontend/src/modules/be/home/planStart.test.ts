// @vitest-environment node
// „Планирате“ води към planStartHref(). Посетител вижда регистрацията, а влязъл човек тя
// сама праща към първата му страница — така двойката стига до „Моята сватба“.
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ cookies: new Map<string, string>() }));
const redirect = vi.hoisted(() => vi.fn());
const getMe = vi.hoisted(() => vi.fn());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (store.cookies.has(name) ? { value: store.cookies.get(name) } : undefined) }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/lib/api", () => ({ getMe }));

import { redirectIfSignedIn } from "@/lib/session/session";

const me = (account_kind: "personal" | "business", is_demo = false) => ({
  ok: true,
  data: { user: { account_kind, is_demo }, weddings: [], businesses: [] },
});

beforeEach(() => {
  vi.resetAllMocks();
  store.cookies.clear();
});

describe("началото на планирането", () => {
  it("посетител остава на регистрацията", async () => {
    await redirectIfSignedIn();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("влязла двойка (и пробната) отива в „Моята сватба“", async () => {
    store.cookies.set("sm_at", "key");
    getMe.mockResolvedValue(me("personal", true));
    await redirectIfSignedIn();
    expect(redirect).toHaveBeenCalledWith("/moyata-svatba");
  });

  it("влязла фирма отива в „Моята фирма“", async () => {
    store.cookies.set("sm_at", "key");
    getMe.mockResolvedValue(me("business"));
    await redirectIfSignedIn();
    expect(redirect).toHaveBeenCalledWith("/moyata-firma");
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

import type { MeWedding } from "@/lib/api/types";

const api = vi.hoisted(() => ({ listFavouriteMarks: vi.fn() }));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ getSessionState: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);

import { loadHearts } from "./hearts";

const wedding = (overrides: Partial<MeWedding> = {}) =>
  ({
    id: 4,
    title: "Мария и Иван",
    date: null,
    my_role: "owner",
    rights: ["inquiries:read", "inquiries:write"],
    ...overrides,
  }) as MeWedding;

function signedIn({
  kind = "personal",
  isDemo = false,
  verified = true,
  weddings = [wedding()],
}: { kind?: string; isDemo?: boolean; verified?: boolean; weddings?: MeWedding[] } = {}) {
  session.getSessionState.mockResolvedValue({
    status: "signed-in",
    session: { kind, isDemo, user: { email_verified: verified }, weddings },
  });
}

const MARKS = [{ id: 1, business: 7, is_private: false, has_note: false }];

beforeEach(() => {
  api.listFavouriteMarks.mockReset().mockResolvedValue({ ok: true, data: MARKS });
  session.getSessionState.mockReset();
  session.getAccessToken.mockResolvedValue("token");
});

describe("loadHearts", () => {
  it("двойка: марките на сватбата с една заявка", async () => {
    signedIn();
    expect(await loadHearts()).toEqual({ mode: "couple", wedding: 4, marks: MARKS });
    expect(api.listFavouriteMarks).toHaveBeenCalledTimes(1);
    expect(api.listFavouriteMarks).toHaveBeenCalledWith("token", 4);
  });

  it("пробната двойка: само за гледане", async () => {
    signedIn({ isDemo: true });
    expect(await loadHearts()).toEqual({ mode: "demo", marks: MARKS });
  });

  it("без вход и без сватба — без заявка за марки", async () => {
    session.getSessionState.mockResolvedValue({ status: "signed-out" });
    expect(await loadHearts()).toEqual({ mode: "visitor" });
    signedIn({ weddings: [] });
    expect(await loadHearts()).toEqual({ mode: "noWedding" });
    expect(api.listFavouriteMarks).not.toHaveBeenCalled();
  });

  it("фирма, пробен ресторант, помощник, непотвърден имейл и мълчащ сървър — няма сърце", async () => {
    const cases: (() => void)[] = [
      () => signedIn({ kind: "business", weddings: [] }),
      () => signedIn({ kind: "business", isDemo: true, weddings: [] }),
      () => signedIn({ weddings: [wedding({ my_role: "helper", rights: ["tasks:read"] })] }),
      () => signedIn({ verified: false }),
      () => signedIn({ verified: false, weddings: [] }),
      () => session.getSessionState.mockResolvedValue({ status: "unavailable" }),
    ];
    for (const set of cases) {
      set();
      expect(await loadHearts()).toEqual({ mode: "none" });
    }
    expect(api.listFavouriteMarks).not.toHaveBeenCalled();
  });

  it("отказ за марките — няма сърце, вместо грешка", async () => {
    signedIn();
    api.listFavouriteMarks.mockResolvedValue({ ok: false, status: 500 });
    expect(await loadHearts()).toEqual({ mode: "none" });
  });
});

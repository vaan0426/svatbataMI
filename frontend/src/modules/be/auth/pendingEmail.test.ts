// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const jar = vi.hoisted(() => ({ set: vi.fn(), get: vi.fn() }));
const headerValues = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => jar,
  headers: async () => ({ get: (name: string) => headerValues.get(name) ?? null }),
}));

import { PENDING_EMAIL_COOKIE, readPendingEmail, rememberPendingEmail } from "./pendingEmail";

beforeEach(() => {
  vi.clearAllMocks();
  headerValues.clear();
});

describe("бисквитката с имейла след регистрация", () => {
  it("HttpOnly, само за „Проверете пощата“, 30 минути, Secure при https", async () => {
    headerValues.set("x-forwarded-proto", "https");
    await rememberPendingEmail("ana@primer.bg");
    expect(jar.set).toHaveBeenCalledWith(PENDING_EMAIL_COOKIE, "ana@primer.bg", {
      httpOnly: true,
      sameSite: "lax",
      path: "/proveri-poshtata",
      secure: true,
      maxAge: 1800,
    });
  });

  it("не слага нещо, което не е имейл", async () => {
    await rememberPendingEmail("не е имейл");
    expect(jar.set).not.toHaveBeenCalled();
  });

  it("чете само стойност, която прилича на имейл", async () => {
    jar.get.mockReturnValue({ value: "ana@primer.bg" });
    expect(await readPendingEmail()).toBe("ana@primer.bg");
    jar.get.mockReturnValue({ value: "<script>" });
    expect(await readPendingEmail()).toBeNull();
    jar.get.mockReturnValue(undefined);
    expect(await readPendingEmail()).toBeNull();
  });
});

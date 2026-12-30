// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import type { MeResponse } from "@/lib/api/types";

vi.mock("next/headers", () => ({ cookies: vi.fn(), headers: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/api", () => ({ getMe: vi.fn() }));

import { toSession } from "./session";

function me(user: Partial<MeResponse["user"]> = {}): MeResponse {
  return {
    user: {
      id: 1,
      email: "demo@svatbatami.example",
      names: { first_name: "", last_name: "" },
      is_staff: false,
      email_verified: true,
      account_kind: "personal",
      role: "couple",
      firm_kind: "",
      wedding_answers: "",
      phone: "",
      country: "",
      language: "",
      is_demo: false,
      ...user,
    },
    weddings: [],
    businesses: [],
  };
}

describe("toSession: пробният профил", () => {
  it("isDemo идва само от user.is_demo на сървъра, не от имейла", () => {
    expect(toSession(me({ is_demo: true })).isDemo).toBe(true);
    // Имейлът на пробния профил без знака от сървъра не е пробен профил.
    expect(toSession(me({ is_demo: false })).isDemo).toBe(false);
    expect(toSession(me()).isDemo).toBe(false);
    expect(toSession(me({ email: "elena@primer.bg", is_demo: true })).isDemo).toBe(true);
  });
});

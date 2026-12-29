// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiRequest } from "@/lib/api/core";
import { NOT_FOUND_PATH } from "@/lib/firmGate";

import { proxy } from "./proxy";

// Проверките в src/lib/firmGate.ts вършат работа само ако proxy наистина ги вика:
// тук минава цялата заявка, а на мястото на сървъра стои подмяна.

const server = vi.hoisted(() => ({ apiRequest: vi.fn() }));
vi.mock("@/lib/api/core", async (original) => ({
  ...(await original<typeof import("@/lib/api/core")>()),
  apiRequest: server.apiRequest,
}));

const ME = { businesses: [], weddings: [{ id: 4, rights: ["inquiries:read"] }] };

/** Кой сървър: влезлият е `ME`, а всичко друго го има или го няма. */
function answering(found: boolean) {
  server.apiRequest.mockImplementation(async (_config: unknown, request: ApiRequest) => {
    if (request.path === "/api/auth/me/") return { ok: true, data: ME };
    return found ? { ok: true, data: {} } : { ok: false, status: 404 };
  });
}

/** Адресът, към който proxy пренасочва вътрешно; null — страницата минава. */
async function rewrittenTo(path: string): Promise<string | null> {
  const request = new NextRequest(new URL(path, "https://svatbatami.bg"), { headers: { cookie: "sm_at=at" } });
  const target = (await proxy(request)).headers.get("x-middleware-rewrite");
  return target === null ? null : new URL(target).pathname;
}

beforeEach(() => {
  server.apiRequest.mockReset();
});

describe("proxy: страниците след вход", () => {
  it("запитване, което го няма за човека → „Няма такава страница“", async () => {
    answering(false);
    expect(await rewrittenTo("/moyata-svatba/zapitvania/8")).toBe(NOT_FOUND_PATH);
    expect(server.apiRequest.mock.calls.map(([, request]) => (request as ApiRequest).path)).toEqual([
      "/api/auth/me/",
      "/api/weddings/4/inquiries/8/",
    ]);
  });

  it("запитване, което го има → страницата", async () => {
    answering(true);
    expect(await rewrittenTo("/moyata-svatba/zapitvania/8")).toBeNull();
  });

  it("досегашната проверка за екраните на ресторанта остава", async () => {
    answering(true);
    expect(await rewrittenTo("/moyata-firma/99/zali")).toBe(NOT_FOUND_PATH);
  });
});

describe("proxy: публичната страница на фирма и сигналът за нея", () => {
  it("липсваща, скрита или неодобрена фирма → „Няма такава страница“ и на двата адреса, и след вход", async () => {
    answering(false);
    for (const path of ["/firmi/62", "/firmi/62/dokladvai"]) {
      expect(await rewrittenTo(path), path).toBe(NOT_FOUND_PATH);
      expect(server.apiRequest.mock.calls.map(([, request]) => (request as ApiRequest).path)).toEqual(["/api/businesses/62/"]);
      server.apiRequest.mockClear();
    }
  });

  it("показвана фирма → двете страници", async () => {
    answering(true);
    for (const path of ["/firmi/62", "/firmi/62/dokladvai"]) expect(await rewrittenTo(path), path).toBeNull();
  });
});

describe("proxy: фирма, скрита, докато формата за сигнал е отворена", () => {
  const sent = async (method: string, headers: Record<string, string> = {}) => {
    const request = new NextRequest(new URL("/firmi/62/dokladvai", "https://svatbatami.bg"), { method, headers });
    const target = (await proxy(request)).headers.get("x-middleware-rewrite");
    return target === null ? null : new URL(target).pathname;
  };

  it("отварянето на страницата дава „Няма такава страница“", async () => {
    answering(false);
    expect(await sent("GET")).toBe(NOT_FOUND_PATH);
  });

  it("Server Action не се пренасочва: действието само казва, че фирмата вече не се показва", async () => {
    answering(false);
    expect(await sent("POST", { "next-action": "abc" })).toBeNull();
    expect(server.apiRequest).not.toHaveBeenCalled();
  });

  it("форма без JavaScript минава както досега — 404 идва с целия HTML", async () => {
    answering(false);
    expect(await sent("POST")).toBe(NOT_FOUND_PATH);
  });
});

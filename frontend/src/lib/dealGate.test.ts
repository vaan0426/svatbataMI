// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import type { ApiRequest, ApiResult } from "@/lib/api/core";

import { missingCoupleDealPath, NOT_FOUND_PATH, type FirmLookup } from "./firmGate";

// Картонът на сделка: чужда, липсваща и скрита от другия дават 404 още от proxy.

const noHeaders = new Headers();
const ME = {
  weddings: [
    { id: 9, my_role: "helper" },
    { id: 7, my_role: "partner" },
    { id: 8, my_role: "owner" },
  ],
};
const NOT_FOUND: ApiResult<unknown> = { ok: false, status: 404 };

function server(deal: (path: string) => ApiResult<unknown>, me: ApiResult<unknown> = { ok: true, data: ME }) {
  return vi.fn<FirmLookup>(async (request: ApiRequest) => (request.path === "/api/auth/me/" ? me : deal(request.path)));
}

describe("missingCoupleDealPath", () => {
  it("други страници не питат сървъра", async () => {
    const lookup = server(() => NOT_FOUND);
    for (const path of ["/moyata-svatba", "/moyata-svatba/sdelki", "/moyata-svatba/sdelki/3/x", "/moyata-firma/5/sdelki/3"]) {
      expect(await missingCoupleDealPath(path, "at", noHeaders, lookup), path).toBeNull();
    }
    expect(lookup).not.toHaveBeenCalled();
  });

  it("боклук вместо номер → веднага 404, без сървъра", async () => {
    const lookup = server(() => NOT_FOUND);
    for (const path of ["/moyata-svatba/sdelki/abc", "/moyata-svatba/sdelki/0", "/moyata-svatba/sdelki/%ZZ"]) {
      expect(await missingCoupleDealPath(path, "at", noHeaders, lookup), path).toBe(NOT_FOUND_PATH);
    }
    expect(lookup).not.toHaveBeenCalled();
  });

  it("намерена в една от сватбите на двамата → страницата; сватбата на помощник не се пита", async () => {
    const lookup = server((path) => (path === "/api/weddings/8/deals/3/" ? { ok: true, data: {} } : NOT_FOUND));
    expect(await missingCoupleDealPath("/moyata-svatba/sdelki/3/", "at", noHeaders, lookup)).toBeNull();
    expect(lookup.mock.calls.map(([request]) => request.path)).toEqual([
      "/api/auth/me/",
      "/api/weddings/7/deals/3/",
      "/api/weddings/8/deals/3/",
    ]);
    // С ключа на влезлия и без пазене.
    for (const [request] of lookup.mock.calls) expect(request).toMatchObject({ token: "at", cache: "none" });
  });

  it("никъде я няма (чужда, липсваща, скрита от другия) → 404", async () => {
    const lookup = server(() => NOT_FOUND);
    expect(await missingCoupleDealPath("/moyata-svatba/sdelki/3", "at", noHeaders, lookup)).toBe(NOT_FOUND_PATH);
  });

  it("човек без своя сватба → 404", async () => {
    const lookup = server(() => ({ ok: true, data: {} }), { ok: true, data: { weddings: [] } });
    expect(await missingCoupleDealPath("/moyata-svatba/sdelki/3", "at", noHeaders, lookup)).toBe(NOT_FOUND_PATH);
  });

  it("сървърът не отговаря → страницата решава сама", async () => {
    const down: ApiResult<unknown> = { ok: false, status: 0, code: "unreachable" };
    expect(await missingCoupleDealPath("/moyata-svatba/sdelki/3", "at", noHeaders, server(() => down))).toBeNull();
    expect(await missingCoupleDealPath("/moyata-svatba/sdelki/3", "at", noHeaders, server(() => down, down))).toBeNull();
  });
});

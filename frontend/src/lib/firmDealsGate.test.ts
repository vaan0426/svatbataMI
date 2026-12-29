// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import type { ApiRequest, ApiResult } from "@/lib/api/core";

import { missingFirmDealsPath, missingOwnVenuePath, NOT_FOUND_PATH, type FirmLookup } from "./firmGate";

// Сделките на фирмата: чужда и липсваща фирма или сделка дават 404 още от proxy.

const noHeaders = new Headers();
const ME = { businesses: [{ id: 5, category: "photo" }, { id: 6, category: "venue" }] };
const NOT_FOUND: ApiResult<unknown> = { ok: false, status: 404 };

function server(deal: (path: string) => ApiResult<unknown>, me: ApiResult<unknown> = { ok: true, data: ME }) {
  return vi.fn<FirmLookup>(async (request: ApiRequest) => (request.path === "/api/auth/me/" ? me : deal(request.path)));
}

const found = () => server(() => ({ ok: true, data: {} }));

describe("missingFirmDealsPath", () => {
  it("други страници не питат сървъра", async () => {
    const lookup = found();
    for (const path of ["/moyata-firma", "/moyata-firma/5/zali", "/moyata-firma/5/sdelki/3/x", "/moyata-svatba/sdelki/3"]) {
      expect(await missingFirmDealsPath(path, "at", noHeaders, lookup), path).toBeNull();
    }
    expect(lookup).not.toHaveBeenCalled();
  });

  it("боклук вместо номер → веднага 404, без сървъра", async () => {
    const lookup = found();
    for (const path of ["/moyata-firma/abc/sdelki", "/moyata-firma/0/sdelki", "/moyata-firma/5/sdelki/abc", "/moyata-firma/5/sdelki/%ZZ"]) {
      expect(await missingFirmDealsPath(path, "at", noHeaders, lookup), path).toBe(NOT_FOUND_PATH);
    }
    expect(lookup).not.toHaveBeenCalled();
  });

  it("своя фирма от всеки вид: списъкът и намерената сделка минават", async () => {
    const lookup = found();
    expect(await missingFirmDealsPath("/moyata-firma/5/sdelki", "at", noHeaders, lookup)).toBeNull();
    expect(await missingFirmDealsPath("/moyata-firma/6/sdelki/3/", "at", noHeaders, lookup)).toBeNull();
    expect(lookup.mock.calls.at(-1)?.[0].path).toBe("/api/businesses/6/deals/3/");
    for (const [request] of lookup.mock.calls) expect(request).toMatchObject({ token: "at", cache: "none" });
  });

  it("чужда или липсваща фирма → 404, без да се пита за сделката", async () => {
    const lookup = found();
    for (const path of ["/moyata-firma/9/sdelki", "/moyata-firma/9/sdelki/3"]) {
      expect(await missingFirmDealsPath(path, "at", noHeaders, lookup)).toBe(NOT_FOUND_PATH);
    }
    expect(lookup.mock.calls.every(([request]) => request.path === "/api/auth/me/")).toBe(true);
  });

  it("чужда или липсваща сделка → 404", async () => {
    const lookup = server(() => NOT_FOUND);
    expect(await missingFirmDealsPath("/moyata-firma/5/sdelki/3", "at", noHeaders, lookup)).toBe(NOT_FOUND_PATH);
  });

  it("сървърът не отговаря → страницата решава сама", async () => {
    const down: ApiResult<unknown> = { ok: false, status: 0, code: "unreachable" };
    expect(await missingFirmDealsPath("/moyata-firma/5/sdelki/3", "at", noHeaders, server(() => down))).toBeNull();
    expect(await missingFirmDealsPath("/moyata-firma/5/sdelki/3", "at", noHeaders, server(() => down, down))).toBeNull();
  });

  it("проверката на ресторанта не пипа тези адреси", async () => {
    const lookup = found();
    expect(await missingOwnVenuePath("/moyata-firma/5/sdelki/3", "at", noHeaders, lookup)).toBeNull();
    expect(lookup).not.toHaveBeenCalled();
  });
});

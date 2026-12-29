// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import type { ApiRequest, ApiResult } from "@/lib/api/core";

import { missingFirmPagePath, NOT_FOUND_PATH, type FirmLookup } from "./firmGate";
import { firmBusyDatesHref, firmPackagesHref, firmPageHref, firmStepsHref, newFirmPath } from "./routes";

// Екраните, с които фирмата държи сама страницата си: чужда и липсваща фирма дават 404 още от proxy.

const noHeaders = new Headers();
const ME = { businesses: [{ id: 5, category: "photo" }, { id: 6, category: "venue" }] };

function server(me: ApiResult<unknown> = { ok: true, data: ME }) {
  return vi.fn<FirmLookup>(async (request: ApiRequest) => {
    void request;
    return me;
  });
}

const screens = (firm: number) => [firmStepsHref(firm), firmPageHref(firm), firmPackagesHref(firm), firmBusyDatesHref(firm)];

describe("missingFirmPagePath", () => {
  it("други страници не питат сървъра — и „Нова фирма“ не е номер на фирма", async () => {
    const lookup = server();
    for (const path of [newFirmPath, "/moyata-firma", "/moyata-firma/5", "/moyata-firma/5/zali", "/moyata-firma/5/sdelki", "/moyata-firma/5/uslugi/3"]) {
      expect(await missingFirmPagePath(path, "at", noHeaders, lookup), path).toBeNull();
    }
    expect(lookup).not.toHaveBeenCalled();
  });

  it("боклук вместо номер → веднага 404, без сървъра", async () => {
    const lookup = server();
    for (const path of ["/moyata-firma/abc/stapki", "/moyata-firma/0/stranitsa", "/moyata-firma/nova/uslugi", "/moyata-firma/%ZZ/zaeti-dni"]) {
      expect(await missingFirmPagePath(path, "at", noHeaders, lookup), path).toBe(NOT_FOUND_PATH);
    }
    expect(lookup).not.toHaveBeenCalled();
  });

  it("своя фирма от всеки вид минава на четирите екрана", async () => {
    const lookup = server();
    for (const path of [...screens(5), ...screens(6)]) {
      expect(await missingFirmPagePath(path, "at", noHeaders, lookup), path).toBeNull();
    }
    for (const [request] of lookup.mock.calls) expect(request).toMatchObject({ path: "/api/auth/me/", token: "at", cache: "none" });
  });

  it("чужда или липсваща фирма → 404", async () => {
    const lookup = server();
    for (const path of screens(9)) expect(await missingFirmPagePath(path, "at", noHeaders, lookup), path).toBe(NOT_FOUND_PATH);
  });

  it("сървърът не отговаря → страницата решава сама", async () => {
    const lookup = server({ ok: false, status: 0, code: "unreachable" });
    expect(await missingFirmPagePath(firmPageHref(9), "at", noHeaders, lookup)).toBeNull();
  });
});

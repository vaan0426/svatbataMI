// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import type { ApiRequest, ApiResult } from "@/lib/api/core";

import { FIRM_CHECK_TIMEOUT_MS, NOT_FOUND_PATH, missingFirmPath, type FirmLookup } from "./firmGate";

const noHeaders = new Headers();

function lookupAnswering(result: ApiResult<unknown>) {
  return vi.fn<FirmLookup>(async () => result);
}

describe("missingFirmPath: фирма, която я няма", () => {
  it("други страници не питат сървъра", async () => {
    const lookup = lookupAnswering({ ok: true, data: {} });
    for (const path of ["/", "/tarsene", "/firmi", "/firmi/12/snimki", "/moyata-firma"]) {
      expect(await missingFirmPath(path, noHeaders, lookup)).toBeNull();
    }
    expect(lookup).not.toHaveBeenCalled();
  });

  it("непознат номер (/firmi/abc, 0, твърде дълъг) — веднага „Няма такава страница“, без сървъра", async () => {
    const lookup = lookupAnswering({ ok: true, data: {} });
    for (const path of ["/firmi/abc", "/firmi/0", "/firmi/-3", "/firmi/1234567890", "/firmi/%ZZ"]) {
      expect(await missingFirmPath(path, noHeaders, lookup)).toBe(NOT_FOUND_PATH);
    }
    expect(lookup).not.toHaveBeenCalled();
  });

  it("сървърът казва 404 — „Няма такава страница“; заявката не се пази и е по посетител", async () => {
    const lookup = lookupAnswering({ ok: false, status: 404 });
    const headers = new Headers({ "x-forwarded-for": "203.0.113.7" });
    expect(await missingFirmPath("/firmi/99999", headers, lookup)).toBe(NOT_FOUND_PATH);
    expect(lookup).toHaveBeenCalledWith<[ApiRequest]>({
      path: "/api/businesses/99999/",
      cache: "none",
      clientIp: "203.0.113.7",
      timeoutMs: FIRM_CHECK_TIMEOUT_MS,
    });
  });

  it("номерът се разкодира като в страницата (/firmi/%31 е фирма 1)", async () => {
    const lookup = lookupAnswering({ ok: true, data: {} });
    expect(await missingFirmPath("/firmi/%31", noHeaders, lookup)).toBeNull();
    expect(lookup.mock.calls[0]?.[0].path).toBe("/api/businesses/1/");
  });

  it("фирмата я има, сървърът не отговаря или отказва иначе — страницата решава сама", async () => {
    for (const result of [
      { ok: true, data: {} } as const,
      { ok: false, status: 0, code: "unreachable" } as const,
      { ok: false, status: 429 } as const,
      { ok: false, status: 500 } as const,
    ]) {
      expect(await missingFirmPath("/firmi/22", noHeaders, lookupAnswering(result))).toBeNull();
    }
  });

  it("адресът за 404 не може да е страница (папките с _ в src/app не са адреси)", () => {
    expect(NOT_FOUND_PATH.startsWith("/_")).toBe(true);
  });
});

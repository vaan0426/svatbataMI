// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/lib/api/core";

import { FIRM_CHECK_TIMEOUT_MS, NOT_FOUND_PATH, missingFirmInquiryPath, type FirmLookup } from "./firmGate";

const noHeaders = new Headers();
const ME = { businesses: [{ id: 5, category: "venue" }, { id: 6, category: "photo" }] };

function server(inquiry: ApiResult<unknown> = { ok: true, data: { id: 9 } }) {
  return vi.fn<FirmLookup>(async (request) => (request.path === "/api/auth/me/" ? { ok: true, data: ME } : inquiry));
}

describe("missingFirmInquiryPath: „Запитвания“ на фирмата", () => {
  it("други страници не питат сървъра — и екраните на ресторанта остават на своята проверка", async () => {
    const lookup = server();
    for (const path of ["/", "/moyata-firma", "/moyata-firma/5/zali", "/moyata-firma/5/sdelki", "/moyata-svatba/zapitvania/3"]) {
      expect(await missingFirmInquiryPath(path, "at", noHeaders, lookup), path).toBeNull();
    }
    expect(lookup).not.toHaveBeenCalled();
  });

  it("боклук вместо номер → 404 без сървъра", async () => {
    const lookup = server();
    for (const path of [
      "/moyata-firma/abc/zapitvania",
      "/moyata-firma/0/zapitvania",
      "/moyata-firma/5/zapitvania/x",
      "/moyata-firma/5/zapitvania/-1",
      "/moyata-firma/%ZZ/zapitvania",
    ]) {
      expect(await missingFirmInquiryPath(path, "at", noHeaders, lookup), path).toBe(NOT_FOUND_PATH);
    }
    expect(lookup).not.toHaveBeenCalled();
  });

  it("свой списък и свое запитване за всеки вид фирма → страницата", async () => {
    for (const path of ["/moyata-firma/5/zapitvania", "/moyata-firma/6/zapitvania/", "/moyata-firma/6/zapitvania/9"]) {
      expect(await missingFirmInquiryPath(path, "at", noHeaders, server()), path).toBeNull();
    }
  });

  it("пита с ключа на човека, без пазене и по посетител", async () => {
    const lookup = server();
    await missingFirmInquiryPath("/moyata-firma/6/zapitvania/9", "at", new Headers({ "x-forwarded-for": "203.0.113.7" }), lookup);
    const asked = { token: "at", cache: "none", clientIp: "203.0.113.7", timeoutMs: FIRM_CHECK_TIMEOUT_MS };
    expect(lookup.mock.calls.map(([request]) => request)).toEqual([
      { path: "/api/auth/me/", ...asked },
      { path: "/api/businesses/6/inquiries/9/", ...asked },
    ]);
  });

  it("чужда или липсваща фирма → 404, без да се пита за запитването", async () => {
    for (const path of ["/moyata-firma/99/zapitvania", "/moyata-firma/99/zapitvania/9"]) {
      const lookup = server();
      expect(await missingFirmInquiryPath(path, "at", noHeaders, lookup), path).toBe(NOT_FOUND_PATH);
      expect(lookup).toHaveBeenCalledTimes(1);
    }
  });

  it("липсващо или чуждо запитване → 404; друг отказ — страницата решава сама", async () => {
    const path = "/moyata-firma/5/zapitvania/77";
    expect(await missingFirmInquiryPath(path, "at", noHeaders, server({ ok: false, status: 404 }))).toBe(NOT_FOUND_PATH);
    expect(await missingFirmInquiryPath(path, "at", noHeaders, server({ ok: false, status: 500 }))).toBeNull();
    const down = vi.fn<FirmLookup>(async () => ({ ok: false, status: 0, code: "unreachable" }));
    expect(await missingFirmInquiryPath(path, "at", noHeaders, down)).toBeNull();
  });
});

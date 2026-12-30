// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import type { ApiRequest, ApiResult } from "@/lib/api/core";

import {
  FIRM_CHECK_TIMEOUT_MS,
  NOT_FOUND_PATH,
  missingFirmPath,
  missingInvitationPath,
  missingInquiryPath,
  missingOwnVenuePath,
  type FirmLookup,
} from "./firmGate";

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

describe("missingOwnVenuePath: екраните на ресторанта", () => {
  const ME = { businesses: [{ id: 5, category: "venue" }, { id: 6, category: "photo" }] };
  const HALL = { id: 3, layouts: [{ id: 8 }] };

  function server(hall: ApiResult<unknown> = { ok: true, data: HALL }) {
    return vi.fn<FirmLookup>(async (request) => (request.path === "/api/auth/me/" ? { ok: true, data: ME } : hall));
  }

  it("други страници не питат сървъра", async () => {
    const lookup = server();
    for (const path of ["/", "/moyata-firma", "/moyata-firma/5", "/moyata-firma/5/usloviya", "/firmi/5", "/moyata-svatba"]) {
      expect(await missingOwnVenuePath(path, "at", noHeaders, lookup), path).toBeNull();
    }
    expect(lookup).not.toHaveBeenCalled();
  });

  it("боклук вместо номер → веднага 404, без сървъра", async () => {
    const lookup = server();
    for (const path of ["/moyata-firma/abc/zali", "/moyata-firma/5/zali/0", "/moyata-firma/5/zali/3/x", "/moyata-firma/%ZZ/zali"]) {
      expect(await missingOwnVenuePath(path, "at", noHeaders, lookup), path).toBe(NOT_FOUND_PATH);
    }
    expect(lookup).not.toHaveBeenCalled();
  });

  it("свой ресторант, своя зала и подредба → страницата", async () => {
    for (const path of ["/moyata-firma/5/zali", "/moyata-firma/5/zali/3", "/moyata-firma/5/zali/3/8/"]) {
      expect(await missingOwnVenuePath(path, "at", noHeaders, server()), path).toBeNull();
    }
  });

  it("пита с ключа на човека, без пазене и по посетител", async () => {
    const lookup = server();
    await missingOwnVenuePath("/moyata-firma/5/zali/3", "at", new Headers({ "x-forwarded-for": "203.0.113.7" }), lookup);
    const asked = { token: "at", cache: "none", clientIp: "203.0.113.7", timeoutMs: FIRM_CHECK_TIMEOUT_MS };
    expect(lookup.mock.calls.map(([request]) => request)).toEqual([
      { path: "/api/auth/me/", ...asked },
      { path: "/api/businesses/5/halls/3/", ...asked },
    ]);
  });

  it("чужда или липсваща фирма и фирма от друг вид → 404, без да се пита за залите", async () => {
    for (const path of ["/moyata-firma/99/zali", "/moyata-firma/6/zali", "/moyata-firma/6/zali/3"]) {
      const lookup = server();
      expect(await missingOwnVenuePath(path, "at", noHeaders, lookup), path).toBe(NOT_FOUND_PATH);
      expect(lookup).toHaveBeenCalledTimes(1);
    }
  });

  it("липсваща зала и подредба от друга зала → 404", async () => {
    expect(await missingOwnVenuePath("/moyata-firma/5/zali/77", "at", noHeaders, server({ ok: false, status: 404 }))).toBe(
      NOT_FOUND_PATH,
    );
    expect(await missingOwnVenuePath("/moyata-firma/5/zali/3/999", "at", noHeaders, server())).toBe(NOT_FOUND_PATH);
  });

  it("сървърът не отговаря или отказва иначе — страницата решава сама", async () => {
    const down = vi.fn<FirmLookup>(async () => ({ ok: false, status: 0, code: "unreachable" }));
    expect(await missingOwnVenuePath("/moyata-firma/99/zali", "at", noHeaders, down)).toBeNull();
    expect(await missingOwnVenuePath("/moyata-firma/5/zali/3", "at", noHeaders, server({ ok: false, status: 500 }))).toBeNull();
  });
});

describe("missingOwnVenuePath: менютата на ресторанта", () => {
  const ME = { businesses: [{ id: 5, category: "venue" }, { id: 6, category: "photo" }] };

  function server(menu: ApiResult<unknown> = { ok: true, data: { id: 4 } }) {
    return vi.fn<FirmLookup>(async (request) => (request.path === "/api/auth/me/" ? { ok: true, data: ME } : menu));
  }

  it("свой списък и свое меню → страницата; менюто се пита с ключа на човека", async () => {
    for (const path of ["/moyata-firma/5/menyuta", "/moyata-firma/5/menyuta/4/"]) {
      expect(await missingOwnVenuePath(path, "at", noHeaders, server()), path).toBeNull();
    }
    const lookup = server();
    await missingOwnVenuePath("/moyata-firma/5/menyuta/4", "at", noHeaders, lookup);
    expect(lookup.mock.calls.map(([request]) => [request.path, request.token])).toEqual([
      ["/api/auth/me/", "at"],
      ["/api/businesses/5/menus/4/", "at"],
    ]);
  });

  it("боклук вместо номер → 404 без сървъра", async () => {
    const lookup = server();
    for (const path of ["/moyata-firma/abc/menyuta", "/moyata-firma/5/menyuta/0", "/moyata-firma/5/menyuta/x"]) {
      expect(await missingOwnVenuePath(path, "at", noHeaders, lookup), path).toBe(NOT_FOUND_PATH);
    }
    expect(lookup).not.toHaveBeenCalled();
  });

  it("чужда фирма, фирма от друг вид и липсващо (или чуждо) меню → 404", async () => {
    for (const path of ["/moyata-firma/99/menyuta", "/moyata-firma/6/menyuta/4"]) {
      const lookup = server();
      expect(await missingOwnVenuePath(path, "at", noHeaders, lookup), path).toBe(NOT_FOUND_PATH);
      expect(lookup).toHaveBeenCalledTimes(1);
    }
    expect(
      await missingOwnVenuePath("/moyata-firma/5/menyuta/77", "at", noHeaders, server({ ok: false, status: 404 })),
    ).toBe(NOT_FOUND_PATH);
  });

  it("сървърът отказва иначе — страницата решава сама", async () => {
    expect(
      await missingOwnVenuePath("/moyata-firma/5/menyuta/4", "at", noHeaders, server({ ok: false, status: 500 })),
    ).toBeNull();
  });
});

describe("missingOwnVenuePath: условията на ресторанта", () => {
  const ME = { businesses: [{ id: 5, category: "venue" }, { id: 6, category: "photo" }] };
  const server = () => vi.fn<FirmLookup>(async () => ({ ok: true, data: ME }));

  it("своя фирма → страницата; пита се само кой е влезлият", async () => {
    const lookup = server();
    expect(await missingOwnVenuePath("/moyata-firma/5/uslovia", "at", noHeaders, lookup)).toBeNull();
    expect(lookup.mock.calls.map(([request]) => [request.path, request.token])).toEqual([["/api/auth/me/", "at"]]);
  });

  it("чужда и липсваща фирма, фирма от друг вид и боклук → 404", async () => {
    for (const path of ["/moyata-firma/99/uslovia", "/moyata-firma/6/uslovia/", "/moyata-firma/abc/uslovia"]) {
      expect(await missingOwnVenuePath(path, "at", noHeaders, server()), path).toBe(NOT_FOUND_PATH);
    }
  });

  it("страницата „Условия за ползване“ (/uslovia) не е екран на ресторант", async () => {
    const lookup = server();
    expect(await missingOwnVenuePath("/uslovia", "at", noHeaders, lookup)).toBeNull();
    expect(lookup).not.toHaveBeenCalled();
  });
});

describe("missingInquiryPath: едно запитване на двойката", () => {
  const ME = {
    weddings: [
      { id: 4, rights: ["inquiries:read", "inquiries:write"] },
      { id: 5, rights: ["inquiries:read"] },
      { id: 6, rights: ["profile:read"] },
    ],
  };
  const server = (answer: (path: string) => ApiResult<unknown>) =>
    vi.fn<FirmLookup>(async (request) =>
      request.path === "/api/auth/me/" ? { ok: true, data: ME } : answer(request.path),
    );
  const missing = () => server(() => ({ ok: false, status: 404 }));

  it("списъкът, новото запитване и другите страници не питат сървъра", async () => {
    const lookup = missing();
    const paths = ["/moyata-svatba", "/moyata-svatba/zapitvania", "/moyata-svatba/zapitvania/novo/", "/moyata-firma/5/zapitvania/3"];
    for (const path of paths) expect(await missingInquiryPath(path, "at", noHeaders, lookup), path).toBeNull();
    expect(lookup).not.toHaveBeenCalled();
  });

  it("офертите по запитване, което го няма, са същото 404", async () => {
    expect(await missingInquiryPath("/moyata-svatba/zapitvania/8/oferti", "at", noHeaders, missing())).toBe(NOT_FOUND_PATH);
    expect(await missingInquiryPath("/moyata-svatba/zapitvania/abc/oferti", "at", noHeaders, missing())).toBe(NOT_FOUND_PATH);
    const found = server(() => ({ ok: true, data: {} }));
    expect(await missingInquiryPath("/moyata-svatba/zapitvania/8/oferti/", "at", noHeaders, found)).toBeNull();
  });

  it("боклук вместо номер → веднага 404, без сървъра", async () => {
    const lookup = missing();
    for (const path of ["/moyata-svatba/zapitvania/abc", "/moyata-svatba/zapitvania/0", "/moyata-svatba/zapitvania/%ZZ"]) {
      expect(await missingInquiryPath(path, "at", noHeaders, lookup), path).toBe(NOT_FOUND_PATH);
    }
    expect(lookup).not.toHaveBeenCalled();
  });

  it("404 във всяка сватба с право на четене → 404; намерено в една от тях → страницата", async () => {
    const none = missing();
    expect(await missingInquiryPath("/moyata-svatba/zapitvania/8", "at", noHeaders, none)).toBe(NOT_FOUND_PATH);
    expect(none.mock.calls.map(([request]) => request.path)).toEqual([
      "/api/auth/me/",
      "/api/weddings/4/inquiries/8/",
      "/api/weddings/5/inquiries/8/",
    ]);
    expect(none.mock.calls.every(([request]) => request.token === "at" && request.cache === "none")).toBe(true);
    const second = server((path) => (path.includes("/weddings/5/") ? { ok: true, data: {} } : { ok: false, status: 404 }));
    expect(await missingInquiryPath("/moyata-svatba/zapitvania/8", "at", noHeaders, second)).toBeNull();
  });

  it("сървърът не отговаря или човекът няма такава сватба → страницата решава сама", async () => {
    const down = server(() => ({ ok: false, status: 0, code: "unreachable" }));
    expect(await missingInquiryPath("/moyata-svatba/zapitvania/8", "at", noHeaders, down)).toBeNull();
    const helper = vi.fn<FirmLookup>(async () => ({ ok: true, data: { weddings: [ME.weddings[2]] } }));
    expect(await missingInquiryPath("/moyata-svatba/zapitvania/8", "at", noHeaders, helper)).toBeNull();
    expect(helper).toHaveBeenCalledTimes(1);
  });
});

describe("missingFirmPath: сигналът за фирма (/firmi/<номер>/dokladvai)", () => {
  it("пита за същата фирма и дава 404 за липсваща и за боклук", async () => {
    const lookup = lookupAnswering({ ok: false, status: 404 });
    expect(await missingFirmPath("/firmi/99999/dokladvai", noHeaders, lookup)).toBe(NOT_FOUND_PATH);
    expect(lookup.mock.calls[0]?.[0].path).toBe("/api/businesses/99999/");
    expect(await missingFirmPath("/firmi/abc/dokladvai", noHeaders, lookup)).toBe(NOT_FOUND_PATH);
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it("фирмата я има — страницата минава", async () => {
    const lookup = lookupAnswering({ ok: true, data: {} });
    expect(await missingFirmPath("/firmi/12/dokladvai", noHeaders, lookup)).toBeNull();
    expect(await missingFirmPath("/firmi/12/dokladvai/", noHeaders, lookup)).toBeNull();
    expect(lookup.mock.calls.map(([request]) => request.path)).toEqual(["/api/businesses/12/", "/api/businesses/12/"]);
    expect(await missingFirmPath("/firmi/12/dokladvai/oshte", noHeaders, lookup)).toBeNull();
    expect(lookup).toHaveBeenCalledTimes(2);
  });
});

describe("missingInvitationPath: негодна връзка от покана", () => {
  const link = "c3".repeat(32);

  it("годна връзка минава; 404 от сървъра — страницата „не важи“", async () => {
    const good = lookupAnswering({ ok: true, data: {} });
    expect(await missingInvitationPath(`/zaedno/${link}`, noHeaders, good)).toBeNull();
    expect(await missingInvitationPath(`/zaedno/${link}`, noHeaders, lookupAnswering({ ok: false, status: 404 }))).toBe(
      NOT_FOUND_PATH,
    );
    expect(await missingInvitationPath(`/zaedno/${link}`, noHeaders, lookupAnswering({ ok: false, status: 500 }))).toBeNull();
  });

  it("сгрешена по вид не стига до сървъра, а друга страница не се пита", async () => {
    const lookup = vi.fn();
    expect(await missingInvitationPath("/zaedno/abc", noHeaders, lookup)).toBe(NOT_FOUND_PATH);
    expect(await missingInvitationPath("/firmi/1", noHeaders, lookup)).toBeNull();
    expect(lookup).not.toHaveBeenCalled();
  });
});

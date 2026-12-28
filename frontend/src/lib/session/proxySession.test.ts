// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/lib/api/core";
import type { TokenPair } from "@/lib/api/types";

import { refreshFingerprint } from "./cookies";
import { PATH_HEADER, PROXY_HEADER } from "./headers";
import { handleSession, type RefreshCall } from "./proxySession";
import { resetRefreshCache } from "./refresh";

beforeEach(() => {
  resetRefreshCache();
});

function req(path: string, cookie?: string, extra: Record<string, string> = {}) {
  const headers: Record<string, string> = { ...extra };
  if (cookie) headers.cookie = cookie;
  return new NextRequest(new URL(path, "https://svatbatami.bg"), { headers });
}

const ok: RefreshCall = async () => ({ ok: true, data: { access: "new-at", refresh: "new-rt" } });

/** Заглавките, които страницата ще види (Next.js ги праща като x-middleware-request-*). */
function forwarded(response: Response, name: string): string | null {
  return response.headers.get(`x-middleware-request-${name}`);
}

describe("proxy: подновяване на входа", () => {
  it("без sm_at, със sm_rt → нови бисквитки на отговора и в заявката", async () => {
    const call = vi.fn(ok);
    const response = await handleSession(req("/profil", "sm_rt=old-rt; other=1", { "x-forwarded-for": "198.51.100.4" }), call);
    expect(call).toHaveBeenCalledWith("old-rt", "198.51.100.4");
    expect(response.status).toBe(200);
    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("sm_at=new-at");
    expect(setCookie).toContain("sm_rt=new-rt");
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=lax/i);
    expect(setCookie).toMatch(/Secure/i);
    expect(forwarded(response, "cookie")).toBe("other=1; sm_at=new-at; sm_rt=new-rt");
    expect(forwarded(response, PATH_HEADER)).toBe("/profil");
    expect(forwarded(response, PROXY_HEADER)).toBe("1");
  });

  // Отказът НЕ маха бисквитките (по-рано ги махаше): ако друга заявка на друг сървър на
  // сайта вече е взела новите ключове, махането би изтрило свеж вход.
  it("отказан ключ → без вход за тази заявка, бисквитките не се махат, отпечатъкът отива в sm_rx", async () => {
    const call: RefreshCall = async () =>
      ({ ok: false, status: 401, code: "token_not_valid", detail: "Token is blacklisted" }) as ApiResult<TokenPair>;
    const response = await handleSession(req("/profil?tab=1", "sm_rt=dead"), call);
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://svatbatami.bg/vhod?next=%2Fprofil%3Ftab%3D1");
    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).not.toMatch(/sm_at=/);
    expect(setCookie).not.toMatch(/sm_rt=/);
    expect(setCookie).not.toMatch(/Max-Age=0/i);
    expect(setCookie).toContain(`sm_rx=${await refreshFingerprint("dead")}`);
    expect(setCookie).not.toContain("dead");
    expect(setCookie).toMatch(/HttpOnly/i);
  });

  it("отказан ключ на публична страница → страницата е без вход (бисквитките са махнати само от заявката)", async () => {
    const call: RefreshCall = async () => ({ ok: false, status: 401, code: "token_not_valid" }) as ApiResult<TokenPair>;
    const response = await handleSession(req("/", "sm_rt=dead; other=1"), call);
    expect(response.status).toBe(200);
    expect(forwarded(response, "cookie")).toBe("other=1");
  });

  it("вече отказан ключ (същият отпечатък в sm_rx) → сървърът не се пита пак", async () => {
    const call = vi.fn(ok);
    const print = await refreshFingerprint("dead");
    const response = await handleSession(req("/profil", `sm_rt=dead; sm_rx=${print}`), call);
    expect(call).not.toHaveBeenCalled();
    expect(response.status).toBe(307);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("нов вход след отказ (друг ключ) → подновява се както обикновено", async () => {
    const call = vi.fn(ok);
    const print = await refreshFingerprint("dead");
    const response = await handleSession(req("/profil", `sm_rt=new-login; sm_rx=${print}`), call);
    expect(call).toHaveBeenCalledWith("new-login", null);
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie") ?? "").toContain("sm_at=new-at");
  });

  it("предварително зареждане на публична страница → нищо не се подновява", async () => {
    const call = vi.fn(ok);
    const response = await handleSession(req("/tarsene", "sm_rt=old", { "next-router-prefetch": "1" }), call);
    expect(call).not.toHaveBeenCalled();
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("предварително зареждане на защитена страница без вход → proxy не пренасочва (прави го рамката)", async () => {
    const response = await handleSession(req("/profil", undefined, { "next-router-prefetch": "1" }), vi.fn(ok));
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("предварително зареждане на защитена страница с изтекъл sm_at → подновява, не праща към входа", async () => {
    const call = vi.fn(ok);
    const response = await handleSession(req("/moyata-svatba", "sm_rt=old", { "next-router-prefetch": "1" }), call);
    expect(call).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(200);
    expect(forwarded(response, "cookie")).toBe("sm_at=new-at; sm_rt=new-rt");
    expect(forwarded(response, PROXY_HEADER)).toBe("1");
  });

  it("сървърът не отговаря → бисквитките остават, страницата се показва", async () => {
    const call: RefreshCall = async () => ({ ok: false, status: 0, code: "unreachable" }) as ApiResult<TokenPair>;
    const response = await handleSession(req("/profil", "sm_rt=keep"), call);
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("защитена страница без бисквитки → към входа", async () => {
    const call = vi.fn(ok);
    const response = await handleSession(req("/moyata-svatba"), call);
    expect(call).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBe("https://svatbatami.bg/vhod?next=%2Fmoyata-svatba");
  });

  it("със sm_at не се подновява", async () => {
    const call = vi.fn(ok);
    const response = await handleSession(req("/profil", "sm_at=live; sm_rt=x"), call);
    expect(call).not.toHaveBeenCalled();
    expect(response.status).toBe(200);
  });

  it("публична страница без вход — минава", async () => {
    const response = await handleSession(req("/tarsene"), vi.fn(ok));
    expect(response.status).toBe(200);
  });

  it("заглавките от браузъра не могат да подменят пътя", async () => {
    const response = await handleSession(req("/", undefined, { [PATH_HEADER]: "//evil", [PROXY_HEADER]: "0" }), vi.fn(ok));
    expect(forwarded(response, PATH_HEADER)).toBe("/");
    expect(forwarded(response, PROXY_HEADER)).toBe("1");
  });

  it("две едновременни заявки със същия стар ключ → едно подновяване", async () => {
    const call = vi.fn(ok);
    await Promise.all([handleSession(req("/", "sm_rt=same"), call), handleSession(req("/profil", "sm_rt=same"), call)]);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("фирма, която я няма → вътрешно към „Няма такава страница“, а входът се подновява както обикновено", async () => {
    const response = await handleSession(req("/firmi/99999", "sm_rt=old"), vi.fn(ok), "/_nyama-takava-stranica");
    expect(response.headers.get("x-middleware-rewrite")).toBe("https://svatbatami.bg/_nyama-takava-stranica");
    expect(response.headers.get("location")).toBeNull();
    expect(forwarded(response, PATH_HEADER)).toBe("/firmi/99999");
    expect(response.cookies.get("sm_at")?.value).toBe("new-at");
  });

  it("без адрес за 404 — няма пренасочване", async () => {
    const response = await handleSession(req("/firmi/22"), vi.fn(ok));
    expect(response.headers.get("x-middleware-rewrite")).toBeNull();
  });
});

describe("proxy: проверка на защитена страница с ключа на влезлия", () => {
  const PAGE = "/moyata-firma/99/zali";
  const missing = async () => "/_nyama-takava-stranica";
  const rewritten = (response: Response) => response.headers.get("x-middleware-rewrite");

  it("страницата я няма → вътрешно към „Няма такава страница“", async () => {
    const gate = vi.fn(missing);
    const response = await handleSession(req(PAGE, "sm_at=at"), ok, null, gate);
    expect(gate).toHaveBeenCalledWith(PAGE, "at", expect.anything());
    expect(rewritten(response)).toBe("https://svatbatami.bg/_nyama-takava-stranica");
  });

  it("пита се с новия ключ, ако входът току-що е подновен", async () => {
    const gate = vi.fn(async () => null);
    const response = await handleSession(req(PAGE, "sm_rt=old-rt"), ok, null, gate);
    expect(gate).toHaveBeenCalledWith(PAGE, "new-at", expect.anything());
    expect(rewritten(response)).toBeNull();
  });

  it("без вход — към входа, без да се пита", async () => {
    const gate = vi.fn(missing);
    const response = await handleSession(req(PAGE), ok, null, gate);
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(`https://svatbatami.bg/vhod?next=${encodeURIComponent(PAGE)}`);
    expect(gate).not.toHaveBeenCalled();
  });

  it("при изпращане на форма и при prefetch не се пита", async () => {
    const gate = vi.fn(missing);
    const post = new NextRequest(new URL(PAGE, "https://svatbatami.bg"), { method: "POST", headers: { cookie: "sm_at=at" } });
    expect(rewritten(await handleSession(post, ok, null, gate))).toBeNull();
    const prefetch = req(PAGE, "sm_at=at", { "next-router-prefetch": "1" });
    expect(rewritten(await handleSession(prefetch, ok, null, gate))).toBeNull();
    expect(gate).not.toHaveBeenCalled();
  });
});

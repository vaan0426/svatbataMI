import { afterEach, describe, expect, it, vi } from "vitest";

import {
  apiRequest,
  buildUrl,
  cacheInit,
  normalizePath,
  resetTrustedHeaderWarning,
  toFailure,
  visitorIpFrom,
  type ApiConfig,
} from "./core";

type FetchArgs = [string, RequestInit & { next?: { revalidate?: number } }];

function fakeFetch(response: Response | (() => Promise<Response>)) {
  return vi.fn(async (...args: FetchArgs) => {
    void args;
    return typeof response === "function" ? response() : response.clone();
  });
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function config(fetchImpl: ReturnType<typeof fakeFetch>, proxyKey = ""): ApiConfig {
  return { origin: "https://api.example.org", proxyKey, fetchImpl: fetchImpl as unknown as typeof fetch };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("адресът", () => {
  it("всеки път под /api/ завършва с /", () => {
    expect(normalizePath("/api/cities")).toBe("/api/cities/");
    expect(normalizePath("api/cities/")).toBe("/api/cities/");
    expect(normalizePath("/healthz")).toBe("/healthz");
    expect(buildUrl("https://api.example.org/", "/api/businesses", { city: "sofia", q: "", page: undefined })).toBe(
      "https://api.example.org/api/businesses/?city=sofia",
    );
  });
});

describe("заглавките", () => {
  it("Accept, Accept-Language: bg и Bearer с ключ", async () => {
    const fetchImpl = fakeFetch(json(200, {}));
    await apiRequest(config(fetchImpl), { path: "/api/auth/me/", token: "abc" });
    const [url, init] = fetchImpl.mock.calls[0]!;
    const headers = new Headers(init.headers);
    expect(url).toBe("https://api.example.org/api/auth/me/");
    expect(headers.get("accept")).toBe("application/json");
    expect(headers.get("accept-language")).toBe("bg");
    expect(headers.get("authorization")).toBe("Bearer abc");
    expect(headers.get("x-frontend-key")).toBeNull();
    expect(headers.get("x-client-ip")).toBeNull();
  });

  it("ключът на сайта и адресът на посетителя — само когато има ключ", async () => {
    const fetchImpl = fakeFetch(json(200, {}));
    await apiRequest(config(fetchImpl, "secret"), { path: "/api/cities/", clientIp: "203.0.113.7" });
    const headers = new Headers(fetchImpl.mock.calls[0]![1].headers);
    expect(headers.get("x-frontend-key")).toBe("secret");
    expect(headers.get("x-client-ip")).toBe("203.0.113.7");

    const noKey = fakeFetch(json(200, {}));
    await apiRequest(config(noKey), { path: "/api/cities/", clientIp: "203.0.113.7" });
    expect(new Headers(noKey.mock.calls[0]![1].headers).get("x-client-ip")).toBeNull();
  });

  it("неистински адрес на посетителя не се изпраща", async () => {
    const fetchImpl = fakeFetch(json(200, {}));
    await apiRequest(config(fetchImpl, "secret"), { path: "/api/cities/", clientIp: "evil\r\nX: y" });
    expect(new Headers(fetchImpl.mock.calls[0]![1].headers).get("x-client-ip")).toBeNull();
  });

  it("тялото е JSON", async () => {
    const fetchImpl = fakeFetch(json(201, { email: "a@b.bg" }));
    await apiRequest(config(fetchImpl), { method: "POST", path: "/api/auth/register/", body: { email: "a@b.bg" } });
    const init = fetchImpl.mock.calls[0]![1];
    expect(init.method).toBe("POST");
    expect(init.body).toBe('{"email":"a@b.bg"}');
    expect(new Headers(init.headers).get("content-type")).toBe("application/json");
  });
});

describe("адресът на посетителя", () => {
  it("първият от x-forwarded-for, иначе x-real-ip", () => {
    expect(visitorIpFrom(new Headers({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" }))).toBe("198.51.100.1");
    expect(visitorIpFrom(new Headers({ "x-real-ip": "2001:db8::1" }))).toBe("2001:db8::1");
    expect(visitorIpFrom(new Headers({ "x-forwarded-for": "unknown" }))).toBeNull();
    expect(visitorIpFrom(new Headers())).toBeNull();
    expect(visitorIpFrom(new Headers({ "x-forwarded-for": "999.1.1.1" }))).toBeNull();
  });

  it("с доверена заглавка измислен x-forwarded-for не се чете", () => {
    const headers = new Headers({ "x-forwarded-for": "203.0.113.9, 198.51.100.1", "cf-connecting-ip": "198.51.100.1" });
    expect(visitorIpFrom(headers, "cf-connecting-ip")).toBe("198.51.100.1");
    expect(visitorIpFrom(headers)).toBe("203.0.113.9");
  });

  it("доверената заглавка липсва: предупреждава веднъж и чете както без нея", () => {
    resetTrustedHeaderWarning();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const headers = new Headers({ "x-forwarded-for": "198.51.100.1" });
    expect(visitorIpFrom(headers, "cf-connecting-ip")).toBe("198.51.100.1");
    expect(visitorIpFrom(new Headers({ "cf-connecting-ip": "not-an-ip" }), "cf-connecting-ip")).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
    resetTrustedHeaderWarning();
  });
});

describe("пазенето", () => {
  it("градове и видове 300 s, търсене 60 s, с ключ или запис — никога", () => {
    expect(cacheInit({ path: "/api/cities/", cache: "static" })).toEqual({ next: { revalidate: 300 } });
    expect(cacheInit({ path: "/api/businesses/", cache: "listing" })).toEqual({ next: { revalidate: 60 } });
    expect(cacheInit({ path: "/api/auth/me/", cache: "static", token: "x" })).toEqual({ cache: "no-store" });
    expect(cacheInit({ method: "POST", path: "/api/auth/token/", cache: "static" })).toEqual({ cache: "no-store" });
    expect(cacheInit({ path: "/api/x/" })).toEqual({ cache: "no-store" });
  });

  it("етикетите отиват само при пазен отговор — по тях се обявява за стар преди срока", () => {
    const tags = ["firm-5"];
    expect(cacheInit({ path: "/api/businesses/5/", cache: "listing", tags })).toEqual({ next: { revalidate: 60, tags } });
    expect(cacheInit({ path: "/api/businesses/5/", cache: "listing", tags, token: "x" })).toEqual({ cache: "no-store" });
    expect(cacheInit({ path: "/api/businesses/5/", tags })).toEqual({ cache: "no-store" });
  });
});

describe("отговорите", () => {
  it("2xx → { ok: true, data }", async () => {
    const result = await apiRequest(config(fakeFetch(json(200, [{ slug: "sofia" }]))), { path: "/api/cities/" });
    expect(result).toEqual({ ok: true, data: [{ slug: "sofia" }] });
  });

  it("204 → data null", async () => {
    const result = await apiRequest(config(fakeFetch(new Response(null, { status: 204 }))), {
      method: "POST",
      path: "/api/auth/logout-all/",
    });
    expect(result).toEqual({ ok: true, data: null });
  });

  it("400 → грешки по полета", async () => {
    const result = await apiRequest(
      config(fakeFetch(json(400, { email: ["Невалиден."], accept_terms: ["You need…"] }))),
      { method: "POST", path: "/api/auth/register/", body: {} },
    );
    expect(result).toEqual({
      ok: false,
      status: 400,
      fieldErrors: { email: ["Невалиден."], accept_terms: ["You need…"] },
    });
  });

  it("403 с code", async () => {
    const result = await apiRequest(
      config(fakeFetch(json(403, { detail: "Only…", code: "personal_account_required" }))),
      { method: "POST", path: "/api/weddings/", body: {}, token: "t" },
    );
    expect(result).toEqual({ ok: false, status: 403, code: "personal_account_required", detail: "Only…" });
  });

  it("401 на simplejwt: messages не са поле", () => {
    expect(
      toFailure(401, { detail: "Given token not valid", code: "token_not_valid", messages: [{ token_class: "AccessToken" }] }),
    ).toEqual({ ok: false, status: 401, code: "token_not_valid", detail: "Given token not valid" });
  });

  it("HTML отговор (сървърът се събужда) → само status", async () => {
    const html = new Response("<html>502</html>", { status: 502, headers: { "content-type": "text/html" } });
    expect(await apiRequest(config(fakeFetch(html)), { path: "/api/cities/" })).toEqual({ ok: false, status: 502 });
  });

  it("няма връзка → status 0, unreachable", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const result = await apiRequest(
      { origin: "https://api.example.org", fetchImpl: fetchImpl as unknown as typeof fetch },
      { path: "/api/cities/" },
    );
    expect(result).toEqual({ ok: false, status: 0, code: "unreachable" });
  });

  it("изтекло време → status 0, unreachable", async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
    );
    const pending = apiRequest(
      { origin: "https://api.example.org", fetchImpl: fetchImpl as unknown as typeof fetch },
      { path: "/api/cities/" },
    );
    await vi.advanceTimersByTimeAsync(25_000);
    expect(await pending).toEqual({ ok: false, status: 0, code: "unreachable" });
  });

  it("записите имат 20 s, четенията 25 s", async () => {
    vi.useFakeTimers();
    let aborted = false;
    const fetchImpl = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init.signal?.addEventListener("abort", () => {
            aborted = true;
            reject(new DOMException("aborted", "AbortError"));
          });
        }),
    );
    const pending = apiRequest(
      { origin: "https://api.example.org", fetchImpl: fetchImpl as unknown as typeof fetch },
      { method: "POST", path: "/api/auth/token/", body: {} },
    );
    await vi.advanceTimersByTimeAsync(19_999);
    expect(aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(aborted).toBe(true);
    await pending;
  });
});

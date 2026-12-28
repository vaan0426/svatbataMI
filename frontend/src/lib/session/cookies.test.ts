import { describe, expect, it } from "vitest";

import {
  ACCESS_COOKIE,
  ACCESS_MAX_AGE,
  REFRESH_COOKIE,
  REFRESH_MAX_AGE,
  REFUSED_COOKIE,
  accessCookieOptions,
  clearedCookieOptions,
  isSecureRequest,
  refreshCookieOptions,
  refreshFingerprint,
  refusedCookieOptions,
  rewriteCookieHeader,
} from "./cookies";

describe("бисквитките на входа", () => {
  it("имената и сроковете", () => {
    expect(ACCESS_COOKIE).toBe("sm_at");
    expect(REFRESH_COOKIE).toBe("sm_rt");
    expect(ACCESS_MAX_AGE).toBe(25 * 60);
    expect(REFRESH_MAX_AGE).toBe(14 * 24 * 3600);
  });

  it("HttpOnly, SameSite=Lax, Path=/, Secure при https", () => {
    expect(accessCookieOptions(true)).toEqual({ httpOnly: true, sameSite: "lax", path: "/", secure: true, maxAge: 1500 });
    expect(refreshCookieOptions(false)).toEqual({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: false,
      maxAge: 1_209_600,
    });
    expect(clearedCookieOptions(true).maxAge).toBe(0);
  });

  it("https се познава по x-forwarded-proto или по адреса", () => {
    expect(isSecureRequest(new Headers({ "x-forwarded-proto": "https" }))).toBe(true);
    expect(isSecureRequest(new Headers({ "x-forwarded-proto": "http" }), "https://x.bg/")).toBe(false);
    expect(isSecureRequest(new Headers(), "https://x.bg/")).toBe(true);
    expect(isSecureRequest(new Headers(), "http://localhost:3000/")).toBe(false);
  });

  it("sm_rx пази само кратък отпечатък на отказания ключ, не самия ключ", async () => {
    expect(REFUSED_COOKIE).toBe("sm_rx");
    const print = await refreshFingerprint("eyJ.refresh.token");
    expect(print).toMatch(/^[0-9a-f]{32}$/);
    expect(print).not.toContain("eyJ");
    expect(await refreshFingerprint("eyJ.refresh.token")).toBe(print);
    expect(await refreshFingerprint("eyJ.other.token")).not.toBe(print);
    expect(refusedCookieOptions(true)).toEqual({ httpOnly: true, sameSite: "lax", path: "/", secure: true, maxAge: REFRESH_MAX_AGE });
  });

  it("сменя бисквитки в заглавката Cookie", () => {
    expect(rewriteCookieHeader("a=1; sm_at=old; sm_rt=old2", { sm_at: "new", sm_rt: null })).toBe("a=1; sm_at=new");
    expect(rewriteCookieHeader(null, { sm_at: "x" })).toBe("sm_at=x");
  });
});

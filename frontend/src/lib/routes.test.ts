import { describe, expect, it } from "vitest";

import {
  firmHref,
  isGuestOnlyPath,
  isProtectedPath,
  parseSearchFilters,
  registerHref,
  routes,
  searchHref,
  signInHref,
} from "./routes";

describe("адресите", () => {
  it("пътищата от таблицата на спецификацията", () => {
    expect(routes).toMatchObject({
      home: "/",
      search: "/tarsene",
      forFirms: "/za-firmi",
      register: "/registracia",
      checkEmail: "/proveri-poshtata",
      signIn: "/vhod",
      forgotPassword: "/zabravena-parola",
      verifyEmail: "/verify-email",
      resetPassword: "/reset-password",
      myWedding: "/moyata-svatba",
      myFirm: "/moyata-firma",
      profile: "/profil",
      terms: "/uslovia",
      privacy: "/poveritelnost",
      look: "/vizia",
    });
    expect(firmHref(12)).toBe("/firmi/12");
  });

  it("търсене с филтри", () => {
    expect(searchHref()).toBe("/tarsene");
    expect(searchHref({ city: "sofia", category: "venue" })).toBe("/tarsene?city=sofia&category=venue");
    expect(searchHref({ q: " ала бала ", page: 1 })).toBe("/tarsene?q=%D0%B0%D0%BB%D0%B0+%D0%B1%D0%B0%D0%BB%D0%B0");
    expect(searchHref({ city: "", page: 3 })).toBe("/tarsene?page=3");
  });

  it("чете филтрите от searchParams", () => {
    expect(parseSearchFilters({ city: "varna", page: "2", q: ["a", "b"] })).toEqual({
      city: "varna",
      category: null,
      q: "a",
      free_on: null,
      page: 2,
    });
    expect(parseSearchFilters({ page: "-1" }).page).toBe(1);
    expect(parseSearchFilters({ page: "abc" }).page).toBe(1);
  });

  it("вход с next", () => {
    expect(signInHref()).toBe("/vhod");
    expect(signInHref("/profil")).toBe("/vhod?next=%2Fprofil");
  });

  it("регистрация с избран вид профил", () => {
    expect(registerHref()).toBe("/registracia");
    expect(registerHref({ kind: "personal" })).toBe("/registracia");
    expect(registerHref({ kind: "business" })).toBe("/registracia?kind=business");
  });

  it("защитените и пътищата само за гости", () => {
    expect(isProtectedPath("/profil")).toBe(true);
    expect(isProtectedPath("/moyata-svatba/x")).toBe(true);
    expect(isProtectedPath("/profilx")).toBe(false);
    expect(isProtectedPath("/")).toBe(false);
    expect(isGuestOnlyPath("/vhod")).toBe(true);
    expect(isGuestOnlyPath("/registracia")).toBe(true);
  });
});

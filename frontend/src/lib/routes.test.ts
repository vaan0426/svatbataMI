import { describe, expect, it } from "vitest";

import {
  ALL_TOWNS,
  byTownHref,
  planStartHref,
  searchByTown,
  firmHallHref,
  firmHallsHref,
  firmHref,
  firmLayoutHref,
  isGuestOnlyPath,
  isProtectedPath,
  parseSearchFilters,
  registerHref,
  routes,
  searchHref,
  signInHref,
  stepHref,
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

  it("„Карта“ в търсенето: един параметър накрая, пази се с филтрите; друга стойност е списък", () => {
    expect(searchHref({ view: "karta" })).toBe("/tarsene?izgled=karta");
    expect(searchHref({ city: "sofia", page: 2, view: "karta" })).toBe("/tarsene?city=sofia&page=2&izgled=karta");
    expect(searchHref({ city: "sofia", view: null })).toBe("/tarsene?city=sofia");
    expect(parseSearchFilters({ izgled: "karta" }).view).toBe("karta");
    expect(parseSearchFilters({ izgled: "drug" }).view).toBeUndefined();
    expect(parseSearchFilters({}).view).toBeUndefined();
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

  it("екраните на ресторанта са под „Моята фирма“ и искат вход", () => {
    expect(firmHallsHref(12)).toBe("/moyata-firma/12/zali");
    expect(firmHallHref(12, 3)).toBe("/moyata-firma/12/zali/3");
    expect(firmLayoutHref(12, 3, 8)).toBe("/moyata-firma/12/zali/3/8");
    expect(stepHref(firmHallHref(12, 3), "iztrivane", "zala")).toBe("/moyata-firma/12/zali/3?iztrivane=zala");
    for (const path of [firmHallsHref(12), firmHallHref(12, 3), firmLayoutHref(12, 3, 8)]) {
      expect(isProtectedPath(path), path).toBe(true);
    }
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

// steps: търсенето по град и началото на планирането.
describe("адресите на прозорците на „Как работи“", () => {
  it("търсенето по град: градовете, градът и „всички градове“", () => {
    expect(searchByTown).toBe("/tarsene/po-grad");
    expect(byTownHref()).toBe("/tarsene/po-grad");
    expect(byTownHref("veliko-tarnovo")).toBe("/tarsene/po-grad?city=veliko-tarnovo");
    expect(byTownHref(ALL_TOWNS)).toBe("/tarsene/po-grad?city=vsichki");
    expect(isProtectedPath(searchByTown)).toBe(false);
  });

  it("планирането започва от регистрацията, докато няма своя страница", () => {
    expect(planStartHref()).toBe(routes.register);
    expect(isGuestOnlyPath(planStartHref())).toBe(true);
  });
});

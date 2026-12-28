import { describe, expect, it } from "vitest";

import { fill, formatInteger, hasMessage, t, tAny, tn } from "./index";

describe("t()", () => {
  it("чете по ключ", () => {
    expect(t("nav.search")).toBe("Търсене");
    expect(t("brand.tagline")).toBe("Бригхт булка");
  });

  it("слага параметрите", () => {
    expect(t("nav.account.signedInAs", { email: "a@b.bg" })).toBe("Влезли сте като a@b.bg");
    expect(t("nav.pagination.current", { page: 2, total: 5 })).toBe("Страница 2 от 5");
  });

  it("липсващ параметър остава както е; излишният не пречи", () => {
    expect(fill("{a} и {b}", { a: 1, c: 3 })).toBe("1 и {b}");
  });

  it("непознат ключ (сглобен по време на работа) → самият ключ", () => {
    expect(hasMessage("nav.nope")).toBe(false);
    expect(tAny("nav.nope", "errors.generic")).toBe(t("errors.generic"));
    expect(tAny("kinds.venue", "kinds.other")).toBe("Ресторанти");
  });

  it("tn() избира форма", () => {
    expect(tn("common.count.guests", 1)).toBe("1 гост");
    expect(tn("common.count.guests", 2)).toBe("2 гости");
    expect(formatInteger(-1500)).toBe("-1\u00a0500");
  });
});
